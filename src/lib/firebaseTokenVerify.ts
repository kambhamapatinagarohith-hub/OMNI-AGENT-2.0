import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface VerifiedFirebaseIdToken {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName: string;
  authProvider: 'google' | 'password';
  issuedAtSec: number;
  expiresAtSec: number;
  authTimeSec: number;
  projectId: string;
}

interface CertCache {
  certs: Record<string, string>;
  expiresAtMs: number;
}

const GOOGLE_CERT_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const CLOCK_SKEW_TOLERANCE_SEC = 300;
const DEFAULT_CERT_TTL_MS = 60 * 60 * 1000;

let cachedCerts: CertCache | null = null;
let cachedProjectId: string | null | undefined;

export function loadConfiguredFirebaseProjectId(baseDir = process.cwd()): string | null {
  const fromEnv = process.env.FIREBASE_PROJECT_ID?.trim();
  if (fromEnv && fromEnv !== 'remixed-project-id') {
    return fromEnv;
  }
  if (cachedProjectId !== undefined && baseDir === process.cwd()) {
    return cachedProjectId;
  }
  try {
    const configPath = path.resolve(baseDir, 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) {
      if (baseDir === process.cwd()) cachedProjectId = null;
      return null;
    }
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as { projectId?: unknown };
    const pid =
      typeof raw.projectId === 'string' &&
      raw.projectId.trim().length > 0 &&
      raw.projectId.trim() !== 'remixed-project-id'
        ? raw.projectId.trim()
        : null;
    if (baseDir === process.cwd()) cachedProjectId = pid;
    return pid;
  } catch {
    if (baseDir === process.cwd()) cachedProjectId = null;
    return null;
  }
}

function decodeBase64UrlJson<T>(segment: string): T {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  const raw = Buffer.from(normalized + pad, 'base64').toString('utf8');
  return JSON.parse(raw) as T;
}

function decodeBase64UrlBuffer(segment: string): Buffer {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, 'base64');
}

function parseMaxAgeMs(cacheControl: string | null): number {
  if (!cacheControl) return DEFAULT_CERT_TTL_MS;
  const m = cacheControl.match(/max-age\s*=\s*(\d+)/i);
  if (!m) return DEFAULT_CERT_TTL_MS;
  const sec = Number(m[1]);
  if (!Number.isFinite(sec) || sec <= 0) return DEFAULT_CERT_TTL_MS;
  return Math.min(Math.max(sec * 1000, 60_000), 24 * 60 * 60 * 1000);
}

async function fetchGooglePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && cachedCerts && cachedCerts.expiresAtMs > now) {
    return cachedCerts.certs;
  }
  const CERT_TIMEOUT_MS = 12_000;
  const MAX_ATTEMPTS = 2;
  let lastErr: unknown = null;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), CERT_TIMEOUT_MS);
    try {
      const res = await fetch(GOOGLE_CERT_URL, {
        method: 'GET',
        signal: ctrl.signal,
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) {
        throw new Error(`Unable to fetch Firebase verification certificates (HTTP ${res.status}).`);
      }
      const certs = (await res.json()) as Record<string, string>;
      if (!certs || typeof certs !== 'object' || Object.keys(certs).length === 0) {
        throw new Error('Firebase verification certificate payload was empty.');
      }
      cachedCerts = {
        certs,
        expiresAtMs: now + parseMaxAgeMs(res.headers.get('cache-control')),
      };
      return certs;
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      lastErr = isAbort
        ? new Error('Firebase verification certificate request timed out. Please retry.')
        : err;
      if (attempt < MAX_ATTEMPTS) {
        await new Promise((r) => setTimeout(r, 350));
        continue;
      }
    } finally {
      clearTimeout(timer);
    }
  }

  // Serve previously verified Google public keys if upstream briefly timed out
  if (cachedCerts && Object.keys(cachedCerts.certs).length > 0) {
    return cachedCerts.certs;
  }
  throw lastErr instanceof Error
    ? lastErr
    : new Error('Unable to reach Google authentication servers. Please try again.');
}

/**
 * Cryptographically verifies a Firebase Auth ID token (RS256) using Google's
 * official x509 public keys without requiring server-side IAM privileges.
 */
