import {
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDocFromServer,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  isFirebaseConfigured,
  OperationType,
} from './firebase';
import type { ChatSession } from './sessions';
import type { ChatImageAttachment } from '../types/chat';
import type { EnterpriseRole } from './securityGuard';
import type { SessionDurationPreset } from './sessionManager';

export const RESERVED_SUPER_ADMIN_EMAIL = 'kambhamapatinagarohith@gmail.com';
export const SUPER_ADMIN_LOGIN_REDIRECT_MSG =
  'This email address is reserved for administrative access. Please use the Super Admin login.';

export type FirebaseAuthIntent = 'login' | 'register' | 'super_admin_login';

function canonicalizeEmailClient(email: string): string {
  const clean = email.trim().toLowerCase().slice(0, 120);
  const atIdx = clean.indexOf('@');
  if (atIdx <= 0) return clean;
  let local = clean.slice(0, atIdx);
  let domain = clean.slice(atIdx + 1);
  if (domain === 'googlemail.com') domain = 'gmail.com';
  if (domain === 'gmail.com') {
    const plusIdx = local.indexOf('+');
    if (plusIdx > 0) local = local.slice(0, plusIdx);
    local = local.replace(/\./g, '');
  }
  return `${local}@${domain}`;
}

export function isReservedSuperAdminEmailClient(email: string | null | undefined): boolean {
  if (!email) return false;
  return canonicalizeEmailClient(email) === canonicalizeEmailClient(RESERVED_SUPER_ADMIN_EMAIL);
}

const VALID_ID_RE = /^[a-zA-Z0-9_\-]{1,128}$/;
const MAX_DISPLAY_NAME_LEN = 80;
const MAX_EMAIL_LEN = 120;
const MAX_ADDRESS_LEN = 240;
const MAX_CONV_TITLE_LEN = 160;
const MAX_CONV_PREVIEW_LEN = 280;
const MAX_ROLLING_SUMMARY_LEN = 2500;
const FIRESTORE_PARENT_TAIL_MESSAGES = 25;
export const FIRESTORE_CHUNK_SIZE = 60;
const MAX_CONV_MESSAGES = 50_000;
const MAX_MSG_TEXT_LEN = 8_000;
const MAX_RETRY_ATTEMPTS = 3;

const syncedChunkChecksums = new Map<string, string>();
const syncedChunkCounts = new Map<string, number>();

export interface FirestoreNormalizedMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
  images?: ChatImageAttachment[];
}

function compactImagesForFirestore(raw: unknown): ChatImageAttachment[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const out: ChatImageAttachment[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const img = item as Partial<ChatImageAttachment>;
    const id = typeof img.id === 'string' ? img.id.trim().slice(0, 64) : '';
    const url = typeof img.url === 'string' ? img.url.trim().slice(0, 180) : '';
    const mimeType = typeof img.mimeType === 'string' ? img.mimeType.trim().slice(0, 40) : '';
    if (!id || !url.startsWith('/api/media/') || !/^image\/(png|jpeg|webp|svg\+xml)$/i.test(mimeType)) {
      continue;
    }
    out.push({
      id,
      url,
      mimeType: mimeType.toLowerCase(),
      ...(typeof img.fileName === 'string' && img.fileName.trim()
        ? { fileName: img.fileName.trim().slice(0, 80) }
        : {}),
      ...(typeof img.prompt === 'string' && img.prompt.trim()
        ? { prompt: img.prompt.trim().slice(0, 240) }
        : {}),
      ...(img.aspectRatio ? { aspectRatio: img.aspectRatio } : {}),
      ...(img.quality ? { quality: img.quality } : {}),
      source: img.source === 'generated' || img.source === 'edited' ? img.source : 'uploaded',
      createdAt: String(img.createdAt || new Date().toISOString()).slice(0, 40),
    });
    if (out.length >= 6) break;
  }
  return out.length > 0 ? out : undefined;
}

export function partitionMessagesIntoChunks(
  messages: FirestoreNormalizedMessage[],
  chunkSize: number = FIRESTORE_CHUNK_SIZE
): FirestoreNormalizedMessage[][] {
  const safeSize = Math.max(1, Math.min(60, Math.floor(chunkSize)));
  const chunks: FirestoreNormalizedMessage[][] = [];
  for (let i = 0; i < messages.length; i += safeSize) {
    chunks.push(messages.slice(i, i + safeSize));
  }
  return chunks;
}

