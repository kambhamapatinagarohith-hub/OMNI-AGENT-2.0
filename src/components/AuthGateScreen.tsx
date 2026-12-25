import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Info,
  KeyRound,
  Lock,
  MailCheck,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import {
  LoginFailureError,
  completeMfaLogin,
  confirmPasswordReset,
  continueAsGuest,
  convertGuestSessionApi,
  exchangeFirebaseIdTokenForSession,
  isMfaChallengeResponse,
  loginOperator,
  loginSuperAdmin,
  requestPasswordRecovery,
  resendEmailVerification,
  setupInitialOperator,
  signupPublicUser,
  verifyEmailCode,
  type AuthStatusState,
  type GuestConversionApiResult,
  type GuestConversionPayload,
  type OperatorUser,
} from '../lib/autonomousClient';
import { isFirebaseConfigured } from '../lib/firebase';
import {
  signInWithGoogleAndVerifyProfile,
  signOutFirebaseIfActive,
} from '../lib/firebaseIdentity';
import {
  OFFICIAL_ANNOUNCEMENT,
  OFFICIAL_BRANDING,
  PRIVACY_GOVERNANCE_POINTS,
} from '../lib/branding';
import {
  GUEST_CONVERSION_PROMPTS,
  GUEST_TRANSFER_COPY,
  type GuestConversionReason,
} from '../lib/guestAccess';
import { shouldSkipLaunchIntro } from '../lib/launchScene';
import { STATUS_TONE_STYLES } from '../lib/statusTone';
import {
  SESSION_DURATION_OPTIONS,
  type SessionDurationPreset,
} from '../lib/sessionManager';
import type { ResolvedTheme } from '../lib/themeEngine';
import { CinematicLaunchScreen } from './CinematicLaunchScreen';
import { CinematicNeuralCanvas } from './CinematicNeuralCanvas';
import { OmniAgentLogo } from './OmniAgentLogo';

type AuthViewMode =
  | 'register'
  | 'login'
  | 'super_admin'
  | 'verify'
  | 'mfa'
  | 'forgot'
  | 'reset'
  | 'setup';
type GateStage = 'launch' | 'auth';

export interface GuestConversionContextProps {
  activeGuestToken: string;
  reason: GuestConversionReason;
  initialMode: 'register' | 'login';
  guestConversations: Array<{
    id: string;
    title: string;
    messages: Array<{ role: 'user' | 'assistant'; text: string; createdAt?: string }>;
    updatedAt: string;
  }>;
  onCancelToGuest: () => void;
}

interface AuthGateScreenProps {
  authStatus: AuthStatusState;
  resolvedTheme?: ResolvedTheme;
  sessionNotice?: string;
  guestConversionContext?: GuestConversionContextProps | null;
  onAuthenticated: (user: OperatorUser, guestConversion?: GuestConversionApiResult) => void;
  onOpenAbout: () => void;
}