export async function verifyFirebaseIdToken(
  idToken: string,
  options?: {
    projectId?: string;
    nowSec?: number;
    publicKeysByKid?: Record<string, string>;
  }
): Promise<VerifiedFirebaseIdToken> {
  if (typeof idToken !== 'string' || idToken.trim().length < 40 || idToken.length > 16_384) {
    throw new Error('Invalid Firebase ID token format.');
  }

  const projectId = (options?.projectId ?? loadConfiguredFirebaseProjectId())?.trim();
  if (!projectId) {
    throw new Error('Firebase project configuration is not initialized on the server.');
  }

  const parts = idToken.trim().split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed Firebase ID token.');
  }
  const [headerSeg, payloadSeg, sigSeg] = parts;

  let header: { alg?: unknown; kid?: unknown; typ?: unknown };
  let payload: Record<string, unknown>;
  try {
    header = decodeBase64UrlJson<{ alg?: unknown; kid?: unknown; typ?: unknown }>(headerSeg);
    payload = decodeBase64UrlJson<Record<string, unknown>>(payloadSeg);
  } catch {
    throw new Error('Unable to parse Firebase ID token payload.');
  }

  if (header.alg !== 'RS256') {
    throw new Error('Unsupported Firebase ID token signature algorithm.');
  }
  if (typeof header.kid !== 'string' || !/^[a-zA-Z0-9_\-]{1,128}$/.test(header.kid)) {
    throw new Error('Missing or invalid Firebase ID token key identifier.');
  }

  let certPem: string | undefined;
  if (options?.publicKeysByKid) {
    certPem = options.publicKeysByKid[header.kid];
  } else {
    let certs = await fetchGooglePublicCerts(false);
    certPem = certs[header.kid];
    if (!certPem) {
      certs = await fetchGooglePublicCerts(true);
      certPem = certs[header.kid];
    }
  }
  if (!certPem) {
    throw new Error('Unknown Firebase ID token signing key.');
  }

  const signingInput = `${headerSeg}.${payloadSeg}`;
  const signatureBuf = decodeBase64UrlBuffer(sigSeg);
  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(signingInput);
  verifier.end();
  const sigValid = verifier.verify(certPem, signatureBuf);
  if (!sigValid) {
    throw new Error('Firebase ID token cryptographic signature verification failed.');
  }

  const nowSec = options?.nowSec ?? Math.floor(Date.now() / 1000);
  const exp = typeof payload.exp === 'number' ? payload.exp : Number.NaN;
  const iat = typeof payload.iat === 'number' ? payload.iat : Number.NaN;
  const authTime = typeof payload.auth_time === 'number' ? payload.auth_time : iat;
  const expectedIss = `https://securetoken.google.com/${projectId}`;

  if (payload.iss !== expectedIss) {
    throw new Error('Firebase ID token issuer mismatch.');
  }
  if (payload.aud !== projectId) {
    throw new Error('Firebase ID token audience mismatch.');
  }
  if (!Number.isFinite(exp) || exp <= nowSec - CLOCK_SKEW_TOLERANCE_SEC) {
    throw new Error('Firebase ID token has expired. Please sign in again.');
  }
  if (!Number.isFinite(iat) || iat > nowSec + CLOCK_SKEW_TOLERANCE_SEC) {
    throw new Error('Firebase ID token issued-at time is invalid.');
  }
  if (!Number.isFinite(authTime) || authTime > nowSec + CLOCK_SKEW_TOLERANCE_SEC) {
    throw new Error('Firebase ID token authentication time is invalid.');
  }

  const sub = typeof payload.sub === 'string' ? payload.sub.trim() : '';
  if (!sub || sub.length > 128 || !/^[a-zA-Z0-9_\-]+$/.test(sub)) {
    throw new Error('Firebase ID token subject UID is invalid.');
  }

  const rawEmail = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  if (!rawEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(rawEmail)) {
    throw new Error('Firebase ID token does not include a valid email address.');
  }
  const emailVerified = payload.email_verified === true;
  if (!emailVerified) {
    throw new Error('Please verify your email address before signing in.');
  }

  const firebaseClaim = payload.firebase as { sign_in_provider?: unknown } | undefined;
  const signInProvider =
    typeof firebaseClaim?.sign_in_provider === 'string' ? firebaseClaim.sign_in_provider : '';
  const authProvider: 'google' | 'password' =
    signInProvider === 'password' ? 'password' : 'google';

  const rawName =
    typeof payload.name === 'string' && payload.name.trim().length >= 2
      ? payload.name.trim().replace(/\s+/g, ' ').slice(0, 80)
      : rawEmail.split('@')[0].slice(0, 80) || 'OMNI 2.0 User';

  return {
    uid: sub,
    email: rawEmail,
    emailVerified: true,
    displayName: rawName.length >= 2 ? rawName : 'OMNI 2.0 User',
    authProvider,
    issuedAtSec: iat,
    expiresAtSec: exp,
    authTimeSec: authTime,
    projectId,
  };
}