export interface PersistedFirestoreUserProfile {
  uid: string;
  userId: string;
  email: string;
  displayName: string;
  role: EnterpriseRole;
  status: 'active' | 'pending_verification' | 'suspended';
  emailVerified: boolean;
  authProvider: 'google' | 'password';
  address?: string;
  sessionDurationPreset?: SessionDurationPreset;
  loginCount: number;
  lastLoginAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface PersistedRegistrationEvent {
  id: string;
  actorUid: string;
  eventType:
    | 'registered'
    | 'reconciled'
    | 'login_synced'
    | 'profile_write_failed'
    | 'sync_mismatch'
    | 'duplicate_blocked'
    | 'super_admin_blocked';
  emailMasked: string;
  authProvider: 'google' | 'password';
  detail: string;
  createdAt: string | null;
}

export interface FirestoreReconcileResult {
  profile: PersistedFirestoreUserProfile;
  identityClass: 'super_admin' | 'registered_user';
  outcome: 'registered' | 'reconciled' | 'login_synced';
  verifiedFromServer: boolean;
}

export interface AdminFirestoreIdentitySnapshot {
  configured: boolean;
  totalPersistedUsers: number;
  users: PersistedFirestoreUserProfile[];
  events: PersistedRegistrationEvent[];
  eventCounts: {
    registered: number;
    reconciled: number;
    loginSynced: number;
    profileWriteFailed: number;
    syncMismatch: number;
    duplicateBlocked: number;
  };
  fetchedAt: string;
}

function toIsoString(val: unknown): string | null {
  if (!val) return null;
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'object' && val !== null && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === 'string') return val;
  return null;
}