export function AuthGateScreen({
  authStatus,
  resolvedTheme = 'dark',
  sessionNotice,
  guestConversionContext = null,
  onAuthenticated,
  onOpenAbout,
}: AuthGateScreenProps) {
  const initialSkip =
    typeof window !== 'undefined'
      ? shouldSkipLaunchIntro(
          window.location.search,
          typeof window.matchMedia === 'function' &&
            window.matchMedia('(prefers-reduced-motion: reduce)').matches
        )
      : false;
  const initialAutostart =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('autostart') === '1';

  const [stage, setStage] = useState<GateStage>(() =>
    sessionNotice || initialAutostart ? 'auth' : 'launch'
  );
  const [instantLaunchReveal, setInstantLaunchReveal] = useState<boolean>(initialSkip);
  const [mobileAuthFirst, setMobileAuthFirst] = useState<boolean>(true);
  const [mode, setMode] = useState<AuthViewMode>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [sessionPreset, setSessionPreset] = useState<'saved' | SessionDurationPreset>('saved');
  const [privacyConsent, setPrivacyConsent] = useState(false);
  const [showPrivacyDetails, setShowPrivacyDetails] = useState(false);

  // Admin setup defaults (only used when workspace is uninitialized)
  const [adminName, setAdminName] = useState<string>(OFFICIAL_BRANDING.developerName);
  const [adminEmail, setAdminEmail] = useState<string>(OFFICIAL_BRANDING.defaultAdminEmail);
  const [adminConsent, setAdminConsent] = useState(true);

  // Verification & recovery state
  const [pendingEmail, setPendingEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [deliveryMode, setDeliveryMode] = useState<'email' | 'preview'>('preview');
  const [deliveryMessage, setDeliveryMessage] = useState('');
  const [previewCode, setPreviewCode] = useState<string | null>(null);
  const [unverifiedLoginEmail, setUnverifiedLoginEmail] = useState<string | null>(null);
  const [superAdminRedirectEmail, setSuperAdminRedirectEmail] = useState<string | null>(null);
  const [mfaChallengeToken, setMfaChallengeToken] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState('');

  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleSubmitting, setIsGoogleSubmitting] = useState(false);
  const [isGuestStarting, setIsGuestStarting] = useState(false);
  const [guestError, setGuestError] = useState('');
  const [transferDecision, setTransferDecision] = useState<'transfer' | 'fresh' | null>(null);
  const [selectedTransferIds, setSelectedTransferIds] = useState<string[]>([]);
  const signupAttemptKeyRef = useRef<{ email: string; key: string } | null>(null);
  const googleAuthEnabled = isFirebaseConfigured && authStatus.firebaseConfigured !== false;

  useEffect(() => {
    if (!guestConversionContext) {
      setTransferDecision(null);
      setSelectedTransferIds([]);
      return;
    }
    setInstantLaunchReveal(true);
    setStage('auth');
    setMobileAuthFirst(true);
    setMode(guestConversionContext.initialMode);
    setSelectedTransferIds(guestConversionContext.guestConversations.map((c) => c.id));
    setTransferDecision(null);
    setError('');
    setSuccessMsg('');
  }, [guestConversionContext]);

  const handleContinueAsGuest = async () => {
    if (isSubmitting || isGoogleSubmitting || isGuestStarting) return;
    setGuestError('');
    setError('');
    setIsGuestStarting(true);
    try {
      const res = await continueAsGuest();
      onAuthenticated(res.user);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to start guest preview.';
      setGuestError(msg);
      if (stage === 'auth') {
        setError(msg);
      }
    } finally {
      setIsGuestStarting(false);
    }
  };

  const resolveGuestConversionPayload = (
    requireExplicitIfChatsExist: boolean
  ): GuestConversionPayload | undefined | 'BLOCKED' => {
    if (!guestConversionContext) return undefined;
    if (guestConversionContext.guestConversations.length === 0) {
      return {
        guestToken: guestConversionContext.activeGuestToken,
        decision: 'fresh',
        consent: false,
      };
    }
    if (transferDecision === null) {
      if (requireExplicitIfChatsExist) {
        setError(
          `Please choose "${GUEST_TRANSFER_COPY.yesLabel}" or "${GUEST_TRANSFER_COPY.noLabel}" before continuing.`
        );
        return 'BLOCKED';
      }
      return {
        guestToken: guestConversionContext.activeGuestToken,
        decision: 'fresh',
        consent: false,
      };
    }
    if (transferDecision === 'transfer') {
      if (selectedTransferIds.length === 0) {
        setError(
          'Select at least one guest conversation to transfer, or select "NO, START FRESH."'
        );
        return 'BLOCKED';
      }
      return {
        guestToken: guestConversionContext.activeGuestToken,
        decision: 'transfer',
        consent: true,
        conversationIds: selectedTransferIds,
      };
    }
    return {
      guestToken: guestConversionContext.activeGuestToken,
      decision: 'fresh',
      consent: false,
    };
  };

  const toggleTransferConversationId = (id: string) => {
    setSelectedTransferIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const renderGuestTransferSection = () => {
    if (!guestConversionContext || guestConversionContext.guestConversations.length === 0) {
      return null;
    }
    const convs = guestConversionContext.guestConversations;
    return (
      <div
        data-testid="guest-transfer-consent-card"
        className="rounded-xl border border-blue-200 bg-blue-50/75 p-3.5 text-xs dark:border-sky-400/35 dark:bg-[#0b1f42]"
      >
        <p className="font-semibold leading-snug text-slate-900 dark:text-white">
          {GUEST_TRANSFER_COPY.question}
        </p>
        <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
          {GUEST_TRANSFER_COPY.consentHelper}
        </p>

        <div className="mt-2.5 space-y-2">
          <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-blue-200/80 bg-white/90 px-3 py-2 font-semibold text-slate-800 transition-colors hover:border-blue-400 dark:border-[#24437a] dark:bg-[#07142b] dark:text-slate-100">
            <input
              type="radio"
              name="guest-transfer-decision"
              data-testid="guest-transfer-yes-radio"
              checked={transferDecision === 'transfer'}
              onChange={() => {
                setTransferDecision('transfer');
                if (selectedTransferIds.length === 0) {
                  setSelectedTransferIds(convs.map((c) => c.id));
                }
                setError('');
              }}
              className="h-3.5 w-3.5 text-[#2563eb]"
            />
            <span>{GUEST_TRANSFER_COPY.yesLabel}</span>
          </label>

          {transferDecision === 'transfer' && (
            <div className="ml-2 space-y-1.5 rounded-lg border border-blue-100 bg-white/80 p-2.5 dark:border-[#1c3666] dark:bg-[#061124]">
              {convs.map((conv) => (
                <label
                  key={conv.id}
                  className="flex cursor-pointer items-center justify-between gap-2 text-[11px] text-slate-700 dark:text-slate-200"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <input
                      type="checkbox"
                      checked={selectedTransferIds.includes(conv.id)}
                      onChange={() => toggleTransferConversationId(conv.id)}
                      className="h-3.5 w-3.5 shrink-0 rounded border-slate-300 text-[#2563eb]"
                    />
                    <span className="truncate font-medium">{conv.title || 'Guest Chat'}</span>
                  </span>
                  <span className="shrink-0 text-[10px] text-slate-500 dark:text-slate-400">
                    {conv.messages.length} msgs
                  </span>
                </label>
              ))}
            </div>
          )}

          <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white/90 px-3 py-2 font-semibold text-slate-700 transition-colors hover:border-slate-400 dark:border-[#24437a] dark:bg-[#07142b] dark:text-slate-200">
            <input
              type="radio"
              name="guest-transfer-decision"
              data-testid="guest-transfer-no-radio"
              checked={transferDecision === 'fresh'}
              onChange={() => {
                setTransferDecision('fresh');
                setError('');
              }}
              className="h-3.5 w-3.5 text-[#2563eb]"
            />
            <span>{GUEST_TRANSFER_COPY.noLabel}</span>
          </label>
        </div>
      </div>
    );
  };

  const getOrCreateSignupIdempotencyKey = (normalizedEmail: string): string => {
    if (signupAttemptKeyRef.current?.email === normalizedEmail) {
      return signupAttemptKeyRef.current.key;
    }
    const raw =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID().replace(/-/g, '')
        : `${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
    const key = `reg_${raw}`.slice(0, 64);
    signupAttemptKeyRef.current = { email: normalizedEmail, key };
    return key;
  };

  const formatGoogleAuthError = (err: unknown): string => {
    const raw = err instanceof Error ? err.message : String(err);
    const code =
      err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code) : '';
    if (code === 'auth/popup-closed-by-user' || raw.includes('popup-closed-by-user')) {
      return 'Google sign-in popup was closed before completing authentication.';
    }
    if (code === 'auth/popup-blocked' || raw.includes('popup-blocked')) {
      return 'Your browser blocked the Google sign-in popup. Please allow popups for this site and try again.';
    }
    if (code === 'auth/cancelled-popup-request') {
      return 'Another sign-in popup was already open. Please try again.';
    }
    if (
      code === 'auth/network-request-failed' ||
      code === 'deadline-exceeded' ||
      raw.includes('network-request-failed') ||
      raw.toLowerCase().includes('deadline-exceeded') ||
      raw.toLowerCase().includes('timed out') ||
      raw.toLowerCase().includes('timeout') ||
      raw.includes('AbortError')
    ) {
      return 'Google sign-in timed out while reaching the cloud authentication service. Please check your connection and try again.';
    }
    if (code === 'auth/internal-error' || raw.includes('auth/internal-error')) {
      return 'Cloud authentication encountered a temporary interruption. Please retry in a moment.';
    }
    if (raw.startsWith('{') && raw.includes('"operationType"')) {
      return 'Authenticated with Google, but database profile verification failed. Please retry or check database permissions.';
    }
    return raw || 'Unable to complete Google sign-in and verify database profile.';
  };

  const handleGoogleSignIn = async (overrideIntent?: 'login' | 'register' | 'super_admin_login') => {
    if (!googleAuthEnabled || isSubmitting || isGoogleSubmitting) return;
    setError('');
    setSuccessMsg('');
    setUnverifiedLoginEmail(null);
    setSuperAdminRedirectEmail(null);
    setIsGoogleSubmitting(true);
    const intent: 'login' | 'register' | 'super_admin_login' =
      overrideIntent ??
      (mode === 'super_admin'
        ? 'super_admin_login'
        : mode === 'register'
          ? 'register'
          : 'login');
    const resolvedGuestConv =
      intent !== 'super_admin_login' ? resolveGuestConversionPayload(true) : undefined;
    if (resolvedGuestConv === 'BLOCKED') {
      setIsGoogleSubmitting(false);
      return;
    }
    try {
      const { idToken, reconcile } = await signInWithGoogleAndVerifyProfile(intent);
      if (!reconcile.verifiedFromServer) {
        throw new Error('Database profile verification failed after authentication.');
      }
      const exchanged = await exchangeFirebaseIdTokenForSession({
        idToken,
        firestoreUserId: reconcile.profile.userId,
        intent,
        channel: intent === 'super_admin_login' ? 'super_admin' : 'user',
        ...(sessionPreset !== 'saved' ? { sessionDurationPreset: sessionPreset } : {}),
        ...(resolvedGuestConv ? { guestConversion: resolvedGuestConv } : {}),
      });
      onAuthenticated(exchanged.user, exchanged.guestConversion);
    } catch (err) {
      await signOutFirebaseIfActive().catch(() => {});
      const errCode =
        err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code) : '';
      if (
        errCode === 'SUPER_ADMIN_LOGIN_REQUIRED' ||
        errCode === 'SUPER_ADMIN_EMAIL_RESERVED'
      ) {
        setSuperAdminRedirectEmail(email.trim() || OFFICIAL_BRANDING.defaultAdminEmail);
      }
      setError(formatGoogleAuthError(err));
    } finally {
      setIsGoogleSubmitting(false);
    }
  };

  // Reset transient feedback when switching views
  const switchMode = (
    next: AuthViewMode,
    opts?: { preserveSuccess?: boolean; scrollToForm?: boolean }
  ) => {
    setMode(next);
    setError('');
    if (!opts?.preserveSuccess) setSuccessMsg('');
    setUnverifiedLoginEmail(null);
    setSuperAdminRedirectEmail(null);
    setShowPassword(false);
    if (opts?.scrollToForm && typeof document !== 'undefined' && window.innerWidth < 1024) {
      document.getElementById('omni-auth-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  // Jump straight to auth login view if a session-expiry notice appears
  useEffect(() => {
    if (sessionNotice) {
      setStage('auth');
      setMode('login');
      setInstantLaunchReveal(true);
    }
  }, [sessionNotice]);

  // If workspace becomes initialized while on setup tab, return to login
  useEffect(() => {
    if (authStatus.initialized && mode === 'setup') {
      setMode('login');
    }
  }, [authStatus.initialized, mode]);

  const openAuthStage = (nextMode: 'login' | 'register', prioritizeFormOnMobile = false) => {
    setInstantLaunchReveal(true);
    setMobileAuthFirst(prioritizeFormOnMobile);
    setStage('auth');
    switchMode(nextMode);
  };

  const returnToLaunch = () => {
    setInstantLaunchReveal(true);
    setStage('launch');
  };

  const handleLoginSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    setUnverifiedLoginEmail(null);
    setSuperAdminRedirectEmail(null);
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setError('Please enter your email address and password.');
      return;
    }
    const resolvedGuestConv = resolveGuestConversionPayload(true);
    if (resolvedGuestConv === 'BLOCKED') {
      return;
    }
    setIsSubmitting(true);
    try {
      const result = await loginOperator({
        email: trimmedEmail,
        password,
        ...(sessionPreset !== 'saved' ? { sessionDurationPreset: sessionPreset } : {}),
      });
      setPassword('');
      if (isMfaChallengeResponse(result)) {
        setMfaChallengeToken(result.mfaChallengeToken);
        setPendingEmail(result.email);
        setMfaCode('');
        setSuccessMsg('Enter the 6-digit code from your authenticator app or a recovery code.');
        switchMode('mfa', { preserveSuccess: true });
        return;
      }
      let guestConversionResult: GuestConversionApiResult | undefined;
      if (resolvedGuestConv) {
        try {
          guestConversionResult = await convertGuestSessionApi(resolvedGuestConv);
        } catch {
          // Non-fatal fallback: registered login still succeeded
        }
      }
      onAuthenticated(result, guestConversionResult);
    } catch (err) {
      if (err instanceof LoginFailureError && err.code === 'EMAIL_UNVERIFIED') {
        setUnverifiedLoginEmail(trimmedEmail);
      } else if (
        err instanceof LoginFailureError &&
        (err.code === 'SUPER_ADMIN_LOGIN_REQUIRED' || err.code === 'SUPER_ADMIN_EMAIL_RESERVED')
      ) {
        setSuperAdminRedirectEmail(trimmedEmail);
      }
      setError(err instanceof Error ? err.message : 'Unable to sign in. Please check your credentials.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSuperAdminLoginSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    setUnverifiedLoginEmail(null);
    setSuperAdminRedirectEmail(null);
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setError('Please enter your authorized Super Admin email and password or passcode.');
      return;
    }
    setIsSubmitting(true);
    try {
      const result = await loginSuperAdmin({
        email: trimmedEmail,
        password,
        ...(sessionPreset !== 'saved' ? { sessionDurationPreset: sessionPreset } : {}),
      });
      setPassword('');
      if (isMfaChallengeResponse(result)) {
        setMfaChallengeToken(result.mfaChallengeToken);
        setPendingEmail(result.email);
        setMfaCode('');
        setSuccessMsg('Enter the 6-digit code from your authenticator app or a recovery code.');
        switchMode('mfa', { preserveSuccess: true });
        return;
      }
      onAuthenticated(result);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to authenticate via Super Admin gateway.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleMfaSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    const cleanCode = mfaCode.trim();
    if (!mfaChallengeToken) {
      setError('Your two-step verification session expired. Please sign in again.');
      switchMode('login');
      return;
    }
    if (cleanCode.length < 6) {
      setError('Enter your 6-digit authenticator code or single-use recovery code.');
      return;
    }
    setIsSubmitting(true);
    try {
      const completed = await completeMfaLogin({
        mfaChallengeToken,
        code: cleanCode,
      });
      setMfaChallengeToken(null);
      setMfaCode('');
      let guestConversionResult: GuestConversionApiResult | undefined;
      const resolvedGuestConv = resolveGuestConversionPayload(false);
      if (resolvedGuestConv && resolvedGuestConv !== 'BLOCKED') {
        try {
          guestConversionResult = await convertGuestSessionApi(resolvedGuestConv);
        } catch {
          // Non-fatal fallback
        }
      }
      onAuthenticated(completed.user, guestConversionResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid verification code.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRegisterSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    const trimmedName = fullName.trim();
    const trimmedEmail = email.trim();
    if (trimmedName.length < 2) {
      setError('Please enter your full name (at least 2 characters).');
      return;
    }
    if (!trimmedEmail) {
      setError('Please enter a valid email address.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match. Please re-enter to confirm.');
      return;
    }
    if (!privacyConsent) {
      setError('Please accept the Privacy & Data Governance Notice to create your account.');
      return;
    }
    const resolvedGuestConv = resolveGuestConversionPayload(true);
    if (resolvedGuestConv === 'BLOCKED') {
      return;
    }

    setIsSubmitting(true);
    try {
      const idempotencyKey = getOrCreateSignupIdempotencyKey(trimmedEmail.toLowerCase());
      const result = await signupPublicUser({
        fullName: trimmedName,
        email: trimmedEmail,
        password,
        privacyConsent: true,
        idempotencyKey,
      });
      if (!result.persistenceVerified) {
        throw new Error(
          'Your account could not be verified in persistent storage. Please retry registration.'
        );
      }
      signupAttemptKeyRef.current = null;
      setPendingEmail(result.user.email);
      setOtpCode('');
      setDeliveryMode(result.deliveryMode);
      setDeliveryMessage(result.deliveryMessage);
      setPreviewCode(result.previewVerificationCode ?? null);
      setPassword('');
      setConfirmPassword('');
      setSuccessMsg(
        result.idempotentReplay
          ? `Account already persisted (${result.user.id}). Enter your active 6-digit verification code or request a new one.`
          : result.deliveryMode === 'email'
            ? `Verification code sent to ${result.user.email}.`
            : `Account saved & verified (${result.user.id}). Enter the 6-digit code below to verify your email.`
      );
      switchMode('verify', { preserveSuccess: true });
    } catch (err) {
      if (
        err instanceof LoginFailureError &&
        (err.code === 'SUPER_ADMIN_EMAIL_RESERVED' || err.code === 'SUPER_ADMIN_LOGIN_REQUIRED')
      ) {
        setSuperAdminRedirectEmail(trimmedEmail);
      }
      setError(err instanceof Error ? err.message : 'Could not complete registration.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVerifySubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    const targetEmail = (pendingEmail || email).trim();
    const cleanCode = otpCode.replace(/\s+/g, '').trim();
    if (!targetEmail || cleanCode.length !== 6) {
      setError('Please enter the 6-digit verification code.');
      return;
    }
    const resolvedGuestConv = resolveGuestConversionPayload(true);
    if (resolvedGuestConv === 'BLOCKED') {
      return;
    }
    setIsSubmitting(true);
    try {
      const verified = await verifyEmailCode({
        email: targetEmail,
        code: cleanCode,
        ...(resolvedGuestConv ? { guestConversion: resolvedGuestConv } : {}),
      });
      setOtpCode('');
      setPreviewCode(null);
      onAuthenticated(verified.user, verified.guestConversion);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid or expired verification code.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResendVerification = async (overrideEmail?: string) => {
    const targetEmail = (overrideEmail || pendingEmail || email).trim();
    if (!targetEmail) {
      setError('Please enter your registered email address first.');
      return;
    }
    setError('');
    setSuccessMsg('');
    setIsSubmitting(true);
    try {
      const res = await resendEmailVerification(targetEmail);
      setPendingEmail(targetEmail);
      setDeliveryMode(res.deliveryMode);
      setDeliveryMessage(res.deliveryMessage);
      setPreviewCode(res.previewVerificationCode ?? null);
      setOtpCode('');
      setSuccessMsg(
        res.deliveryMode === 'email'
          ? `A new verification code was sent to ${targetEmail}.`
          : `A new 6-digit verification code has been generated for ${targetEmail}.`
      );
      if (mode !== 'verify') {
        switchMode('verify', { preserveSuccess: true });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not resend verification code.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleForgotSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    const targetEmail = email.trim();
    if (!targetEmail) {
      setError('Please enter the email address associated with your account.');
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await requestPasswordRecovery(targetEmail);
      setPendingEmail(targetEmail);
      setDeliveryMode(res.deliveryMode);
      setDeliveryMessage(res.message);
      setPreviewCode(res.previewResetCode ?? null);
      setOtpCode('');
      setPassword('');
      setConfirmPassword('');
      setSuccessMsg(res.message);
      switchMode('reset', { preserveSuccess: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start password recovery.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResetSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    const targetEmail = (pendingEmail || email).trim();
    const cleanCode = otpCode.replace(/\s+/g, '').trim();
    if (!targetEmail || cleanCode.length !== 6) {
      setError('Please enter the 6-digit recovery code.');
      return;
    }
    if (password.length < 8) {
      setError('New password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await confirmPasswordReset({
        email: targetEmail,
        code: cleanCode,
        newPassword: password,
      });
      setEmail(targetEmail);
      setPassword('');
      setConfirmPassword('');
      setOtpCode('');
      setPreviewCode(null);
      setSuccessMsg(res.message);
      switchMode('login', { preserveSuccess: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reset password.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAdminSetupSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    const trimmedEmail = adminEmail.trim();
    if (!trimmedEmail) {
      setError('Administrator email address is required.');
      return;
    }
    if (password.length < 8) {
      setError('Administrator password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (!adminConsent) {
      setError('Please confirm the Privacy & Data Governance Notice.');
      return;
    }
    setIsSubmitting(true);
    try {
      const user = await setupInitialOperator({
        email: trimmedEmail,
        displayName: adminName.trim() || OFFICIAL_BRANDING.developerName,
        password,
        privacyConsent: true,
      });
      setPassword('');
      setConfirmPassword('');
      onAuthenticated(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not initialize administrator account.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-[#eef5ff] text-slate-900 dark:bg-[#020612] dark:text-slate-100">
      {/* Single persistent cinematic backdrop shared seamlessly across launch & auth views */}
      <CinematicNeuralCanvas
        intensity={stage === 'launch' ? 'hero' : 'ambient'}
        theme={resolvedTheme}
      />

      {stage === 'launch' ? (
        <CinematicLaunchScreen
          instantReveal={instantLaunchReveal}
          theme={resolvedTheme}
          isGuestStarting={isGuestStarting}
          guestError={guestError}
          onSelectRegister={() => openAuthStage('register', true)}
          onSelectLogin={() => openAuthStage('login', true)}
          onSelectGuest={() => void handleContinueAsGuest()}
          onSelectWhatsNew={() => openAuthStage('register', false)}
          onOpenAbout={onOpenAbout}
        />
      ) : (
        <div
          data-testid="auth-gateway-screen"
          className="safe-app-shell omni-anim-gate relative z-10 flex h-full w-full flex-col overflow-y-auto text-slate-900 dark:text-slate-100"
        >
          {/* Compact glass top navigation bar */}
          <header className="w-full shrink-0 border-b border-slate-200/75 bg-white/75 backdrop-blur-xl saturate-150 dark:border-sky-400/14 dark:bg-[#03091a]/75">
            <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
              <button
                type="button"
                onClick={guestConversionContext ? guestConversionContext.onCancelToGuest : returnToLaunch}
                aria-label="OMNI 2.0 home"
                title={OFFICIAL_BRANDING.productName}
                className="omni-logo-badge omni-logo-sheen group inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl p-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:focus-visible:outline-sky-400"
              >
                <OmniAgentLogo className="h-full w-full drop-shadow-[0_2px_8px_rgba(37,99,235,0.4)] transition-transform duration-150 group-hover:scale-105" />
              </button>

              <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
                {guestConversionContext ? (
                  <button
                    type="button"
                    data-testid="return-to-guest-preview-btn"
                    onClick={guestConversionContext.onCancelToGuest}
                    className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 whitespace-nowrap shrink-0 transition-colors hover:text-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:text-slate-300 dark:hover:text-sky-200 dark:focus-visible:outline-sky-400"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Return to Guest Preview</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={returnToLaunch}
                    className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 whitespace-nowrap shrink-0 transition-colors hover:text-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:text-slate-300 dark:hover:text-sky-200 dark:focus-visible:outline-sky-400"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">Launch Screen</span>
                    <span className="sm:hidden">Back</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => switchMode('login', { scrollToForm: true })}
                  className={`hidden rounded-lg px-3.5 py-1.5 text-xs font-bold tracking-wider whitespace-nowrap shrink-0 transition-colors sm:inline-flex ${
                    mode === 'login'
                      ? 'border border-blue-400 bg-blue-50 text-blue-900 dark:border-sky-300/60 dark:bg-[#0d2248] dark:text-white'
                      : 'border border-slate-300 bg-white/80 text-slate-700 hover:border-blue-400 hover:text-blue-900 dark:border-sky-300/25 dark:bg-[#06132b]/70 dark:text-slate-200 dark:hover:border-sky-300/50 dark:hover:text-white'
                  }`}
                >
                  LOGIN
                </button>
                <button
                  type="button"
                  onClick={() => switchMode('register', { scrollToForm: true })}
                  className={`hidden rounded-lg px-3.5 py-1.5 text-xs font-bold tracking-wider whitespace-nowrap shrink-0 transition-all sm:inline-flex ${
                    mode === 'register'
                      ? 'omni-cta-primary text-white'
                      : 'omni-btn-primary text-white'
                  }`}
                >
                  REGISTER
                </button>
              </div>
            </div>
          </header>

          {/* Main two-column welcome + authentication stage */}
          <main className="mx-auto flex w-full max-w-6xl flex-1 items-start px-4 py-6 sm:px-6 sm:py-8 lg:items-center lg:px-8 lg:py-10">
            <div className="grid w-full grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start lg:gap-10">
              {/* LEFT: Official OMNI 2.0 Announcement & Developer Identity */}
              <section
                aria-label="Official OMNI 2.0 Announcement"
                className="flex flex-col space-y-6 lg:col-span-7"
              >
                {/* Official Release Headline */}
                <div className="space-y-2.5">
                  <p className="font-cinema text-xs font-semibold uppercase tracking-[0.2em] text-blue-700 dark:text-sky-300">
                    {OFFICIAL_ANNOUNCEMENT.lead}
                  </p>
                  <h1 className="font-cinema text-balance text-2xl font-bold leading-tight tracking-tight text-slate-950 sm:text-3xl lg:text-[2.15rem] dark:text-white">
                    {OFFICIAL_ANNOUNCEMENT.headline}
                  </h1>
                  <p className="font-cinema text-base font-medium text-blue-900 sm:text-lg dark:text-sky-100/90">
                    {OFFICIAL_ANNOUNCEMENT.subheadline}
                  </p>
                  <p className="max-w-2xl text-sm leading-relaxed text-slate-700 sm:text-[15px] dark:text-slate-300">
                    {OFFICIAL_ANNOUNCEMENT.intro}
                  </p>
                </div>

                {/* WHAT'S NEW? */}
                <div className="border-t border-blue-200/80 pt-5 dark:border-sky-400/15">
                  <h2 className="font-cinema text-xs font-bold uppercase tracking-[0.16em] text-blue-900 dark:text-sky-200">
                    {OFFICIAL_ANNOUNCEMENT.whatsNewHeading}
                  </h2>
                  <ul className="mt-3.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {OFFICIAL_ANNOUNCEMENT.whatsNewItems.map((item) => (
                      <li
                        key={item}
                        className="flex items-start gap-2.5 text-sm font-medium text-slate-800 dark:text-slate-200"
                      >
                        <span className="mt-0.5 flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded border border-blue-300 bg-blue-100/90 text-blue-700 dark:border-sky-400/35 dark:bg-sky-500/15 dark:text-sky-300">
                          <Check className="h-3 w-3 stroke-[2.5]" aria-hidden="true" />
                        </span>
                        <span className="leading-snug">{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* ACCESS THE COMPLETE AI EXPERIENCE */}
                <div className="omni-glass-card rounded-2xl px-5 py-4 sm:px-6 sm:py-5">
                  <h2 className="font-cinema text-xs font-bold uppercase tracking-[0.14em] text-slate-900 dark:text-white">
                    {OFFICIAL_ANNOUNCEMENT.accessHeading}
                  </h2>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-700 dark:text-slate-200">
                    {OFFICIAL_ANNOUNCEMENT.accessBody}{' '}
                    <strong className="font-cinema font-bold text-blue-700 dark:text-sky-300">
                      {OFFICIAL_ANNOUNCEMENT.freeNotice}
                    </strong>
                  </p>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600 sm:text-sm dark:text-slate-300">
                    {OFFICIAL_ANNOUNCEMENT.communityNote}
                  </p>
                  <div className="mt-3.5 flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => switchMode('register', { scrollToForm: true })}
                      className="omni-cta-primary rounded-lg px-4 py-2 text-xs font-bold tracking-wider text-white whitespace-nowrap transition-colors"
                    >
                      REGISTER FREE
                    </button>
                    <button
                      type="button"
                      onClick={() => switchMode('login', { scrollToForm: true })}
                      className="rounded-lg border border-blue-300 bg-white px-4 py-2 text-xs font-bold tracking-wider text-slate-900 whitespace-nowrap transition-colors hover:border-blue-500 hover:bg-blue-50 dark:border-sky-300/30 dark:bg-[#040d20]/80 dark:text-slate-100 dark:hover:border-sky-300/60 dark:hover:bg-[#091834] dark:hover:text-white"
                    >
                      LOGIN
                    </button>
                    <span className="font-cinema ml-auto hidden text-[11px] font-semibold uppercase tracking-[0.12em] text-blue-800/80 sm:inline dark:text-sky-200/80">
                      {OFFICIAL_ANNOUNCEMENT.closingLine}
                    </span>
                  </div>
                  <p className="font-cinema mt-2.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-blue-800/80 sm:hidden dark:text-sky-200/80">
                    {OFFICIAL_ANNOUNCEMENT.closingLine}
                  </p>
                </div>

                {/* Official Developer Identity (Branding A) */}
                <div className="border-t border-blue-200/80 pt-4 dark:border-sky-400/15">
                  <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between">
                    <div>
                      <span className="font-cinema text-sm font-bold tracking-[0.08em] text-slate-900 dark:text-white">
                        {OFFICIAL_BRANDING.productName}
                      </span>
                      <span className="mx-2 text-blue-400/60 dark:text-sky-400/35" aria-hidden="true">
                        |
                      </span>
                      <span className="text-xs font-medium text-blue-700 dark:text-sky-300">
                        {OFFICIAL_BRANDING.primaryTagline}
                      </span>
                    </div>
                    <span className="text-[11px] font-medium tracking-[0.08em] text-slate-600 dark:text-slate-300/85">
                      {OFFICIAL_BRANDING.ownershipStatement}
                    </span>
                  </div>
                  <p className="mt-1 text-xs font-medium text-slate-700 dark:text-slate-200">
                    {OFFICIAL_BRANDING.developerAttribution}
                  </p>
                </div>
              </section>

              {/* RIGHT: Elevated Authentication Card */}
              <section
                id="omni-auth-card"
                aria-label="Account Authentication"
                className={`w-full scroll-mt-4 lg:col-span-5 ${
                  mobileAuthFirst ? 'order-first lg:order-none' : ''
                }`}
              >
                <div className="omni-modal-panel overflow-hidden rounded-2xl text-slate-900 dark:text-slate-100">
                  {/* Primary mode switcher */}
                  {(mode === 'login' || mode === 'register' || mode === 'setup') && (
                    <div className="grid grid-cols-2 border-b border-slate-200/75 bg-slate-50/80 dark:border-sky-400/14 dark:bg-[#091834]/85">
                      <button
                        type="button"
                        onClick={() => switchMode('login')}
                        aria-pressed={mode === 'login'}
                        className={`py-3 text-xs font-bold tracking-wider uppercase transition-colors ${
                          mode === 'login'
                            ? 'border-b-2 border-[#2563eb] bg-white text-[#1d4ed8] dark:border-sky-400 dark:bg-[#071329] dark:text-sky-300'
                            : 'text-slate-600 hover:bg-white/60 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-[#0c1e3e] dark:hover:text-white'
                        }`}
                      >
                        LOGIN
                      </button>
                      <button
                        type="button"
                        onClick={() => switchMode('register')}
                        aria-pressed={mode === 'register'}
                        className={`py-3 text-xs font-bold tracking-wider uppercase transition-colors ${
                          mode === 'register'
                            ? 'border-b-2 border-[#2563eb] bg-white text-[#1d4ed8] dark:border-sky-400 dark:bg-[#071329] dark:text-sky-300'
                            : 'text-slate-600 hover:bg-white/60 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-[#0c1e3e] dark:hover:text-white'
                        }`}
                      >
                        REGISTER
                      </button>
                    </div>
                  )}

              <div className="space-y-4 p-5 sm:p-6">
                {/* Optional first-run admin setup prompt */}
                {!authStatus.initialized && mode !== 'setup' && (
                  <div className="flex items-start justify-between gap-3 rounded-xl border border-[#bfdbfe] bg-[#d8eafd]/45 px-3.5 py-2.5 text-xs dark:border-[#234580] dark:bg-[#0d2147]">
                    <div className="text-slate-800 dark:text-slate-200">
                      <span className="font-semibold text-slate-900 dark:text-white">First-run setup:</span>{' '}
                      No primary administrator has been initialized yet.
                    </div>
                    <button
                      type="button"
                      onClick={() => switchMode('setup')}
                      className="shrink-0 font-semibold text-[#1d4ed8] underline-offset-2 hover:underline dark:text-sky-300"
                    >
                      Admin Setup
                    </button>
                  </div>
                )}

                {guestConversionContext && (
                  <div
                    role="status"
                    data-testid="guest-conversion-auth-banner"
                    className="omni-notice-enter flex items-start gap-2.5 rounded-xl border border-blue-200 bg-blue-50/90 px-3.5 py-2.5 text-xs font-medium text-blue-950 dark:border-sky-400/35 dark:bg-[#0b1f42] dark:text-sky-100"
                  >
                    <span
                      className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-blue-600/10 text-blue-700 dark:bg-sky-400/15 dark:text-sky-300"
                      aria-hidden="true"
                    >
                      <Sparkles className="h-3 w-3" />
                    </span>
                    <span className="leading-relaxed">
                      {GUEST_CONVERSION_PROMPTS[guestConversionContext.reason]?.message ??
                        GUEST_CONVERSION_PROMPTS.general.message}
                    </span>
                  </div>
                )}

                {sessionNotice && !successMsg && !error && (
                  <div
                    role="status"
                    className={`omni-notice-enter flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${STATUS_TONE_STYLES.warning.card}`}
                  >
                    <span
                      className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md ${STATUS_TONE_STYLES.warning.iconTile}`}
                      aria-hidden="true"
                    >
                      <Info className="h-3 w-3" />
                    </span>
                    <span className={`leading-relaxed ${STATUS_TONE_STYLES.warning.body}`}>
                      {sessionNotice}
                    </span>
                  </div>
                )}

                {successMsg && (
                  <div
                    role="status"
                    className={`omni-notice-enter flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${STATUS_TONE_STYLES.success.card}`}
                  >
                    <span
                      className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md ${STATUS_TONE_STYLES.success.iconTile}`}
                      aria-hidden="true"
                    >
                      <CheckCircle2 className="h-3 w-3" />
                    </span>
                    <span className={`leading-relaxed ${STATUS_TONE_STYLES.success.body}`}>
                      {successMsg}
                    </span>
                  </div>
                )}

                {error && (
                  <div
                    role="alert"
                    className={`omni-notice-enter flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-xs font-medium ${STATUS_TONE_STYLES.error.card}`}
                  >
                    <span
                      className={`mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${STATUS_TONE_STYLES.error.iconTile}`}
                      aria-hidden="true"
                    >
                      <AlertCircle className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0 flex-1 space-y-2">
                      <p className={`leading-relaxed ${STATUS_TONE_STYLES.error.heading}`}>{error}</p>
                      {unverifiedLoginEmail && (
                        <button
                          type="button"
                          disabled={isSubmitting}
                          onClick={() => void handleResendVerification(unverifiedLoginEmail)}
                          className="inline-flex items-center gap-1.5 font-semibold text-[#1d4ed8] underline-offset-2 hover:underline disabled:opacity-50 dark:text-sky-300"
                        >
                          <MailCheck className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Send a new verification code &amp; verify email</span>
                        </button>
                      )}
                      {superAdminRedirectEmail && (
                        <button
                          type="button"
                          data-testid="redirect-super-admin-login-btn"
                          onClick={() => {
                            setEmail(superAdminRedirectEmail);
                            setPassword('');
                            switchMode('super_admin');
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#fcd34d]/80 bg-[#fef3c7] px-2.5 py-1 text-xs font-bold text-[#78350f] transition-colors hover:bg-[#fde68a] dark:border-amber-400/40 dark:bg-amber-500/20 dark:text-amber-200 dark:hover:bg-amber-500/30"
                        >
                          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Go to Super Admin Login</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* LOGIN FORM */}
                {mode === 'login' && (
                  <form onSubmit={(e) => void handleLoginSubmit(e)} className="space-y-3.5" noValidate>
                    <div>
                      <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                        Sign in to {OFFICIAL_BRANDING.productName}
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-300">
                        Access your private AI chats, multi-agent workspace, and automations.
                      </p>
                    </div>

                    <div>
                      <label
                        htmlFor="gate-login-email"
                        className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200"
                      >
                        Email Address
                      </label>
                      <input
                        id="gate-login-email"
                        type="email"
                        autoComplete="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@example.com"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#2563eb] focus:ring-2 focus:ring-[#2563eb]/15 focus:outline-none dark:border-[#24437a] dark:bg-[#0b1b38] dark:text-slate-100 dark:placeholder:text-slate-400 dark:focus:border-sky-400 dark:focus:ring-sky-400/20"
                      />
                    </div>

                    <div>
                      <div className="mb-1 flex items-center justify-between">
                        <label
                          htmlFor="gate-login-password"
                          className="text-xs font-semibold text-slate-700 dark:text-slate-200"
                        >
                          Password
                        </label>
                        <button
                          type="button"
                          onClick={() => switchMode('forgot')}
                          className="text-xs font-medium text-[#1d4ed8] hover:underline dark:text-sky-300"
                        >
                          Forgot password?
                        </button>
                      </div>
                      <div className="relative">
                        <input
                          id="gate-login-password"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="current-password"
                          required
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Enter your password"
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#2563eb] focus:ring-2 focus:ring-[#2563eb]/15 focus:outline-none dark:border-[#24437a] dark:bg-[#0b1b38] dark:text-slate-100 dark:placeholder:text-slate-400 dark:focus:border-sky-400 dark:focus:ring-sky-400/20"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                        >
                          {showPassword ? (
                            <EyeOff className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <Eye className="h-4 w-4" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                    </div>

                    <div>
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <label
                          htmlFor="gate-login-session-preset"
                          className="text-xs font-semibold text-slate-700 dark:text-slate-200"
                        >
                          Keep me signed in
                        </label>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          Auto-renews securely
                        </span>
                      </div>
                      <select
                        id="gate-login-session-preset"
                        data-testid="login-session-preset"
                        value={sessionPreset}
                        onChange={(e) =>
                          setSessionPreset(e.target.value as 'saved' | SessionDurationPreset)
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-[#2563eb] focus:ring-2 focus:ring-[#2563eb]/15 focus:outline-none dark:border-[#24437a] dark:bg-[#0b1b38] dark:text-slate-100 dark:focus:border-sky-400 dark:focus:ring-sky-400/20"
                      >
                        <option value="saved">Use saved account preference</option>
                        {SESSION_DURATION_OPTIONS.map((opt) => {
                          const policy = authStatus.sessionPolicy;
                          const disallowedByRememberMe =
                            opt.requiresRememberMe && policy?.allowRememberMe === false;
                          const disallowedByManual =
                            opt.requiresManualLogoutAllowed &&
                            policy?.allowManualLogoutSession === false;
                          const disabled = Boolean(disallowedByRememberMe || disallowedByManual);
                          return (
                            <option key={opt.id} value={opt.id} disabled={disabled}>
                              {opt.label}
                              {disabled ? ' (disabled by policy)' : ''}
                            </option>
                          );
                        })}
                      </select>
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmitting || isGoogleSubmitting}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#2563eb] px-4 py-2.5 text-xs font-bold tracking-wider text-white uppercase transition-colors hover:bg-[#1d4ed8] disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{isSubmitting ? 'Signing In...' : 'LOGIN'}</span>
                    </button>

                    {googleAuthEnabled && (
                      <div className="space-y-2 pt-1">
                        <div className="relative flex items-center justify-center">
                          <span className="w-full border-t border-slate-200 dark:border-[#1e3a6d]" />
                          <span className="bg-white px-2 text-[10px] font-semibold tracking-wider text-slate-400 uppercase dark:bg-[#071329] dark:text-slate-400">
                            or
                          </span>
                          <span className="w-full border-t border-slate-200 dark:border-[#1e3a6d]" />
                        </div>
                        <button
                          type="button"
                          data-testid="google-signin-button"
                          disabled={isSubmitting || isGoogleSubmitting}
                          onClick={() => void handleGoogleSignIn()}
                          className="inline-flex w-full items-center justify-center gap-2.5 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-[#24437a] dark:bg-[#0b1b38] dark:text-slate-100 dark:hover:bg-[#10254a]"
                        >
                          <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                            <path
                              fill="#4285F4"
                              d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                            />
                            <path
                              fill="#34A853"
                              d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
                            />
                            <path
                              fill="#FBBC05"
                              d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
                            />
                            <path
                              fill="#EA4335"
                              d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                            />
                          </svg>
                          <span>
                            {isGoogleSubmitting
                              ? 'Verifying Cloud Account...'
                              : 'Continue with Google'}
                          </span>
                        </button>
                        <p className="text-center text-[10.5px] leading-snug text-slate-500 dark:text-slate-400">
                          Recommended — persists your profile and chats permanently in Cloud Firestore across redeployments.
                        </p>
                      </div>
                    )}

                    {renderGuestTransferSection()}

                    {!guestConversionContext && (
                      <div className="space-y-1.5 border-t border-slate-100 pt-3 dark:border-[#1e3a6d]">
                        <button
                          type="button"
                          data-testid="login-continue-as-guest-btn"
                          disabled={isSubmitting || isGoogleSubmitting || isGuestStarting}
                          onClick={() => void handleContinueAsGuest()}
                          className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-blue-200 bg-blue-50/80 px-4 py-2 text-xs font-semibold text-[#1d4ed8] whitespace-nowrap transition-colors hover:border-blue-400 hover:bg-blue-100/80 disabled:cursor-not-allowed disabled:opacity-60 dark:border-sky-400/35 dark:bg-[#091d40] dark:text-sky-200 dark:hover:border-sky-300/70 dark:hover:bg-[#0f2957]"
                        >
                          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>
                            {isGuestStarting ? 'Starting Guest Preview...' : 'Continue as Guest'}
                          </span>
                        </button>
                        <p className="text-center text-[10.5px] text-slate-500 dark:text-slate-400">
                          Explore OMNI&apos;s public welcome overview with zero personal information.
                        </p>
                      </div>
                    )}

                    <div className="space-y-2 border-t border-slate-100 pt-3 text-center text-xs text-slate-600 dark:border-[#1e3a6d] dark:text-slate-300">
                      <div>
                        New to {OFFICIAL_BRANDING.shortName}?{' '}
                        <button
                          type="button"
                          onClick={() => switchMode('register')}
                          className="font-semibold text-[#1d4ed8] hover:underline dark:text-sky-300"
                        >
                          Create a free account
                        </button>
                      </div>
                      <div>
                        <button
                          type="button"
                          data-testid="open-super-admin-gateway-btn"
                          onClick={() => {
                            setPassword('');
                            switchMode('super_admin');
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 transition-colors hover:text-slate-900 dark:text-slate-400 dark:hover:text-sky-200"
                        >
                          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Super Admin Login</span>
                        </button>
                      </div>
                    </div>
                  </form>
                )}

                {/* DEDICATED SUPER ADMIN AUTHENTICATION GATEWAY */}
                {mode === 'super_admin' && (
                  <form
                    onSubmit={(e) => void handleSuperAdminLoginSubmit(e)}
                    data-testid="super-admin-login-form"
                    className="space-y-3.5"
                    noValidate
                  >
                    <div className="flex items-start justify-between gap-2 border-b border-amber-200/80 pb-3 dark:border-amber-500/25">
                      <div>
                        <div className="flex items-center gap-1.5 text-amber-700 dark:text-amber-300">
                          <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                          <span className="text-[10.5px] font-bold tracking-widest uppercase">
                            Administrative Gateway
                          </span>
                        </div>
                        <h2 className="font-display mt-1 text-lg font-bold text-slate-900 dark:text-white">
                          Super Admin Login
                        </h2>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-300">
                          Isolated authentication exclusively for reserved administrative ownership. Standard user registration never creates an admin identity.
                        </p>
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="gate-super-admin-email"
                        className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200"
                      >
                        Reserved Super Admin Email
                      </label>
                      <input
                        id="gate-super-admin-email"
                        data-testid="super-admin-email-input"
                        type="email"
                        autoComplete="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder={OFFICIAL_BRANDING.defaultAdminEmail}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/15 focus:outline-none dark:border-[#24437a] dark:bg-[#0b1b38] dark:text-slate-100 dark:placeholder:text-slate-400 dark:focus:border-amber-400 dark:focus:ring-amber-400/20"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="gate-super-admin-password"
                        className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200"
                      >
                        Super Admin Passcode / Password
                      </label>
                      <div className="relative">
                        <input
                          id="gate-super-admin-password"
                          data-testid="super-admin-password-input"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="current-password"
                          required
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Enter administrative credentials"
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/15 focus:outline-none dark:border-[#24437a] dark:bg-[#0b1b38] dark:text-slate-100 dark:placeholder:text-slate-400 dark:focus:border-amber-400 dark:focus:ring-amber-400/20"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                        >
                          {showPassword ? (
                            <EyeOff className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <Eye className="h-4 w-4" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                    </div>

                    <div>
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <label
                          htmlFor="gate-super-admin-session-preset"
                          className="text-xs font-semibold text-slate-700 dark:text-slate-200"
                        >
                          Session duration
                        </label>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          Policy-governed
                        </span>
                      </div>
                      <select
                        id="gate-super-admin-session-preset"
                        value={sessionPreset}
                        onChange={(e) =>
                          setSessionPreset(e.target.value as 'saved' | SessionDurationPreset)
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/15 focus:outline-none dark:border-[#24437a] dark:bg-[#0b1b38] dark:text-slate-100 dark:focus:border-amber-400"
                      >
                        <option value="saved">Use saved account preference</option>
                        {SESSION_DURATION_OPTIONS.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <button
                      type="submit"
                      data-testid="super-admin-submit-btn"
                      disabled={isSubmitting || isGoogleSubmitting}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-bold tracking-wider text-amber-300 uppercase transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-amber-400 dark:text-slate-950 dark:hover:bg-amber-300"
                    >
                      <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{isSubmitting ? 'Authenticating...' : 'Authenticate as Super Admin'}</span>
                    </button>

                    {googleAuthEnabled && (
                      <button
                        type="button"
                        data-testid="super-admin-google-btn"
                        disabled={isSubmitting || isGoogleSubmitting}
                        onClick={() => void handleGoogleSignIn('super_admin_login')}
                        className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-[#24437a] dark:bg-[#0b1b38] dark:text-slate-100 dark:hover:bg-[#10254a]"
                      >
                        <ShieldCheck className="h-3.5 w-3.5 text-amber-600 dark:text-amber-300" aria-hidden="true" />
                        <span>
                          {isGoogleSubmitting
                            ? 'Verifying Super Admin Identity...'
                            : 'Verify Super Admin via Google'}
                        </span>
                      </button>
                    )}

                    <div className="border-t border-slate-100 pt-3 text-center dark:border-[#1e3a6d]">
                      <button
                        type="button"
                        onClick={() => {
                          setPassword('');
                          switchMode('login');
                        }}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#1d4ed8] hover:underline dark:text-sky-300"
                      >
                        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Return to standard user login</span>
                      </button>
                    </div>
                  </form>
                )}

                {/* TWO-STEP VERIFICATION (2FA / TOTP MFA) */}
                {mode === 'mfa' && (
                  <form
                    onSubmit={(e) => void handleMfaSubmit(e)}
                    data-testid="mfa-challenge-form"
                    className="space-y-3.5"
                    noValidate
                  >
                    <div className="flex items-center gap-2 text-[#1d4ed8] dark:text-sky-300">
                      <ShieldCheck className="h-5 w-5" aria-hidden="true" />
                      <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                        Two-Step Verification
                      </h2>
                    </div>
                    <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      Verifying sign-in for{' '}
                      <span className="font-mono font-semibold text-slate-900 dark:text-white">
                        {pendingEmail || email}
                      </span>
                      . Enter your 6-digit TOTP authenticator code or a single-use recovery code.
                    </p>
                    <div>
                      <label
                        htmlFor="gate-mfa-code"
                        className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200"
                      >
                        Authenticator or Recovery Code
                      </label>
                      <input
                        id="gate-mfa-code"
                        type="text"
                        autoComplete="one-time-code"
                        autoFocus
                        required
                        maxLength={16}
                        value={mfaCode}
                        onChange={(e) => setMfaCode(e.target.value.replace(/[^a-zA-Z0-9-]/g, '').toUpperCase())}
                        placeholder="000000 or XXXX-XXXX"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-center font-mono text-base font-bold tracking-[0.22em] text-slate-900 tabular-nums placeholder:tracking-normal placeholder:font-normal placeholder:text-slate-400 focus:border-[#2563eb] focus:ring-2 focus:ring-[#2563eb]/15 focus:outline-none dark:border-[#24437a] dark:bg-[#0b1b38] dark:text-white dark:placeholder:text-slate-500 dark:focus:border-sky-400"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#2563eb] px-4 py-2.5 text-xs font-bold tracking-wider text-white uppercase transition-colors hover:bg-[#1d4ed8] disabled:opacity-60"
                    >
                      <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                      <span>{isSubmitting ? 'Verifying...' : 'Verify & Sign In'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMfaChallengeToken(null);
                        setMfaCode('');
                        switchMode('login');
                      }}
                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Back to Login</span>
                    </button>
                  </form>
                )}

                {/* REGISTER FORM */}
                {mode === 'register' && (
                  <form onSubmit={(e) => void handleRegisterSubmit(e)} className="space-y-3" noValidate>
                    <div>
                      <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                        Create your free account
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-300">
                        Email verification is required to activate your workspace.
                      </p>
                    </div>

                    <div>
                      <label
                        htmlFor="gate-reg-name"
                        className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200"
                      >
                        Full Name
                      </label>
                      <input
                        id="gate-reg-name"
                        type="text"
                        autoComplete="name"
                        required
                        minLength={2}
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Enter your full name"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#2563eb] focus:ring-2 focus:ring-[#2563eb]/15 focus:outline-none dark:border-[#24437a] dark:bg-[#0b1b38] dark:text-slate-100 dark:placeholder:text-slate-400 dark:focus:border-sky-400 dark:focus:ring-sky-400/20"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="gate-reg-email"
                        className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200"
                      >
                        Email Address
                      </label>
                      <input
                        id="gate-reg-email"
                        type="email"
                        autoComplete="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@example.com"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#2563eb] focus:ring-2 focus:ring-[#2563eb]/15 focus:outline-none dark:border-[#24437a] dark:bg-[#0b1b38] dark:text-slate-100 dark:placeholder:text-slate-400 dark:focus:border-sky-400 dark:focus:ring-sky-400/20"
                      />
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor="gate-reg-password"
                          className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200"
                        >
                          Password (min 8 chars)
                        </label>
                        <div className="relative">
                          <input
                            id="gate-reg-password"
                            type={showPassword ? 'text' : 'password'}
                            autoComplete="new-password"
                            required
                            minLength={8}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="At least 8 characters"
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 pr-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#2563eb] focus:ring-2 focus:ring-[#2563eb]/15 focus:outline-none dark:border-[#24437a] dark:bg-[#0b1b38] dark:text-slate-100 dark:placeholder:text-slate-400 dark:focus:border-sky-400 dark:focus:ring-sky-400/20"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((prev) => !prev)}
                            aria-label={showPassword ? 'Hide password' : 'Show password'}
                            className="absolute inset-y-0 right-0 flex items-center px-2.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                          >
                            {showPassword ? (
                              <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : (
                              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                          </button>
                        </div>
                      </div>
                      <div>
                        <label
                          htmlFor="gate-reg-confirm"
                          className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200"
                        >
                          Confirm Password
                        </label>
                        <input
                          id="gate-reg-confirm"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          required
                          minLength={8}
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="Re-enter password"
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#2563eb] focus:ring-2 focus:ring-[#2563eb]/15 focus:outline-none dark:border-[#24437a] dark:bg-[#0b1b38] dark:text-slate-100 dark:placeholder:text-slate-400 dark:focus:border-sky-400 dark:focus:ring-sky-400/20"
                        />
                      </div>
                    </div>

                    {/* Privacy consent */}
                    <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 text-xs dark:border-[#1e3a6d] dark:bg-[#091834]">
                      <label className="flex cursor-pointer items-start gap-2.5">
                        <input
                          type="checkbox"
                          checked={privacyConsent}
                          onChange={(e) => setPrivacyConsent(e.target.checked)}
                          className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-[#2563eb] focus:ring-[#2563eb] dark:border-[#2e579e] dark:bg-[#071329]"
                        />
                        <span className="leading-relaxed text-slate-700 dark:text-slate-200">
                          I consent to the collection of my name, email, and usage activity for
                          account authentication, security auditing, and platform analytics. Private
                          chats remain isolated to my account.
                        </span>
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowPrivacyDetails((prev) => !prev)}
                        className="mt-2 inline-flex items-center gap-1 font-medium text-[#1d4ed8] hover:underline dark:text-sky-300"
                      >
                        <span>Privacy &amp; Data Governance Notice</span>
                        {showPrivacyDetails ? (
                          <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </button>
                      {showPrivacyDetails && (
                        <ul className="mt-2 space-y-1.5 border-t border-slate-200 pt-2 text-[11px] leading-relaxed text-slate-600 dark:border-[#1e3a6d] dark:text-slate-300">
                          {PRIVACY_GOVERNANCE_POINTS.map((point) => (
                            <li key={point} className="flex gap-1.5">
                              <span aria-hidden="true">&mdash;</span>
                              <span>{point}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    {renderGuestTransferSection()}

                    <button
                      type="submit"
                      disabled={isSubmitting || isGoogleSubmitting}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#2563eb] px-4 py-2.5 text-xs font-bold tracking-wider text-white uppercase transition-colors hover:bg-[#1d4ed8] disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{isSubmitting ? 'Creating Account...' : 'REGISTER FOR FREE'}</span>
                    </button>

                    {googleAuthEnabled && (
                      <div className="space-y-2 pt-1">
                        <div className="relative flex items-center justify-center">
                          <span className="w-full border-t border-slate-200 dark:border-[#1e3a6d]" />
                          <span className="bg-white px-2 text-[10px] font-semibold tracking-wider text-slate-400 uppercase dark:bg-[#071329] dark:text-slate-400">
                            or
                          </span>
                          <span className="w-full border-t border-slate-200 dark:border-[#1e3a6d]" />
                        </div>
                        <button
                          type="button"
                          data-testid="google-register-button"
                          disabled={isSubmitting || isGoogleSubmitting}
                          onClick={() => void handleGoogleSignIn()}
                          className="inline-flex w-full items-center justify-center gap-2.5 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-[#24437a] dark:bg-[#0b1b38] dark:text-slate-100 dark:hover:bg-[#10254a]"
                        >
                          <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                            <path
                              fill="#4285F4"
                              d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                            />
                            <path
                              fill="#34A853"
                              d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
                            />
                            <path
                              fill="#FBBC05"
                              d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
                            />
                            <path
                              fill="#EA4335"
                              d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                            />
                          </svg>
                          <span>
                            {isGoogleSubmitting
                              ? 'Creating Verified Cloud Account...'
                              : 'Continue with Google'}
                          </span>
                        </button>
                        <p className="text-center text-[10.5px] leading-snug text-slate-500 dark:text-slate-400">
                          Instant verified registration stored permanently in Cloud Firestore across redeployments.
                        </p>
                      </div>
                    )}

                    <div className="border-t border-slate-100 pt-2.5 text-center text-xs text-slate-600 dark:border-[#1e3a6d] dark:text-slate-300">
                      Already have an account?{' '}
                      <button
                        type="button"
                        onClick={() => switchMode('login')}
                        className="font-semibold text-[#1d4ed8] hover:underline dark:text-sky-300"
                      >
                        Sign in
                      </button>
                    </div>
                  </form>
                )}

                {/* EMAIL VERIFICATION FORM */}
                {mode === 'verify' && (
                  <form onSubmit={(e) => void handleVerifySubmit(e)} className="space-y-3.5" noValidate>
                    <div className="flex items-center gap-2 text-[#1d4ed8]">
                      <MailCheck className="h-5 w-5" aria-hidden="true" />
                      <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                        Verify your email
                      </h2>
                    </div>
                    <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      Enter the 6-digit verification code for{' '}
                      <span className="font-mono font-semibold text-slate-900 dark:text-white">
                        {pendingEmail || email}
                      </span>
                      . Codes expire after 15 minutes.
                    </p>

                    {deliveryMode === 'preview' && previewCode && (
                      <div className="rounded-xl border border-[#bfdbfe] bg-[#d8eafd]/55 px-3.5 py-3 text-xs dark:border-[#234580] dark:bg-[#0c2044]">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          Local Preview Mode (no outbound email provider configured)
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                          {deliveryMessage ||
                            'Configure RESEND_API_KEY and EMAIL_FROM in environment secrets to send live emails.'}
                        </p>
                        <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-blue-200 bg-white px-3 py-1.5 dark:border-[#24437a] dark:bg-[#071329]">
                          <span className="font-mono text-base font-bold tracking-[0.28em] text-[#1d4ed8] tabular-nums dark:text-sky-300">
                            {previewCode}
                          </span>
                          <button
                            type="button"
                            onClick={() => setOtpCode(previewCode)}
                            className="text-[11px] font-semibold text-[#1d4ed8] hover:underline dark:text-sky-300"
                          >
                            Fill code
                          </button>
                        </div>
                      </div>
                    )}

                    <div>
                      <label
                        htmlFor="gate-verify-code"
                        className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200"
                      >
                        6-Digit Verification Code
                      </label>
                      <input
                        id="gate-verify-code"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        required
                        value={otpCode}
                        onChange={(e) => setOtpCode(e.target.value.replace(/[^0-9]/g, '').slice(0, 6))}
                        placeholder="000000"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-center font-mono text-lg font-bold tracking-[0.35em] text-slate-900 tabular-nums placeholder:text-slate-300 focus:border-[#2563eb] focus:ring-2 focus:ring-[#2563eb]/15 focus:outline-none dark:border-[#24437a] dark:bg-[#0b1b38] dark:text-white dark:placeholder:text-slate-500 dark:focus:border-sky-400"
                      />
                    </div>

                    {renderGuestTransferSection()}

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#2563eb] px-4 py-2.5 text-xs font-bold tracking-wider text-white uppercase transition-colors hover:bg-[#1d4ed8] disabled:opacity-60"
                    >
                      <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                      <span>{isSubmitting ? 'Verifying...' : 'Verify & Unlock Workspace'}</span>
                    </button>

                    <div className="flex items-center justify-between border-t border-slate-100 pt-3 text-xs">
                      <button
                        type="button"
                        onClick={() => switchMode('login')}
                        className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-slate-900"
                      >
                        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Back to Login</span>
                      </button>
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => void handleResendVerification()}
                        className="inline-flex items-center gap-1 font-semibold text-[#1d4ed8] hover:underline disabled:opacity-50"
                      >
                        <RefreshCw className="h-3 w-3" aria-hidden="true" />
                        <span>Resend Code</span>
                      </button>
                    </div>
                  </form>
                )}

                {/* FORGOT PASSWORD — STEP 1 */}
                {mode === 'forgot' && (
                  <form onSubmit={(e) => void handleForgotSubmit(e)} className="space-y-3.5" noValidate>
                    <div className="flex items-center gap-2 text-[#1d4ed8]">
                      <KeyRound className="h-4 w-4" aria-hidden="true" />
                      <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                        Password Recovery
                      </h2>
                    </div>
                    <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      Enter your verified email address to receive a single-use 6-digit recovery
                      code.
                    </p>
                    <div>
                      <label
                        htmlFor="gate-forgot-email"
                        className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200"
                      >
                        Email Address
                      </label>
                      <input
                        id="gate-forgot-email"
                        type="email"
                        autoComplete="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@example.com"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#2563eb] focus:ring-2 focus:ring-[#2563eb]/15 focus:outline-none dark:border-[#24437a] dark:bg-[#0b1b38] dark:text-slate-100 dark:placeholder:text-slate-400 dark:focus:border-sky-400 dark:focus:ring-sky-400/20"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#2563eb] px-4 py-2.5 text-xs font-bold tracking-wider text-white uppercase transition-colors hover:bg-[#1d4ed8] disabled:opacity-60"
                    >
                      <span>{isSubmitting ? 'Sending Code...' : 'Request Recovery Code'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => switchMode('login')}
                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Back to Login</span>
                    </button>
                  </form>
                )}

                {/* RESET PASSWORD — STEP 2 */}
                {mode === 'reset' && (
                  <form onSubmit={(e) => void handleResetSubmit(e)} className="space-y-3" noValidate>
                    <div className="flex items-center gap-2 text-[#1d4ed8]">
                      <KeyRound className="h-4 w-4" aria-hidden="true" />
                      <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                        Set a New Password
                      </h2>
                    </div>
                    <p className="text-xs text-slate-600">
                      Account:{' '}
                      <span className="font-mono font-semibold text-slate-900 dark:text-white">
                        {pendingEmail || email}
                      </span>
                      . Completing reset revokes all active sessions.
                    </p>

                    {deliveryMode === 'preview' && previewCode && (
                      <div className="rounded-xl border border-[#bfdbfe] bg-[#d8eafd]/55 px-3.5 py-2.5 text-xs dark:border-[#234580] dark:bg-[#0c2044]">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          Local Preview Mode recovery code
                        </div>
                        <div className="mt-1.5 flex items-center justify-between gap-2 rounded-lg border border-blue-200 bg-white px-3 py-1.5 dark:border-[#24437a] dark:bg-[#071329]">
                          <span className="font-mono text-base font-bold tracking-[0.28em] text-[#1d4ed8] tabular-nums dark:text-sky-300">
                            {previewCode}
                          </span>
                          <button
                            type="button"
                            onClick={() => setOtpCode(previewCode)}
                            className="text-[11px] font-semibold text-[#1d4ed8] hover:underline dark:text-sky-300"
                          >
                            Fill code
                          </button>
                        </div>
                      </div>
                    )}

                    <div>
                      <label
                        htmlFor="gate-reset-code"
                        className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200"
                      >
                        6-Digit Recovery Code
                      </label>
                      <input
                        id="gate-reset-code"
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        required
                        value={otpCode}
                        onChange={(e) => setOtpCode(e.target.value.replace(/[^0-9]/g, '').slice(0, 6))}
                        placeholder="000000"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-center font-mono text-base font-bold tracking-[0.35em] text-slate-900 tabular-nums focus:border-[#2563eb] focus:ring-2 focus:ring-[#2563eb]/15 focus:outline-none dark:border-[#24437a] dark:bg-[#0b1b38] dark:text-white dark:focus:border-sky-400"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="gate-reset-password"
                        className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200"
                      >
                        New Password (min 8 chars)
                      </label>
                      <input
                        id="gate-reset-password"
                        type="password"
                        autoComplete="new-password"
                        required
                        minLength={8}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Create a new password"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#2563eb] focus:ring-2 focus:ring-[#2563eb]/15 focus:outline-none dark:border-[#24437a] dark:bg-[#0b1b38] dark:text-slate-100 dark:placeholder:text-slate-400 dark:focus:border-sky-400 dark:focus:ring-sky-400/20"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="gate-reset-confirm"
                        className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200"
                      >
                        Confirm New Password
                      </label>
                      <input
                        id="gate-reset-confirm"
                        type="password"
                        autoComplete="new-password"
                        required
                        minLength={8}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter new password"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#2563eb] focus:ring-2 focus:ring-[#2563eb]/15 focus:outline-none dark:border-[#24437a] dark:bg-[#0b1b38] dark:text-slate-100 dark:placeholder:text-slate-400 dark:focus:border-sky-400 dark:focus:ring-sky-400/20"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#2563eb] px-4 py-2.5 text-xs font-bold tracking-wider text-white uppercase transition-colors hover:bg-[#1d4ed8] disabled:opacity-60"
                    >
                      <span>{isSubmitting ? 'Updating...' : 'Reset Password'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => switchMode('login')}
                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Back to Login</span>
                    </button>
                  </form>
                )}

                {/* FIRST-RUN PRIMARY ADMIN SETUP (only when uninitialized) */}
                {mode === 'setup' && !authStatus.initialized && (
                  <form onSubmit={(e) => void handleAdminSetupSubmit(e)} className="space-y-3" noValidate>
                    <div className="flex items-center gap-2 text-[#1d4ed8]">
                      <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                      <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                        Primary Administrator Setup
                      </h2>
                    </div>
                    <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      Claim the initial administrator account to unlock the Admin Control Centre,
                      User Analytics, System Health monitoring, and role governance.
                    </p>

                    <div>
                      <label
                        htmlFor="gate-admin-name"
                        className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200"
                      >
                        Full Name
                      </label>
                      <input
                        id="gate-admin-name"
                        type="text"
                        required
                        value={adminName}
                        onChange={(e) => setAdminName(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#2563eb] focus:ring-2 focus:ring-[#2563eb]/15 focus:outline-none dark:border-[#24437a] dark:bg-[#0b1b38] dark:text-slate-100 dark:placeholder:text-slate-400 dark:focus:border-sky-400 dark:focus:ring-sky-400/20"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="gate-admin-email"
                        className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200"
                      >
                        Administrator Email
                      </label>
                      <input
                        id="gate-admin-email"
                        type="email"
                        required
                        value={adminEmail}
                        onChange={(e) => setAdminEmail(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#2563eb] focus:ring-2 focus:ring-[#2563eb]/15 focus:outline-none dark:border-[#24437a] dark:bg-[#0b1b38] dark:text-slate-100 dark:placeholder:text-slate-400 dark:focus:border-sky-400 dark:focus:ring-sky-400/20"
                      />
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor="gate-admin-password"
                          className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200"
                        >
                          Password (min 8 chars)
                        </label>
                        <input
                          id="gate-admin-password"
                          type="password"
                          autoComplete="new-password"
                          required
                          minLength={8}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Create strong password"
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#2563eb] focus:ring-2 focus:ring-[#2563eb]/15 focus:outline-none dark:border-[#24437a] dark:bg-[#0b1b38] dark:text-slate-100 dark:placeholder:text-slate-400 dark:focus:border-sky-400 dark:focus:ring-sky-400/20"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="gate-admin-confirm"
                          className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200"
                        >
                          Confirm Password
                        </label>
                        <input
                          id="gate-admin-confirm"
                          type="password"
                          autoComplete="new-password"
                          required
                          minLength={8}
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="Re-enter password"
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#2563eb] focus:ring-2 focus:ring-[#2563eb]/15 focus:outline-none dark:border-[#24437a] dark:bg-[#0b1b38] dark:text-slate-100 dark:placeholder:text-slate-400 dark:focus:border-sky-400 dark:focus:ring-sky-400/20"
                        />
                      </div>
                    </div>

                    <label className="flex cursor-pointer items-start gap-2 text-xs text-slate-600">
                      <input
                        type="checkbox"
                        checked={adminConsent}
                        onChange={(e) => setAdminConsent(e.target.checked)}
                        className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-[#2563eb]"
                      />
                      <span>
                        I confirm secure credential storage and Privacy &amp; Data Governance terms.
                      </span>
                    </label>

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-bold tracking-wider text-white uppercase transition-colors hover:bg-slate-800 disabled:opacity-60"
                    >
                      <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {isSubmitting ? 'Initializing...' : 'Initialize Primary Admin'}
                      </span>
                    </button>
                  </form>
                )}
              </div>

              <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-2.5 text-center text-[11px] text-slate-500 dark:border-[#1e3a6d] dark:bg-[#091834] dark:text-slate-400">
                Salted scrypt · Role-based access · In-memory sessions
              </div>
            </div>
          </section>
        </div>
      </main>

          {/* Official Application Footer (Branding B) */}
          <footer className="w-full shrink-0 border-t border-blue-200/80 bg-white/80 backdrop-blur-md dark:border-sky-400/15 dark:bg-[#020817]/75">
            <div className="mx-auto flex w-full max-w-6xl flex-col items-center justify-between gap-2 px-4 py-3 text-xs text-slate-600 sm:flex-row sm:px-6 lg:px-8 dark:text-slate-300">
              <span className="font-medium text-slate-800 dark:text-slate-200">
                {OFFICIAL_BRANDING.footerAttribution}
              </span>
              <div className="flex items-center gap-4">
                <span className="hidden text-[11px] tracking-wide text-slate-500 md:inline dark:text-slate-400">
                  {OFFICIAL_BRANDING.secondaryTagline}
                </span>
                <button
                  type="button"
                  onClick={onOpenAbout}
                  className="inline-flex items-center gap-1 font-medium text-blue-700 whitespace-nowrap transition-colors hover:text-blue-900 dark:text-sky-300 dark:hover:text-sky-200"
                >
                  <Info className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>About {OFFICIAL_BRANDING.shortName}</span>
                </button>
              </div>
            </div>
          </footer>
        </div>
      )}
    </div>
  );
}