export function maskEmailForTelemetry(email: string): string {
  const clean = email.trim().toLowerCase().slice(0, MAX_EMAIL_LEN);
  const at = clean.indexOf('@');
  if (at <= 0) return 'unknown@domain';
  const local = clean.slice(0, at);
  const domain = clean.slice(at + 1);
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}***@${domain}`.slice(0, MAX_EMAIL_LEN);
}

function sanitizeDisplayName(raw: string | null | undefined, email: string): string {
  const base = (raw || '').trim().replace(/\s+/g, ' ').slice(0, MAX_DISPLAY_NAME_LEN);
  if (base.length >= 2) return base;
  const fromEmail = email.split('@')[0]?.replace(/[^a-zA-Z0-9 ._-]/g, ' ').trim().slice(0, MAX_DISPLAY_NAME_LEN) || '';
  if (fromEmail.length >= 2) return fromEmail;
  return 'OmniAgent User';
}

function buildDeterministicUserId(uid: string): string {
  const safe = uid.replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 32) || 'user';
  return `usr_${safe}`;
}

function buildDeterministicAdminId(uid: string): string {
  const safe = uid.replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 32) || 'owner';
  return `adm_${safe}`;
}

function generateSafeEventId(prefix = 'evt'): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : Math.random().toString(36).slice(2, 12);
  return `${prefix}_${Date.now()}_${rand}`.slice(0, 128);
}

function isTransientFirestoreError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  const code =
    err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code).toLowerCase() : '';
  return (
    code === 'unavailable' ||
    code === 'aborted' ||
    code === 'deadline-exceeded' ||
    code === 'resource-exhausted' ||
    msg.includes('unavailable') ||
    msg.includes('aborted') ||
    msg.includes('deadline') ||
    msg.includes('network')
  );
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function computeSha256Hex(text: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const data = new TextEncoder().encode(text);
    const hashBuf = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(hashBuf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback deterministic 64-hex hash if subtle crypto unavailable
  let h1 = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h1 ^= text.charCodeAt(i);
    h1 = Math.imul(h1, 0x01000193);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0').repeat(8);
}

function parseProfileDoc(uid: string, data: Record<string, unknown>): PersistedFirestoreUserProfile {
  return {
    uid: String(data.uid ?? uid),
    userId: String(data.userId ?? buildDeterministicUserId(uid)),
    email: String(data.email ?? '').toLowerCase(),
    displayName: String(data.displayName ?? 'OmniAgent User'),
    role: (data.role as EnterpriseRole) || 'operator',
    status: (data.status as 'active' | 'pending_verification' | 'suspended') || 'active',
    emailVerified: data.emailVerified === true,
    authProvider: data.authProvider === 'password' ? 'password' : 'google',
    ...(typeof data.address === 'string' && data.address.length > 0 ? { address: data.address } : {}),
    ...(typeof data.sessionDurationPreset === 'string'
      ? { sessionDurationPreset: data.sessionDurationPreset as SessionDurationPreset }
      : {}),
    loginCount: typeof data.loginCount === 'number' ? data.loginCount : 1,
    lastLoginAt: toIsoString(data.lastLoginAt),
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
  };
}

async function logRegistrationEventSafe(params: {
  actorUid: string;
  eventType: PersistedRegistrationEvent['eventType'];
  email: string;
  authProvider: 'google' | 'password';
  detail: string;
}): Promise<void> {
  if (!db || !auth?.currentUser || auth.currentUser.uid !== params.actorUid) return;
  if (!VALID_ID_RE.test(params.actorUid)) return;
  const eventId = generateSafeEventId('regevt');
  const eventPath = `registration_events/${eventId}`;
  try {
    await setDoc(doc(db, 'registration_events', eventId), {
      id: eventId,
      actorUid: params.actorUid,
      eventType: params.eventType,
      emailMasked: maskEmailForTelemetry(params.email),
      authProvider: params.authProvider,
      detail: params.detail.trim().slice(0, 240) || params.eventType,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    // Non-fatal telemetry failure; never block verified auth but still emit diagnostic context
    console.warn(`Registration telemetry event skipped (${eventPath}):`, err instanceof Error ? err.message : String(err));
  }
}

/**
 * Atomically creates or updates `/users/{uid}` in Cloud Firestore with retry
 * on transient failures, followed by mandatory server read-back verification.
 * Also handles recovery of orphaned Authentication accounts missing a DB profile.
 */
export async function reconcileFirebaseUserProfile(
  firebaseUser: FirebaseUser,
  options?: { isNewSignIn?: boolean; intent?: FirebaseAuthIntent }
): Promise<FirestoreReconcileResult> {
  if (!db || !isFirebaseConfigured) {
    throw new Error('Cloud database persistence is not configured.');
  }
  const uid = firebaseUser.uid;
  const email = (firebaseUser.email || '').trim().toLowerCase().slice(0, MAX_EMAIL_LEN);
  if (!VALID_ID_RE.test(uid)) {
    throw new Error('Invalid authentication UID format.');
  }
  if (!email || !firebaseUser.emailVerified) {
    throw new Error('A verified email address is required before creating a user profile.');
  }

  const providerId = firebaseUser.providerData[0]?.providerId || 'google.com';
  const authProvider: 'google' | 'password' = providerId === 'password' ? 'password' : 'google';
  const displayName = sanitizeDisplayName(firebaseUser.displayName, email);
  const isOwnerEmail = isReservedSuperAdminEmailClient(email);
  const intent: FirebaseAuthIntent = options?.intent ?? 'login';

  // Reject non-Super-Admin accounts attempting to enter via the Super Admin gateway
  if (intent === 'super_admin_login' && !isOwnerEmail) {
    const err = new Error(
      'This login gateway is reserved exclusively for authorized Super Admin accounts.'
    ) as Error & { code?: string };
    err.code = 'NOT_SUPER_ADMIN';
    throw err;
  }

  // Absolute Super Admin exclusion from normal /users registration & login
  if (isOwnerEmail) {
    if (intent === 'register') {
      await logRegistrationEventSafe({
        actorUid: uid,
        eventType: 'super_admin_blocked',
        email,
        authProvider,
        detail: 'Blocked Google registration attempt using reserved Super Admin email.',
      });
      const err = new Error(
        'This email address is reserved for administrative access and cannot be registered as a normal user account.'
      ) as Error & { code?: string; redirectTo?: string };
      err.code = 'SUPER_ADMIN_EMAIL_RESERVED';
      err.redirectTo = 'super_admin_login';
      throw err;
    }
    if (intent !== 'super_admin_login') {
      const err = new Error(SUPER_ADMIN_LOGIN_REDIRECT_MSG) as Error & {
        code?: string;
        redirectTo?: string;
      };
      err.code = 'SUPER_ADMIN_LOGIN_REQUIRED';
      err.redirectTo = 'super_admin_login';
      throw err;
    }

    // Persist Super Admin strictly inside isolated /super_admins/{uid} (NEVER /users/{uid})
    const superAdminRef = doc(db, 'super_admins', uid);
    const adminId = buildDeterministicAdminId(uid);
    let adminOutcome: 'reconciled' | 'login_synced' = 'login_synced';
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(superAdminRef);
      if (!snap.exists()) {
        tx.set(superAdminRef, {
          uid,
          adminId,
          email: RESERVED_SUPER_ADMIN_EMAIL,
          displayName,
          role: 'admin',
          identityClass: 'super_admin',
          status: 'active',
          emailVerified: true,
          authProvider,
          loginCount: 1,
          lastLoginAt: serverTimestamp(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        adminOutcome = 'reconciled';
      } else if (options?.isNewSignIn !== false) {
        const existingData = snap.data();
        const prevCount = typeof existingData.loginCount === 'number' ? existingData.loginCount : 1;
        tx.update(superAdminRef, {
          displayName: sanitizeDisplayName(existingData.displayName as string | undefined, email),
          loginCount: prevCount + 1,
          lastLoginAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        adminOutcome = 'login_synced';
      }
    });

    // Bootstrap /admins/{uid} marker cleanly
    const adminMarkerRef = doc(db, 'admins', uid);
    try {
      const markerSnap = await getDocFromServer(adminMarkerRef);
      if (!markerSnap.exists()) {
        await setDoc(adminMarkerRef, {
          uid,
          email: RESERVED_SUPER_ADMIN_EMAIL,
          grantedBy: 'system-owner-bootstrap',
          createdAt: serverTimestamp(),
        });
      }
    } catch {
      // Non-fatal: isBootstrappedOwner() remains authoritative
    }

    const verifiedAdminSnap = await getDocFromServer(superAdminRef);
    if (!verifiedAdminSnap.exists()) {
      throw new Error('Super Admin identity verification failed after write.');
    }
    const vData = verifiedAdminSnap.data();
    return {
      profile: {
        uid,
        userId: String(vData.adminId ?? adminId),
        email: RESERVED_SUPER_ADMIN_EMAIL,
        displayName: String(vData.displayName ?? displayName),
        role: 'admin',
        status: 'active',
        emailVerified: true,
        authProvider,
        loginCount: typeof vData.loginCount === 'number' ? vData.loginCount : 1,
        lastLoginAt: toIsoString(vData.lastLoginAt),
        createdAt: toIsoString(vData.createdAt),
        updatedAt: toIsoString(vData.updatedAt),
      },
      identityClass: 'super_admin',
      outcome: adminOutcome,
      verifiedFromServer: true,
    };
  }

  const expectedRole: EnterpriseRole = 'operator';
  const userRef = doc(db, 'users', uid);
  const userPath = `users/${uid}`;

  const createdAgoMs = firebaseUser.metadata?.creationTime
    ? Date.now() - Date.parse(firebaseUser.metadata.creationTime)
    : 0;
  const isOlderOrphanedAuth = Number.isFinite(createdAgoMs) && createdAgoMs > 90_000;

  let outcome: 'registered' | 'reconciled' | 'login_synced' = 'login_synced';
  let lastError: unknown = null;

  for (let attempt = 1; attempt <= MAX_RETRY_ATTEMPTS; attempt += 1) {
    try {
      outcome = await runTransaction<'registered' | 'reconciled' | 'login_synced'>(db, async (tx) => {
        const snap = await tx.get(userRef);
        if (!snap.exists()) {
          tx.set(userRef, {
            uid,
            userId: buildDeterministicUserId(uid),
            email,
            displayName,
            role: expectedRole,
            status: 'active',
            emailVerified: true,
            authProvider,
            loginCount: 1,
            lastLoginAt: serverTimestamp(),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          return isOlderOrphanedAuth ? 'reconciled' : 'registered';
        }
        const existingData = snap.data();
        if (existingData.status === 'suspended') {
          throw new Error('This account has been suspended. Please contact the platform administrator.');
        }
        if (options?.isNewSignIn !== false) {
          const prevCount = typeof existingData.loginCount === 'number' ? existingData.loginCount : 1;
          tx.update(userRef, {
            displayName: sanitizeDisplayName(existingData.displayName as string | undefined, email),
            loginCount: prevCount + 1,
            lastLoginAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        return 'login_synced';
      });
      lastError = null;
      break;
    } catch (err) {
      lastError = err;
      if (attempt < MAX_RETRY_ATTEMPTS && isTransientFirestoreError(err)) {
        await sleep(250 * Math.pow(2, attempt - 1));
        continue;
      }
      await logRegistrationEventSafe({
        actorUid: uid,
        eventType: 'profile_write_failed',
        email,
        authProvider,
        detail: `Profile write failed after ${attempt} attempt(s).`,
      });
      handleFirestoreError(err, OperationType.WRITE, userPath);
    }
  }

  if (lastError) {
    handleFirestoreError(lastError, OperationType.WRITE, userPath);
  }

  // Bootstrap `/admins/{uid}` marker for verified platform owner if not yet present
  if (isOwnerEmail) {
    const adminRef = doc(db, 'admins', uid);
    try {
      const adminSnap = await getDocFromServer(adminRef);
      if (!adminSnap.exists()) {
        await setDoc(adminRef, {
          uid,
          email,
          grantedBy: 'system-owner-bootstrap',
          createdAt: serverTimestamp(),
        });
      }
    } catch {
      // Non-fatal: bootstrapped owner check in firestore.rules remains authoritative
    }
  }

  // Mandatory post-write server read-back verification (never trust optimistic cache)
  let verifiedSnap;
  try {
    verifiedSnap = await getDocFromServer(userRef);
  } catch (err) {
    await logRegistrationEventSafe({
      actorUid: uid,
      eventType: 'sync_mismatch',
      email,
      authProvider,
      detail: 'Post-write server verification read failed.',
    });
    handleFirestoreError(err, OperationType.GET, userPath);
  }

  if (!verifiedSnap.exists()) {
    await logRegistrationEventSafe({
      actorUid: uid,
      eventType: 'sync_mismatch',
      email,
      authProvider,
      detail: 'Profile missing during post-write server verification.',
    });
    throw new Error('Database write verification failed: user profile could not be confirmed.');
  }

  const verifiedData = verifiedSnap.data();
  if (verifiedData.uid !== uid || String(verifiedData.email || '').toLowerCase() !== email) {
    await logRegistrationEventSafe({
      actorUid: uid,
      eventType: 'sync_mismatch',
      email,
      authProvider,
      detail: 'Verified profile UID or email did not match authentication identity.',
    });
    throw new Error('Identity integrity mismatch detected between authentication and database profile.');
  }

  const profile = parseProfileDoc(uid, verifiedData);
  await logRegistrationEventSafe({
    actorUid: uid,
    eventType: outcome,
    email,
    authProvider,
    detail:
      outcome === 'registered'
        ? `Created and server-verified user profile (${profile.userId}).`
        : outcome === 'reconciled'
          ? `Recovered orphaned authentication identity into verified profile (${profile.userId}).`
          : `Verified login #${profile.loginCount} against persisted profile (${profile.userId}).`,
  });

  return {
    profile,
    identityClass: 'registered_user',
    outcome,
    verifiedFromServer: true,
  };
}

/**
 * Authenticates via Google Sign-In popup, enforces strict Super Admin vs registered user
 * separation based on `intent`, persists & server-verifies `/users/{uid}` or `/super_admins/{uid}`,
 * and returns the Firebase ID token for backend session exchange.
 */
export async function signInWithGoogleAndVerifyProfile(
  intent: FirebaseAuthIntent = 'login'
): Promise<{
  idToken: string;
  reconcile: FirestoreReconcileResult;
}> {
  if (!auth || !db || !isFirebaseConfigured) {
    throw new Error('Cloud authentication is not configured in this environment.');
  }
  const credential = await signInWithPopup(auth, googleProvider);
  const firebaseUser = credential.user;
  try {
    const reconcile = await reconcileFirebaseUserProfile(firebaseUser, {
      isNewSignIn: true,
      intent,
    });
    const idToken = await firebaseUser.getIdToken(true);
    return { idToken, reconcile };
  } catch (err) {
    // Do not leave user in a half-authenticated false-success state if DB persistence or gateway check failed
    await firebaseSignOut(auth).catch(() => {});
    throw err;
  }
}

export async function signOutFirebaseIfActive(): Promise<void> {
  if (!auth) return;
  if (auth.currentUser) {
    await firebaseSignOut(auth).catch(() => {});
  }
}

export function subscribeFirebaseAuthState(
  callback: (user: FirebaseUser | null) => void
): () => void {
  if (!auth || !isFirebaseConfigured) {
    callback(null);
    return () => {};
  }
  return onAuthStateChanged(auth, callback);
}

/**
 * Updates self-service editable profile fields (`displayName`, `address`, `sessionDurationPreset`)
 * in Cloud Firestore for the currently signed-in verified Firebase user.
 */
export async function updateFirestoreUserProfileFields(updates: {
  displayName?: string;
  address?: string;
  sessionDurationPreset?: SessionDurationPreset;
}): Promise<void> {
  if (!db || !auth?.currentUser || !auth.currentUser.emailVerified) return;
  if (isReservedSuperAdminEmailClient(auth.currentUser.email)) return;
  const uid = auth.currentUser.uid;
  const userPath = `users/${uid}`;
  const patch: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (typeof updates.displayName === 'string' && updates.displayName.trim().length >= 2) {
    patch.displayName = updates.displayName.trim().slice(0, MAX_DISPLAY_NAME_LEN);
  }
  if (typeof updates.address === 'string') {
    patch.address = updates.address.trim().slice(0, MAX_ADDRESS_LEN);
  }
  if (typeof updates.sessionDurationPreset === 'string') {
    patch.sessionDurationPreset = updates.sessionDurationPreset;
  }
  try {
    await updateDoc(doc(db, 'users', uid), patch);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, userPath);
  }
}

/**
 * Mirrors a user conversation to `/users/{uid}/conversations/{id}` in Cloud Firestore
 * and stores unlimited full message history in bounded 60-message chunks under
 * `/users/{uid}/conversations/{id}/message_chunks/{chunkId}`.
 */
export async function syncConversationToFirestore(session: ChatSession): Promise<boolean> {
  if (!db || !auth?.currentUser || !auth.currentUser.emailVerified) return false;
  if (isReservedSuperAdminEmailClient(auth.currentUser.email)) return false;
  const uid = auth.currentUser.uid;
  const safeId = session.id.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  if (!safeId || !VALID_ID_RE.test(uid)) return false;

  const allMessages: FirestoreNormalizedMessage[] = (session.messages || [])
    .slice(-MAX_CONV_MESSAGES)
    .map((m, idx) => {
      const compactImages = compactImagesForFirestore(m.images);
      return {
        id: String(m.id || `m_${idx}`).slice(0, 64),
        role: m.role === 'assistant' ? 'assistant' : 'user',
        text: String(m.text || '').slice(0, MAX_MSG_TEXT_LEN),
        createdAt: String(m.createdAt || new Date().toISOString()).slice(0, 40),
        ...(compactImages ? { images: compactImages } : {}),
      };
    });
  const tailMessages = allMessages.slice(-FIRESTORE_PARENT_TAIL_MESSAGES);
  const chunks = partitionMessagesIntoChunks(allMessages, FIRESTORE_CHUNK_SIZE);
  const chunkCount = chunks.length;
  const title = (session.title || 'Untitled Chat').trim().slice(0, MAX_CONV_TITLE_LEN) || 'Untitled Chat';
  const lastText = tailMessages[tailMessages.length - 1]?.text || '';
  const preview = lastText.replace(/\s+/g, ' ').trim().slice(0, MAX_CONV_PREVIEW_LEN);
  const rollingSummary =
    typeof session.rollingSummary === 'string'
      ? session.rollingSummary.trim().slice(0, MAX_ROLLING_SUMMARY_LEN)
      : '';
  const totalCount =
    typeof session.totalMessageCount === 'number' && session.totalMessageCount > allMessages.length
      ? Math.min(MAX_CONV_MESSAGES, Math.round(session.totalMessageCount))
      : allMessages.length;

  const checksumSha256 = await computeSha256Hex(
    `${safeId}|${title}|${session.pinned ? '1' : '0'}|${totalCount}|${chunkCount}|${rollingSummary}|${tailMessages.map((m) => `${m.id}:${m.role}:${m.text}:${m.images?.map((i) => i.id).join(',') ?? ''}`).join('\n')}`
  );

  const convRef = doc(db, 'users', uid, 'conversations', safeId);
  const convPath = `users/${uid}/conversations/${safeId}`;
  try {
    await runTransaction(db, async (tx) => {
      const existing = await tx.get(convRef);
      const baseFields = {
        title,
        pinned: Boolean(session.pinned),
        messageCount: totalCount,
        chunkCount,
        ...(rollingSummary ? { rollingSummary } : {}),
        preview,
        messages: tailMessages,
        checksumSha256,
        updatedAt: serverTimestamp(),
      };
      if (!existing.exists()) {
        tx.set(convRef, {
          id: safeId,
          ownerId: uid,
          ...baseFields,
          createdAt: serverTimestamp(),
        });
      } else {
        tx.update(convRef, baseFields);
      }
    });

    // Write only modified message chunks to stay well under the 1 MiB doc ceiling and conserve write quota
    for (let chunkIndex = 0; chunkIndex < chunks.length; chunkIndex += 1) {
      const slice = chunks[chunkIndex];
      const chunkId = `chunk_${String(chunkIndex).padStart(4, '0')}`;
      const chunkCacheKey = `${uid}/${safeId}/${chunkId}`;
      const chunkChecksum = await computeSha256Hex(
        `${safeId}|${chunkIndex}|${slice.map((m) => `${m.id}:${m.role}:${m.text}:${m.images?.map((i) => i.id).join(',') ?? ''}`).join('\n')}`
      );
      if (syncedChunkChecksums.get(chunkCacheKey) === chunkChecksum) {
        continue;
      }
      const chunkRef = doc(db, 'users', uid, 'conversations', safeId, 'message_chunks', chunkId);
      await runTransaction(db, async (tx) => {
        const existingChunk = await tx.get(chunkRef);
        if (!existingChunk.exists()) {
          tx.set(chunkRef, {
            id: chunkId,
            conversationId: safeId,
            ownerId: uid,
            chunkIndex,
            messageCount: slice.length,
            messages: slice,
            checksumSha256: chunkChecksum,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.update(chunkRef, {
            messageCount: slice.length,
            messages: slice,
            checksumSha256: chunkChecksum,
            updatedAt: serverTimestamp(),
          });
        }
      });
      syncedChunkChecksums.set(chunkCacheKey, chunkChecksum);
    }

    // Remove trailing obsolete chunks if messages were deleted/truncated
    const convKey = `${uid}/${safeId}`;
    const prevChunkCount = syncedChunkCounts.get(convKey) ?? 0;
    if (prevChunkCount > chunkCount) {
      for (let staleIdx = chunkCount; staleIdx < prevChunkCount; staleIdx += 1) {
        const staleId = `chunk_${String(staleIdx).padStart(4, '0')}`;
        syncedChunkChecksums.delete(`${convKey}/${staleId}`);
        await deleteDoc(
          doc(db, 'users', uid, 'conversations', safeId, 'message_chunks', staleId)
        ).catch(() => {});
      }
    }
    syncedChunkCounts.set(convKey, chunkCount);

    return true;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, convPath);
  }
}

export async function fetchConversationChunksFromFirestore(
  conversationId: string
): Promise<ChatSession['messages']> {
  if (!db || !auth?.currentUser || !auth.currentUser.emailVerified) return [];
  if (isReservedSuperAdminEmailClient(auth.currentUser.email)) return [];
  const uid = auth.currentUser.uid;
  const safeId = conversationId.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  if (!safeId || !VALID_ID_RE.test(uid)) return [];
  const colPath = `users/${uid}/conversations/${safeId}/message_chunks`;
  try {
    const q = query(
      collection(db, 'users', uid, 'conversations', safeId, 'message_chunks'),
      where('ownerId', '==', uid),
      orderBy('chunkIndex', 'asc'),
      limit(500)
    );
    const snap = await getDocs(q);
    const out: ChatSession['messages'] = [];
    for (const d of snap.docs) {
      const data = d.data();
      const rawMsgs = Array.isArray(data.messages) ? data.messages : [];
      for (let i = 0; i < rawMsgs.length; i += 1) {
        const m = rawMsgs[i] as Record<string, unknown>;
        const compactImages = compactImagesForFirestore(m.images);
        out.push({
          id: typeof m.id === 'string' && m.id ? m.id : `${d.id}_m_${i}`,
          role: m.role === 'assistant' ? 'assistant' : 'user',
          text: typeof m.text === 'string' ? m.text : '',
          createdAt: typeof m.createdAt === 'string' ? m.createdAt : new Date().toISOString(),
          ...(compactImages ? { images: compactImages } : {}),
        });
      }
    }
    return out;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, colPath);
  }
}

export async function fetchConversationsFromFirestore(maxItems = 50): Promise<ChatSession[]> {
  if (!db || !auth?.currentUser || !auth.currentUser.emailVerified) return [];
  if (isReservedSuperAdminEmailClient(auth.currentUser.email)) return [];
  const uid = auth.currentUser.uid;
  const colPath = `users/${uid}/conversations`;
  try {
    const q = query(
      collection(db, 'users', uid, 'conversations'),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(Math.min(Math.max(1, maxItems), 100))
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      const createdAt = toIsoString(data.createdAt) || new Date().toISOString();
      const updatedAt = toIsoString(data.updatedAt) || createdAt;
      const msgs = Array.isArray(data.messages)
        ? data.messages.map((m: Record<string, unknown>, i: number) => {
            const compactImages = compactImagesForFirestore(m.images);
            return {
              id: typeof m.id === 'string' && m.id ? m.id : `m_${i}`,
              role: m.role === 'assistant' ? ('assistant' as const) : ('user' as const),
              text: typeof m.text === 'string' ? m.text : '',
              createdAt: typeof m.createdAt === 'string' ? m.createdAt : createdAt,
              ...(compactImages ? { images: compactImages } : {}),
            };
          })
        : [];
      const totalCount =
        typeof data.messageCount === 'number' && data.messageCount >= msgs.length
          ? data.messageCount
          : msgs.length;
      return {
        id: String(data.id || d.id),
        title: String(data.title || 'Untitled Chat'),
        projectId: null,
        pinned: Boolean(data.pinned),
        messages: msgs,
        totalMessageCount: totalCount,
        ...(typeof data.rollingSummary === 'string' && data.rollingSummary
          ? { rollingSummary: data.rollingSummary }
          : {}),
        ...(totalCount > msgs.length ? { partiallyHydrated: true } : {}),
        createdAt,
        updatedAt,
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, colPath);
  }
}

export async function deleteConversationFromFirestore(conversationId: string): Promise<void> {
  if (!db || !auth?.currentUser || !auth.currentUser.emailVerified) return;
  if (isReservedSuperAdminEmailClient(auth.currentUser.email)) return;
  const uid = auth.currentUser.uid;
  const safeId = conversationId.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  if (!safeId) return;
  const convPath = `users/${uid}/conversations/${safeId}`;
  try {
    const chunkQuery = query(
      collection(db, 'users', uid, 'conversations', safeId, 'message_chunks'),
      where('ownerId', '==', uid),
      limit(500)
    );
    const chunkSnap = await getDocs(chunkQuery).catch(() => null);
    if (chunkSnap && !chunkSnap.empty) {
      await Promise.all(
        chunkSnap.docs.map((chunkDoc) => {
          syncedChunkChecksums.delete(`${uid}/${safeId}/${chunkDoc.id}`);
          return deleteDoc(chunkDoc.ref).catch(() => {});
        })
      );
    }
    syncedChunkCounts.delete(`${uid}/${safeId}`);
    await deleteDoc(doc(db, 'users', uid, 'conversations', safeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, convPath);
  }
}

/**
 * One-time quota-efficient snapshot of persisted Cloud Firestore user accounts
 * and registration telemetry events for verified administrators.
 */
export async function fetchAdminFirestoreIdentitySnapshot(): Promise<AdminFirestoreIdentitySnapshot | null> {
  if (!db || !auth?.currentUser || !auth.currentUser.emailVerified) return null;
  try {
    const usersCol = collection(db, 'users');
    const [countSnap, usersSnap, eventsSnap] = await Promise.all([
      getCountFromServer(usersCol),
      getDocs(query(usersCol, orderBy('createdAt', 'desc'), limit(200))),
      getDocs(
        query(collection(db, 'registration_events'), orderBy('createdAt', 'desc'), limit(100))
      ),
    ]);

    const users = usersSnap.docs.map((d) => parseProfileDoc(d.id, d.data()));
    const events: PersistedRegistrationEvent[] = eventsSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: String(data.id || d.id),
        actorUid: String(data.actorUid || ''),
        eventType: (data.eventType as PersistedRegistrationEvent['eventType']) || 'login_synced',
        emailMasked: String(data.emailMasked || 'u***@domain'),
        authProvider: data.authProvider === 'password' ? 'password' : 'google',
        detail: String(data.detail || ''),
        createdAt: toIsoString(data.createdAt),
      };
    });

    const eventCounts = {
      registered: 0,
      reconciled: 0,
      loginSynced: 0,
      profileWriteFailed: 0,
      syncMismatch: 0,
      duplicateBlocked: 0,
    };
    for (const ev of events) {
      if (ev.eventType === 'registered') eventCounts.registered += 1;
      else if (ev.eventType === 'reconciled') eventCounts.reconciled += 1;
      else if (ev.eventType === 'login_synced') eventCounts.loginSynced += 1;
      else if (ev.eventType === 'profile_write_failed') eventCounts.profileWriteFailed += 1;
      else if (ev.eventType === 'sync_mismatch') eventCounts.syncMismatch += 1;
      else if (ev.eventType === 'duplicate_blocked') eventCounts.duplicateBlocked += 1;
    }

    return {
      configured: true,
      totalPersistedUsers: countSnap.data().count,
      users,
      events,
      eventCounts,
      fetchedAt: new Date().toISOString(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'users');
  }
}
