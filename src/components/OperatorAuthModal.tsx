import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Info,
  KeyRound,
  Laptop,
  Lock,
  LogOut,
  RefreshCw,
  Settings,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  User,
  UserPlus,
  X,
} from 'lucide-react';
import type { GuestUsageSummary } from '../lib/guestAccess';
import {
  assumeTemporaryRoleApi,
  beginMfaSetup,
  changeAccountPassword,
  completeMfaLogin,
  disableMfa,
  fetchMySessions,
  fetchUserProfile,
  logoutAllDevices,
  restoreSuperAdminRoleApi,
  revokeMySession,
  saveUserSessionPreference,
  updateUserProfile,
  verifyMfaSetup,
  type AuthStatusState,
  type MfaChallengeResponse,
  type MfaSetupResponse,
  type OperatorUser,
  type UserProfileView,
} from '../lib/autonomousClient';
import { OFFICIAL_BRANDING } from '../lib/branding';
import type { ActiveSessionRecord } from '../lib/serverStore';
import {
  SESSION_DURATION_OPTIONS,
  formatActivityStateLabel,
  formatHoursLabel,
  formatSessionTimeRemaining,
  getSessionDurationOption,
  type SessionDurationPreset,
} from '../lib/sessionManager';

interface OperatorAuthModalProps {
  isOpen: boolean;
  authStatus: AuthStatusState;
  promptReason?: string;
  onClose: () => void;
  onSetupAdmin: (input: {
    email: string;
    password: string;
    displayName?: string;
  }) => Promise<void>;
  onLogin: (input: { email: string; password: string }) => Promise<MfaChallengeResponse | void>;
  onMfaComplete?: () => Promise<void>;
  onRegisterOperator: (input: {
    email: string;
    password: string;
    displayName?: string;
  }) => Promise<void>;
  onLogout: () => Promise<void>;
  onDeleteAccount?: (password: string) => Promise<void>;
  onProfileUpdated?: () => Promise<void>;
  onRoleContextChanged?: (user: OperatorUser) => Promise<void> | void;
  onOpenAbout?: () => void;
  onOpenSettings?: () => void;
  guestUsage?: GuestUsageSummary | null;
  onRequestUpgrade?: (mode: 'register' | 'login') => void;
}

function formatRegistrationDate(iso?: string): string {
  if (!iso) return '—';
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return '—';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(parsed));
}

export function OperatorAuthModal({
  isOpen,
  authStatus,
  promptReason,
  onClose,
  onSetupAdmin,
  onLogin,
  onMfaComplete,
  onRegisterOperator,
  onLogout,
  onDeleteAccount,
  onProfileUpdated,
  onRoleContextChanged,
  onOpenAbout,
  onOpenSettings,
  guestUsage = null,
  onRequestUpgrade,
}: OperatorAuthModalProps) {
  const [email, setEmail] = useState<string>(OFFICIAL_BRANDING.defaultAdminEmail);
  const [displayName, setDisplayName] = useState<string>(OFFICIAL_BRANDING.developerName);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Modal login MFA challenge
  const [mfaChallenge, setMfaChallenge] = useState<MfaChallengeResponse | null>(null);
  const [loginMfaCode, setLoginMfaCode] = useState('');

  // Structured profile management
  const [profile, setProfile] = useState<UserProfileView | null>(null);
  const [showProfileEditor, setShowProfileEditor] = useState(false);
  const [profFullName, setProfFullName] = useState('');
  const [profPhone, setProfPhone] = useState('');
  const [profJobTitle, setProfJobTitle] = useState('');
  const [profDepartment, setProfDepartment] = useState('');
  const [profOrganization, setProfOrganization] = useState('');
  const [profAddress, setProfAddress] = useState('');
  const [profBio, setProfBio] = useState('');

  // Two-step verification (2FA / TOTP MFA) management
  const [showMfaPanel, setShowMfaPanel] = useState(false);
  const [mfaSetup, setMfaSetup] = useState<MfaSetupResponse | null>(null);
  const [mfaVerifyCode, setMfaVerifyCode] = useState('');
  const [newRecoveryCodes, setNewRecoveryCodes] = useState<string[] | null>(null);
  const [disableMfaPassword, setDisableMfaPassword] = useState('');
  const [disableMfaCode, setDisableMfaCode] = useState('');
  const [copiedField, setCopiedField] = useState<string | null>(null);

  // Admin add-operator form
  const [newOpEmail, setNewOpEmail] = useState('');
  const [newOpName, setNewOpName] = useState('');
  const [newOpPassword, setNewOpPassword] = useState('');

  // Self-service account deletion form
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');

  // Adaptive session duration & multi-device sessions
  const [showSessionsPanel, setShowSessionsPanel] = useState(false);
  const [mySessions, setMySessions] = useState<ActiveSessionRecord[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [savingSessionPref, setSavingSessionPref] = useState(false);
  const [selectedPreset, setSelectedPreset] = useState<SessionDurationPreset>(
    authStatus.sessionPreference?.durationPreset ??
      authStatus.session?.durationPreset ??
      '24h'
  );
  const [sessionClampNote, setSessionClampNote] = useState<string | null>(null);

  // Change password panel
  const [showPasswordPanel, setShowPasswordPanel] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [keepCurrentDevice, setKeepCurrentDevice] = useState(true);

  const isAuthenticated = Boolean(authStatus.authenticated && authStatus.user);
  const isGuestSession = Boolean(
    isAuthenticated &&
      (authStatus.user?.role === 'guest' || authStatus.user?.identityClass === 'guest')
  );

  const loadMySessions = useCallback(async () => {
    if (isGuestSession) return;
    setLoadingSessions(true);
    try {
      const res = await fetchMySessions();
      setMySessions(res.sessions);
      if (res.sessionPreference?.durationPreset) {
        setSelectedPreset(res.sessionPreference.durationPreset);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load active device sessions.');
    } finally {
      setLoadingSessions(false);
    }
  }, [isGuestSession]);

  useEffect(() => {
    if (authStatus.sessionPreference?.durationPreset) {
      setSelectedPreset(authStatus.sessionPreference.durationPreset);
    } else if (authStatus.session?.durationPreset) {
      setSelectedPreset(authStatus.session.durationPreset);
    }
  }, [authStatus.sessionPreference?.durationPreset, authStatus.session?.durationPreset]);

  useEffect(() => {
    if (isOpen && isAuthenticated && !isGuestSession && showSessionsPanel) {
      void loadMySessions();
    }
  }, [isOpen, isAuthenticated, isGuestSession, showSessionsPanel, loadMySessions]);

  useEffect(() => {
    if (!isOpen || !isAuthenticated || isGuestSession) {
      setMfaSetup(null);
      setMfaVerifyCode('');
      setNewRecoveryCodes(null);
      setDisableMfaPassword('');
      setDisableMfaCode('');
      return;
    }
    let cancelled = false;
    void fetchUserProfile()
      .then((loaded) => {
        if (cancelled) return;
        setProfile(loaded);
        setProfFullName(loaded.fullName || '');
        setProfPhone(loaded.phone || '');
        setProfJobTitle(loaded.jobTitle || '');
        setProfDepartment(loaded.department || '');
        setProfOrganization(loaded.organization || '');
        setProfAddress(loaded.address || '');
        setProfBio(loaded.bio || '');
      })
      .catch(() => {
        // Fallback to authStatus summary silently
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, isAuthenticated, isGuestSession, authStatus.user?.email]);

  if (!isOpen) return null;

  const isSetupMode = !authStatus.initialized;
  const mfaEnabled = profile?.mfaEnabled ?? authStatus.user?.mfaEnabled ?? false;

  const copyText = (key: string, value: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(value).then(() => {
        setCopiedField(key);
        setTimeout(() => setCopiedField((prev) => (prev === key ? null : prev)), 1800);
      });
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    if (profFullName.trim().length < 2) {
      setError('Full name must be at least 2 characters.');
      return;
    }
    setIsSubmitting(true);
    try {
      const updated = await updateUserProfile({
        fullName: profFullName.trim(),
        phone: profPhone.trim(),
        jobTitle: profJobTitle.trim(),
        department: profDepartment.trim(),
        organization: profOrganization.trim(),
        address: profAddress.trim(),
        bio: profBio.trim(),
      });
      setProfile(updated);
      setSuccessMsg('Profile saved to your account.');
      if (onProfileUpdated) {
        await onProfileUpdated();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update profile.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleStartMfaSetup = async () => {
    setError('');
    setSuccessMsg('');
    setNewRecoveryCodes(null);
    setIsSubmitting(true);
    try {
      const setup = await beginMfaSetup();
      setMfaSetup(setup);
      setMfaVerifyCode('');
      setShowMfaPanel(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start 2FA setup.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmMfaSetup = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    const clean = mfaVerifyCode.replace(/\s+/g, '');
    if (clean.length !== 6) {
      setError('Enter the 6-digit code from your authenticator app.');
      return;
    }
    setIsSubmitting(true);
    try {
      const result = await verifyMfaSetup(clean);
      setNewRecoveryCodes(result.recoveryCodes);
      setMfaSetup(null);
      setMfaVerifyCode('');
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              mfaEnabled: true,
              mfaEnabledAt: result.enabledAt,
              recoveryCodesRemaining: result.recoveryCodes.length,
            }
          : prev
      );
      setSuccessMsg('Two-step verification enabled. Save your one-time recovery codes now.');
      if (onProfileUpdated) {
        await onProfileUpdated();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid 6-digit authenticator code.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDisableMfa = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    if (!disableMfaPassword) {
      setError('Enter your current password to disable 2FA.');
      return;
    }
    setIsSubmitting(true);
    try {
      await disableMfa({
        password: disableMfaPassword,
        code: disableMfaCode.trim() || undefined,
      });
      setDisableMfaPassword('');
      setDisableMfaCode('');
      setNewRecoveryCodes(null);
      setProfile((prev) =>
        prev ? { ...prev, mfaEnabled: false, recoveryCodesRemaining: 0 } : prev
      );
      setSuccessMsg('Two-step verification has been disabled.');
      if (onProfileUpdated) {
        await onProfileUpdated();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not disable 2FA.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmitAuth = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    if (mfaChallenge) {
      if (loginMfaCode.trim().length < 6) {
        setError('Enter your 6-digit authenticator or recovery code.');
        return;
      }
      setIsSubmitting(true);
      try {
        await completeMfaLogin({
          mfaChallengeToken: mfaChallenge.mfaChallengeToken,
          code: loginMfaCode.trim(),
        });
        setMfaChallenge(null);
        setLoginMfaCode('');
        if (onMfaComplete) {
          await onMfaComplete();
        }
        onClose();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Invalid verification code.');
      } finally {
        setIsSubmitting(false);
      }
      return;
    }
    if (!email.trim() || !password) {
      setError('Email and password are required.');
      return;
    }
    setIsSubmitting(true);
    try {
      if (isSetupMode) {
        await onSetupAdmin({
          email: email.trim(),
          password,
          displayName: displayName.trim() || undefined,
        });
        setPassword('');
        onClose();
      } else {
        const challenge = await onLogin({ email: email.trim(), password });
        setPassword('');
        if (challenge && challenge.mfaRequired) {
          setMfaChallenge(challenge);
          setLoginMfaCode('');
          return;
        }
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRegister = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    if (!newOpEmail.trim() || !newOpPassword) {
      setError('Operator email and password are required.');
      return;
    }
    setIsSubmitting(true);
    try {
      await onRegisterOperator({
        email: newOpEmail.trim(),
        password: newOpPassword,
        displayName: newOpName.trim() || undefined,
      });
      setSuccessMsg(`Added user account ${newOpEmail.trim()}.`);
      setNewOpEmail('');
      setNewOpName('');
      setNewOpPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSignOut = async () => {
    setIsSubmitting(true);
    try {
      await onLogout();
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteOwnAccount = async (e: FormEvent) => {
    e.preventDefault();
    if (!onDeleteAccount) return;
    setError('');
    setSuccessMsg('');
    if (!deletePassword) {
      setError('Enter your current password to permanently delete your account.');
      return;
    }
    setIsSubmitting(true);
    try {
      await onDeleteAccount(deletePassword);
      setDeletePassword('');
      setShowDeleteConfirm(false);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete account.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveSessionPreset = async (nextPreset: SessionDurationPreset) => {
    setSelectedPreset(nextPreset);
    setSavingSessionPref(true);
    setError('');
    setSuccessMsg('');
    setSessionClampNote(null);
    try {
      const res = await saveUserSessionPreference(nextPreset);
      if (res.clampedByPolicy && res.clampReason) {
        setSessionClampNote(res.clampReason);
      }
      const effLabel = getSessionDurationOption(res.effectivePreset).label;
      setSuccessMsg(
        res.clampedByPolicy
          ? `Saved preference. Effective session duration capped to ${effLabel} by administrator policy.`
          : `Session preference updated to ${effLabel} and applied to your active session.`
      );
      if (showSessionsPanel) {
        await loadMySessions();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save session duration preference.');
    } finally {
      setSavingSessionPref(false);
    }
  };

  const handleRevokeDeviceSession = async (sessionId: string) => {
    setError('');
    setSuccessMsg('');
    setIsSubmitting(true);
    try {
      const res = await revokeMySession(sessionId);
      if (res.revokedCurrent) {
        onClose();
        return;
      }
      setSuccessMsg('Device session revoked.');
      await loadMySessions();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not revoke device session.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLogoutDevices = async (includeCurrent: boolean) => {
    setError('');
    setSuccessMsg('');
    setIsSubmitting(true);
    try {
      const res = await logoutAllDevices(includeCurrent);
      if (includeCurrent) {
        onClose();
        return;
      }
      setSuccessMsg(
        res.revokedCount > 0
          ? `Signed out ${res.revokedCount} other device${res.revokedCount === 1 ? '' : 's'}.`
          : 'No other active device sessions were running.'
      );
      await loadMySessions();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not sign out devices.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleChangePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    if (!currentPassword || !newPassword) {
      setError('Please enter your current and new passwords.');
      return;
    }
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError('New passwords do not match.');
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await changeAccountPassword({
        currentPassword,
        newPassword,
        keepCurrentSession: keepCurrentDevice,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      if (res.signedOutCurrent) {
        onClose();
        return;
      }
      setSuccessMsg(
        res.revokedOtherSessions > 0
          ? `Password updated and signed out ${res.revokedOtherSessions} other session${res.revokedOtherSessions === 1 ? '' : 's'}.`
          : 'Password updated successfully.'
      );
      setShowPasswordPanel(false);
      if (showSessionsPanel) {
        await loadMySessions();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not change password.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const activeSession = authStatus.session;
  const sessionPolicy = authStatus.sessionPolicy;
  const effectivePresetOption = activeSession?.effectivePreset
    ? getSessionDurationOption(activeSession.effectivePreset)
    : getSessionDurationOption(selectedPreset);
  const activityLabel = formatActivityStateLabel(activeSession?.activityState);
  const remainingLabel = formatSessionTimeRemaining(activeSession?.sessionExpiresAt);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Account & Session Management"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-2 sm:p-4 dark:bg-slate-950/75"
    >
      <div className="flex max-h-[calc(100%-0.5rem)] sm:max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-[#1e3a6d] dark:bg-[#08152d]">
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 bg-[#d8eafd]/70 px-4 py-2.5 sm:px-5 sm:py-3.5 dark:border-[#1e3a6d] dark:bg-[#091834]">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#1d5ca8] dark:text-sky-400" aria-hidden="true" />
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              {isGuestSession
                ? 'Guest Preview Session'
                : isAuthenticated
                  ? 'Account & Session'
                  : isSetupMode
                    ? 'Initialize Workspace Administrator'
                    : 'Sign In'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close account modal"
            className="rounded-lg p-1 text-slate-500 hover:bg-white/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-[#122b57] dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5 space-y-3.5">
          {promptReason && !isAuthenticated && (
            <p className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-900 dark:border-sky-500/35 dark:bg-sky-950/45 dark:text-sky-200">
              {promptReason}
            </p>
          )}

          {isGuestSession ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-blue-200 bg-blue-50/75 p-4 text-xs dark:border-sky-400/30 dark:bg-[#0c1b36]">
                <div className="flex items-center gap-2 font-display text-sm font-bold text-slate-900 dark:text-white">
                  <Sparkles className="h-4 w-4 text-[#1d4ed8] dark:text-sky-300" aria-hidden="true" />
                  <span>Guest Preview</span>
                </div>
                <p className="mt-1.5 leading-relaxed text-slate-600 dark:text-slate-300">
                  You are exploring OMNI AGENT 2.0 in an isolated temporary session. Register for
                  free to unlock unlimited AI chat, autonomous automation, live voice, and saved
                  conversation history.
                </p>
                {guestUsage && (
                  <div className="mt-3 border-t border-blue-200/70 pt-2.5 text-[11px] text-slate-600 dark:border-[#1e3a6d] dark:text-slate-300">
                    <div>
                      Preview messages remaining:{' '}
                      <strong className="text-slate-900 dark:text-white">
                        {guestUsage.remainingMessages} / {guestUsage.maxMessages}
                      </strong>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-2">
                {onRequestUpgrade && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onRequestUpgrade('register');
                      }}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#2563eb] px-4 py-2.5 text-xs font-bold tracking-wider text-white uppercase whitespace-nowrap transition-colors hover:bg-[#1d4ed8]"
                    >
                      <UserPlus className="h-4 w-4" aria-hidden="true" />
                      <span>Register for Free</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onRequestUpgrade('login');
                      }}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 whitespace-nowrap transition-colors hover:bg-slate-50 dark:border-[#24437a] dark:bg-[#0b1b38] dark:text-slate-100 dark:hover:bg-[#12274d]"
                    >
                      <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Sign In to Existing Account</span>
                    </button>
                  </>
                )}
                {onOpenAbout && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenAbout();
                    }}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-600 whitespace-nowrap hover:bg-slate-50 dark:border-[#1e3a6d] dark:text-slate-300 dark:hover:bg-[#0b1b38]"
                  >
                    <Info className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>About OMNI AGENT 2.0</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void onLogout().then(() => onClose())}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold text-rose-600 whitespace-nowrap hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-950/30"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Exit Guest Session</span>
                </button>
              </div>
            </div>
          ) : isAuthenticated ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs dark:border-[#1e3a6d] dark:bg-[#0c1b36]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                    {authStatus.user?.displayName}
                  </div>
                  {authStatus.user?.identityClass === 'super_admin' && (
                    <span
                      data-testid="account-super-admin-badge"
                      className="rounded border border-amber-400/60 bg-amber-100 px-2 py-0.5 text-[10px] font-bold tracking-wider text-amber-950 uppercase dark:border-amber-400/40 dark:bg-amber-500/20 dark:text-amber-200"
                    >
                      Super Admin
                    </span>
                  )}
                </div>
                <div className="mt-0.5 font-mono text-slate-600 dark:text-slate-300">
                  {authStatus.user?.email}
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 border-t border-slate-200 pt-2.5 text-[11px] dark:border-[#1e3a6d]">
                  <div>
                    <dt className="text-slate-400 dark:text-slate-500">
                      {authStatus.user?.identityClass === 'super_admin' ? 'Admin ID' : 'User ID'}
                    </dt>
                    <dd className="font-mono font-medium text-slate-700 truncate dark:text-slate-200">
                      {authStatus.user?.id || 'env_admin'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-400 dark:text-slate-500">Active Role</dt>
                    <dd className="font-semibold capitalize text-[#1d4ed8] dark:text-sky-400">
                      {authStatus.user?.assumedCustomRoleName
                        ? `Custom: ${authStatus.user.assumedCustomRoleName}`
                        : authStatus.user?.role}
                      {authStatus.user?.isAssumingRole ? ' (Temporary)' : ''}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-400 dark:text-slate-500">Account Status</dt>
                    <dd className="font-semibold capitalize text-emerald-700 dark:text-emerald-400">
                      {(authStatus.user?.status ?? 'active').replace('_', ' ')}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-400 dark:text-slate-500">Email Verification</dt>
                    <dd className="font-medium text-slate-700 dark:text-slate-200">
                      {authStatus.user?.emailVerified !== false ? 'Verified' : 'Pending'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-400 dark:text-slate-500">2FA / MFA</dt>
                    <dd
                      data-testid="account-mfa-status"
                      className={`font-semibold ${
                        mfaEnabled
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {mfaEnabled ? 'Enabled (TOTP)' : 'Off'}
                    </dd>
                  </div>
                  {(profile?.accountCreatedAt || authStatus.user?.createdAt) && (
                    <div>
                      <dt className="text-slate-400 dark:text-slate-500">Registered</dt>
                      <dd className="font-medium text-slate-700 tabular-nums dark:text-slate-200">
                        {formatRegistrationDate(profile?.accountCreatedAt || authStatus.user?.createdAt)}
                      </dd>
                    </div>
                  )}
                  <div className="col-span-2 border-t border-slate-200/80 pt-1.5 dark:border-[#1e3a6d]/80">
                    <dt className="text-slate-400 dark:text-slate-500">Current Session</dt>
                    <dd
                      data-testid="account-session-summary"
                      className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-medium text-slate-700 dark:text-slate-200"
                    >
                      <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                        {activityLabel}
                      </span>
                      <span className="text-slate-300 dark:text-slate-600">·</span>
                      <span>{effectivePresetOption.shortLabel}</span>
                      {remainingLabel !== '—' && (
                        <>
                          <span className="text-slate-300 dark:text-slate-600">·</span>
                          <span className="font-mono text-[10.5px] tabular-nums text-slate-600 dark:text-slate-300">
                            {remainingLabel}
                          </span>
                        </>
                      )}
                    </dd>
                  </div>
                </dl>
                {activeSession?.clampedByPolicy && activeSession.clampReason && (
                  <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[10.5px] text-amber-800 dark:border-amber-500/35 dark:bg-amber-950/35 dark:text-amber-200">
                    {activeSession.clampReason}
                  </p>
                )}
                {activeSession?.mfaRequiredByPolicy && !mfaEnabled && (
                  <p className="mt-2 flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[10.5px] text-amber-800 dark:border-amber-500/35 dark:bg-amber-950/35 dark:text-amber-200">
                    <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>Workspace policy recommends enabling two-step verification (2FA) below.</span>
                  </p>
                )}
                <p className="mt-2.5 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                  Private conversations are isolated to your account. Access tokens stay in memory;
                  HttpOnly refresh cookies renew your session automatically.
                </p>
              </div>

              {/* Structured User Profile Editor */}
              <div className="rounded-xl border border-slate-200 dark:border-[#1e3a6d] dark:bg-[#0b1933]">
                <button
                  type="button"
                  data-testid="toggle-profile-editor"
                  onClick={() => {
                    setError('');
                    setSuccessMsg('');
                    setShowProfileEditor((prev) => !prev);
                  }}
                  aria-expanded={showProfileEditor}
                  className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-semibold text-slate-900 hover:bg-slate-50 dark:text-slate-100 dark:hover:bg-[#0f2447] rounded-xl"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <User className="h-3.5 w-3.5 text-[#1d5ca8] dark:text-sky-400" aria-hidden="true" />
                    <span>Profile Details</span>
                  </span>
                  {showProfileEditor ? (
                    <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                  )}
                </button>
                {showProfileEditor && (
                  <form
                    onSubmit={(e) => void handleSaveProfile(e)}
                    data-testid="profile-editor-form"
                    className="space-y-2 border-t border-slate-200 px-3.5 py-3 text-xs dark:border-[#1e3a6d]"
                  >
                    <div>
                      <label htmlFor="prof-fullname" className="mb-0.5 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                        Full Name
                      </label>
                      <input
                        id="prof-fullname"
                        type="text"
                        required
                        minLength={2}
                        value={profFullName}
                        onChange={(e) => setProfFullName(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none dark:border-[#24467d] dark:bg-[#071126] dark:text-slate-100 dark:focus:border-sky-400"
                      />
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div>
                        <label htmlFor="prof-org" className="mb-0.5 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                          Organization
                        </label>
                        <input
                          id="prof-org"
                          type="text"
                          value={profOrganization}
                          onChange={(e) => setProfOrganization(e.target.value)}
                          placeholder="Company or team"
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none dark:border-[#24467d] dark:bg-[#071126] dark:text-slate-100 dark:focus:border-sky-400"
                        />
                      </div>
                      <div>
                        <label htmlFor="prof-title" className="mb-0.5 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                          Job Title
                        </label>
                        <input
                          id="prof-title"
                          type="text"
                          value={profJobTitle}
                          onChange={(e) => setProfJobTitle(e.target.value)}
                          placeholder="Role / title"
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none dark:border-[#24467d] dark:bg-[#071126] dark:text-slate-100 dark:focus:border-sky-400"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div>
                        <label htmlFor="prof-dept" className="mb-0.5 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                          Department
                        </label>
                        <input
                          id="prof-dept"
                          type="text"
                          value={profDepartment}
                          onChange={(e) => setProfDepartment(e.target.value)}
                          placeholder="Optional"
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none dark:border-[#24467d] dark:bg-[#071126] dark:text-slate-100 dark:focus:border-sky-400"
                        />
                      </div>
                      <div>
                        <label htmlFor="prof-phone" className="mb-0.5 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                          Phone (optional)
                        </label>
                        <input
                          id="prof-phone"
                          type="tel"
                          value={profPhone}
                          onChange={(e) => setProfPhone(e.target.value)}
                          placeholder="+1 555 0100"
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none dark:border-[#24467d] dark:bg-[#071126] dark:text-slate-100 dark:focus:border-sky-400"
                        />
                      </div>
                    </div>
                    <div>
                      <label htmlFor="prof-address" className="mb-0.5 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                        Address (optional)
                      </label>
                      <input
                        id="prof-address"
                        type="text"
                        value={profAddress}
                        onChange={(e) => setProfAddress(e.target.value)}
                        placeholder="Optional mailing or office address"
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none dark:border-[#24467d] dark:bg-[#071126] dark:text-slate-100 dark:focus:border-sky-400"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full rounded-lg bg-[#2563eb] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-50 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400"
                    >
                      {isSubmitting ? 'Saving...' : 'Save Profile'}
                    </button>
                  </form>
                )}
              </div>

              {/* Two-Step Verification (2FA / RFC 6238 TOTP MFA) */}
              <div className="rounded-xl border border-slate-200 dark:border-[#1e3a6d] dark:bg-[#0b1933]">
                <button
                  type="button"
                  data-testid="toggle-mfa-panel"
                  onClick={() => {
                    setError('');
                    setSuccessMsg('');
                    setShowMfaPanel((prev) => !prev);
                  }}
                  aria-expanded={showMfaPanel}
                  className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-semibold text-slate-900 hover:bg-slate-50 dark:text-slate-100 dark:hover:bg-[#0f2447] rounded-xl"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <KeyRound className="h-3.5 w-3.5 text-[#1d5ca8] dark:text-sky-400" aria-hidden="true" />
                    <span>Two-Step Verification (2FA)</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className={`text-[10.5px] font-semibold ${
                        mfaEnabled
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {mfaEnabled ? 'Active' : 'Setup'}
                    </span>
                    {showMfaPanel ? (
                      <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                    )}
                  </span>
                </button>

                {showMfaPanel && (
                  <div className="space-y-2.5 border-t border-slate-200 px-3.5 py-3 text-xs dark:border-[#1e3a6d]">
                    {newRecoveryCodes && newRecoveryCodes.length > 0 && (
                      <div className="space-y-1.5 rounded-lg border border-emerald-200 bg-emerald-50/75 p-2.5 dark:border-emerald-500/40 dark:bg-emerald-950/40">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-emerald-900 dark:text-emerald-200">
                            Save these single-use recovery codes
                          </span>
                          <button
                            type="button"
                            onClick={() => copyText('recovery', newRecoveryCodes.join('\n'))}
                            className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-emerald-800 hover:underline dark:text-emerald-300"
                          >
                            {copiedField === 'recovery' ? (
                              <Check className="h-3 w-3" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                            {copiedField === 'recovery' ? 'Copied' : 'Copy all'}
                          </button>
                        </div>
                        <div className="grid grid-cols-2 gap-1 font-mono text-[11px] text-slate-900 dark:text-slate-100">
                          {newRecoveryCodes.map((code) => (
                            <div
                              key={code}
                              className="rounded border border-emerald-200/80 bg-white px-2 py-0.5 text-center dark:border-emerald-500/30 dark:bg-[#071126]"
                            >
                              {code}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {!mfaEnabled ? (
                      !mfaSetup ? (
                        <div className="space-y-2">
                          <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                            Protect your account with an RFC 6238 TOTP authenticator app (Google
                            Authenticator, Authy, 1Password) plus single-use recovery codes.
                          </p>
                          <button
                            type="button"
                            disabled={isSubmitting}
                            onClick={() => void handleStartMfaSetup()}
                            className="w-full rounded-lg border border-blue-300 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-50 dark:border-sky-400/40 dark:bg-[#0f2447] dark:text-sky-200 dark:hover:bg-[#15356e]"
                          >
                            {isSubmitting ? 'Generating Key...' : 'Enable Two-Step Verification'}
                          </button>
                        </div>
                      ) : (
                        <form onSubmit={(e) => void handleConfirmMfaSetup(e)} className="space-y-2">
                          <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                            Add this setup key to your authenticator app, then enter the 6-digit code
                            to confirm:
                          </p>
                          <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-[11px] text-slate-900 dark:border-[#24467d] dark:bg-[#071126] dark:text-sky-200">
                            <span className="truncate select-all">{mfaSetup.secret}</span>
                            <button
                              type="button"
                              onClick={() => copyText('secret', mfaSetup.secret)}
                              className="shrink-0 text-blue-700 hover:underline dark:text-sky-300"
                            >
                              {copiedField === 'secret' ? 'Copied' : 'Copy'}
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => copyText('uri', mfaSetup.otpAuthUri)}
                            className="inline-flex items-center gap-1 text-[10.5px] font-medium text-blue-700 hover:underline dark:text-sky-300"
                          >
                            <Copy className="h-3 w-3" />
                            {copiedField === 'uri' ? 'Copied otpauth:// URI' : 'Copy otpauth:// URI'}
                          </button>
                          <input
                            type="text"
                            inputMode="numeric"
                            maxLength={6}
                            value={mfaVerifyCode}
                            onChange={(e) =>
                              setMfaVerifyCode(e.target.value.replace(/[^0-9]/g, '').slice(0, 6))
                            }
                            placeholder="Enter 6-digit code"
                            aria-label="6-digit authenticator verification code"
                            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-center font-mono text-sm font-bold tracking-[0.28em] text-slate-900 focus:border-[#2563eb] focus:outline-none dark:border-[#24467d] dark:bg-[#071126] dark:text-white dark:focus:border-sky-400"
                          />
                          <div className="flex gap-2">
                            <button
                              type="submit"
                              disabled={isSubmitting}
                              className="flex-1 rounded-lg bg-[#2563eb] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-50"
                            >
                              {isSubmitting ? 'Verifying...' : 'Confirm & Activate'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setMfaSetup(null);
                                setMfaVerifyCode('');
                              }}
                              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-50 dark:border-[#24467d] dark:text-slate-300 dark:hover:bg-[#122b57]"
                            >
                              Cancel
                            </button>
                          </div>
                        </form>
                      )
                    ) : (
                      <form onSubmit={(e) => void handleDisableMfa(e)} className="space-y-2">
                        <p className="text-[11px] text-slate-600 dark:text-slate-300">
                          2FA is protecting your account
                          {typeof profile?.recoveryCodesRemaining === 'number'
                            ? ` · ${profile.recoveryCodesRemaining} recovery code${profile.recoveryCodesRemaining === 1 ? '' : 's'} remaining`
                            : ''}
                          .
                        </p>
                        <input
                          type="password"
                          value={disableMfaPassword}
                          onChange={(e) => setDisableMfaPassword(e.target.value)}
                          placeholder="Current password to disable 2FA"
                          aria-label="Current password to disable 2FA"
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none dark:border-[#24467d] dark:bg-[#071126] dark:text-slate-100"
                        />
                        <input
                          type="text"
                          value={disableMfaCode}
                          onChange={(e) => setDisableMfaCode(e.target.value)}
                          placeholder="Optional 6-digit code"
                          aria-label="Optional authenticator code"
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-mono text-slate-900 focus:border-[#2563eb] focus:outline-none dark:border-[#24467d] dark:bg-[#071126] dark:text-slate-100"
                        />
                        <button
                          type="submit"
                          disabled={isSubmitting}
                          className="w-full rounded-lg border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50 dark:border-rose-500/40 dark:bg-rose-950/40 dark:text-rose-200"
                        >
                          {isSubmitting ? 'Updating...' : 'Disable Two-Step Verification'}
                        </button>
                      </form>
                    )}
                  </div>
                )}
              </div>

              {/* Adaptive Session Duration & Active Devices */}
              <div className="rounded-xl border border-slate-200 dark:border-[#1e3a6d] dark:bg-[#0b1933]">
                <button
                  type="button"
                  data-testid="toggle-sessions-panel"
                  onClick={() => {
                    setError('');
                    setSuccessMsg('');
                    setShowSessionsPanel((prev) => !prev);
                  }}
                  aria-expanded={showSessionsPanel}
                  className="flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-left text-xs font-semibold text-slate-900 hover:bg-slate-50 dark:text-slate-100 dark:hover:bg-[#0f2447]"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5 text-[#1d5ca8] dark:text-sky-400" aria-hidden="true" />
                    <span>Session & Devices</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="font-mono text-[10.5px] font-medium text-slate-500 dark:text-slate-400">
                      {effectivePresetOption.shortLabel}
                    </span>
                    {showSessionsPanel ? (
                      <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                    )}
                  </span>
                </button>
                {showSessionsPanel && (
                  <div
                    data-testid="sessions-panel-body"
                    className="space-y-3 border-t border-slate-200 px-3.5 py-3 text-xs dark:border-[#1e3a6d]"
                  >
                    <div className="space-y-1">
                      <label
                        htmlFor="account-session-preset"
                        className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200"
                      >
                        Preferred Session Duration
                      </label>
                      <select
                        id="account-session-preset"
                        data-testid="session-preference-select"
                        disabled={savingSessionPref}
                        value={selectedPreset}
                        onChange={(e) =>
                          void handleSaveSessionPreset(e.target.value as SessionDurationPreset)
                        }
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none disabled:opacity-60 dark:border-[#24467d] dark:bg-[#071126] dark:text-slate-100 dark:focus:border-sky-400"
                      >
                        {SESSION_DURATION_OPTIONS.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                      <p className="text-[10.5px] leading-snug text-slate-500 dark:text-slate-400">
                        Applies immediately without re-login.
                        {sessionPolicy
                          ? ` Workspace ceiling: ${formatHoursLabel(sessionPolicy.maxSessionLifetimeHours)}.`
                          : ''}
                      </p>
                      {sessionClampNote && (
                        <p className="text-[10.5px] text-amber-700 dark:text-amber-300">
                          {sessionClampNote}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1.5 border-t border-slate-100 pt-2.5 dark:border-[#1e3a6d]/80">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                          Active Devices ({mySessions.length})
                        </span>
                        <button
                          type="button"
                          disabled={loadingSessions}
                          onClick={() => void loadMySessions()}
                          className="inline-flex items-center gap-1 text-[10.5px] font-medium text-[#1d4ed8] hover:underline disabled:opacity-50 dark:text-sky-300"
                        >
                          <RefreshCw
                            className={`h-3 w-3 ${loadingSessions ? 'animate-spin' : ''}`}
                            aria-hidden="true"
                          />
                          Refresh
                        </button>
                      </div>

                      {loadingSessions && mySessions.length === 0 ? (
                        <p className="py-2 text-[11px] text-slate-500 dark:text-slate-400">
                          Loading active sessions…
                        </p>
                      ) : mySessions.length === 0 ? (
                        <p className="py-2 text-[11px] text-slate-500 dark:text-slate-400">
                          No active device records found.
                        </p>
                      ) : (
                        <div className="max-h-44 space-y-1.5 overflow-y-auto pr-0.5">
                          {mySessions.map((sess) => {
                            const isMobile =
                              sess.device?.deviceType === 'mobile' ||
                              sess.device?.deviceType === 'tablet';
                            const DeviceIcon = isMobile ? Smartphone : Laptop;
                            return (
                              <div
                                key={sess.sessionId}
                                className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/80 px-2.5 py-2 dark:border-[#24467d] dark:bg-[#071126]"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5">
                                    <DeviceIcon
                                      className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-slate-400"
                                      aria-hidden="true"
                                    />
                                    <span className="truncate text-[11px] font-semibold text-slate-900 dark:text-slate-100">
                                      {sess.device?.label || 'Web Browser'}
                                    </span>
                                    {sess.isCurrent && (
                                      <span className="shrink-0 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                                        Current
                                      </span>
                                    )}
                                    {sess.suspicious && (
                                      <AlertTriangle
                                        className="h-3 w-3 shrink-0 text-amber-600 dark:text-amber-400"
                                        aria-label="Suspicious activity flagged"
                                      />
                                    )}
                                  </div>
                                  <div className="mt-0.5 truncate font-mono text-[10px] text-slate-500 tabular-nums dark:text-slate-400">
                                    {formatActivityStateLabel(sess.activityState)} ·{' '}
                                    {sess.effectivePreset || '24h'} ·{' '}
                                    {formatSessionTimeRemaining(sess.expiresAt)}
                                    {sess.device?.ipPrefix ? ` · ${sess.device.ipPrefix}` : ''}
                                  </div>
                                </div>
                                {!sess.isCurrent && (
                                  <button
                                    type="button"
                                    disabled={isSubmitting}
                                    onClick={() => void handleRevokeDeviceSession(sess.sessionId)}
                                    className="shrink-0 rounded-md border border-slate-200 bg-white px-2 py-1 text-[10.5px] font-medium text-rose-700 hover:border-rose-200 hover:bg-rose-50 disabled:opacity-50 dark:border-[#24467d] dark:bg-[#0c1b36] dark:text-rose-300 dark:hover:bg-rose-950/40"
                                  >
                                    Revoke
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}

                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          disabled={isSubmitting || mySessions.filter((s) => !s.isCurrent).length === 0}
                          onClick={() => void handleLogoutDevices(false)}
                          className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-45 dark:border-[#24467d] dark:bg-[#071126] dark:text-slate-200 dark:hover:bg-[#122b57]"
                        >
                          Sign out other devices
                        </button>
                        <button
                          type="button"
                          data-testid="logout-all-devices-btn"
                          disabled={isSubmitting}
                          onClick={() => void handleLogoutDevices(true)}
                          className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50 dark:border-rose-500/40 dark:bg-rose-950/40 dark:text-rose-200"
                        >
                          Sign out all
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Change Password */}
              <div className="rounded-xl border border-slate-200 dark:border-[#1e3a6d] dark:bg-[#0b1933]">
                <button
                  type="button"
                  data-testid="toggle-password-panel"
                  onClick={() => {
                    setError('');
                    setSuccessMsg('');
                    setShowPasswordPanel((prev) => !prev);
                  }}
                  aria-expanded={showPasswordPanel}
                  className="flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-left text-xs font-semibold text-slate-900 hover:bg-slate-50 dark:text-slate-100 dark:hover:bg-[#0f2447]"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <KeyRound className="h-3.5 w-3.5 text-[#1d5ca8] dark:text-sky-400" aria-hidden="true" />
                    <span>Change Password</span>
                  </span>
                  {showPasswordPanel ? (
                    <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                  )}
                </button>
                {showPasswordPanel && (
                  <form
                    data-testid="password-panel-body"
                    onSubmit={(e) => void handleChangePasswordSubmit(e)}
                    className="space-y-2 border-t border-slate-200 px-3.5 py-3 text-xs dark:border-[#1e3a6d]"
                  >
                    <input
                      type="password"
                      autoComplete="current-password"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="Current password"
                      aria-label="Current password"
                      required
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none dark:border-[#24467d] dark:bg-[#071126] dark:text-slate-100"
                    />
                    <input
                      type="password"
                      autoComplete="new-password"
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="New password (min 8 characters)"
                      aria-label="New password"
                      required
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none dark:border-[#24467d] dark:bg-[#071126] dark:text-slate-100"
                    />
                    <input
                      type="password"
                      autoComplete="new-password"
                      minLength={8}
                      value={confirmNewPassword}
                      onChange={(e) => setConfirmNewPassword(e.target.value)}
                      placeholder="Confirm new password"
                      aria-label="Confirm new password"
                      required
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none dark:border-[#24467d] dark:bg-[#071126] dark:text-slate-100"
                    />
                    <label className="flex cursor-pointer items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={keepCurrentDevice}
                        onChange={(e) => setKeepCurrentDevice(e.target.checked)}
                        className="rounded border-slate-300 text-[#2563eb]"
                      />
                      <span>Keep this device signed in (sign out all other devices)</span>
                    </label>
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full rounded-lg bg-[#2563eb] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-50"
                    >
                      {isSubmitting ? 'Updating Password…' : 'Update Password'}
                    </button>
                  </form>
                )}
              </div>

              {authStatus.user?.identityClass === 'super_admin' && (
                <div className="space-y-2 rounded-xl border border-amber-300/70 bg-amber-50/60 p-3.5 text-xs dark:border-amber-500/35 dark:bg-amber-950/25">
                  <div className="flex items-center justify-between gap-2 font-semibold text-amber-950 dark:text-amber-200">
                    <span>Temporary Role Context</span>
                    <span className="font-mono text-[10px] font-bold uppercase text-amber-700 dark:text-amber-300">
                      {authStatus.user.isAssumingRole ? `In ${authStatus.user.role} mode` : 'Full Authority'}
                    </span>
                  </div>
                  {authStatus.user.isAssumingRole ? (
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={async () => {
                        setError('');
                        setIsSubmitting(true);
                        try {
                          const restored = await restoreSuperAdminRoleApi();
                          await onRoleContextChanged?.(restored);
                          onClose();
                        } catch (err) {
                          setError(err instanceof Error ? err.message : 'Unable to restore Super Admin role.');
                        } finally {
                          setIsSubmitting(false);
                        }
                      }}
                      className="w-full rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-bold tracking-wider text-slate-950 uppercase hover:bg-amber-300 disabled:opacity-50"
                    >
                      RETURN TO SUPER ADMIN
                    </button>
                  ) : (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        data-testid="modal-enter-viewer-mode-btn"
                        disabled={isSubmitting}
                        onClick={async () => {
                          setError('');
                          setIsSubmitting(true);
                          try {
                            const updated = await assumeTemporaryRoleApi({ targetRole: 'viewer' });
                            await onRoleContextChanged?.(updated);
                            onClose();
                          } catch (err) {
                            setError(err instanceof Error ? err.message : 'Could not enter Viewer mode.');
                          } finally {
                            setIsSubmitting(false);
                          }
                        }}
                        className="rounded-lg border border-amber-400/60 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-amber-950 hover:bg-amber-100 disabled:opacity-50 dark:bg-[#0c1b36] dark:text-amber-200 dark:hover:bg-amber-500/20"
                      >
                        Enter Viewer Mode
                      </button>
                      <button
                        type="button"
                        data-testid="modal-enter-editor-mode-btn"
                        disabled={isSubmitting}
                        onClick={async () => {
                          setError('');
                          setIsSubmitting(true);
                          try {
                            const updated = await assumeTemporaryRoleApi({ targetRole: 'editor' });
                            await onRoleContextChanged?.(updated);
                            onClose();
                          } catch (err) {
                            setError(err instanceof Error ? err.message : 'Could not enter Editor mode.');
                          } finally {
                            setIsSubmitting(false);
                          }
                        }}
                        className="rounded-lg border border-amber-400/60 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-amber-950 hover:bg-amber-100 disabled:opacity-50 dark:bg-[#0c1b36] dark:text-amber-200 dark:hover:bg-amber-500/20"
                      >
                        Enter Editor Mode
                      </button>
                    </div>
                  )}
                </div>
              )}

              {authStatus.user?.role === 'admin' && !authStatus.user?.isAssumingRole && (
                <form
                  onSubmit={(e) => void handleRegister(e)}
                  className="space-y-2.5 rounded-xl border border-slate-200 p-3.5 dark:border-[#1e3a6d] dark:bg-[#0b1933]"
                >
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                    <UserPlus className="h-3.5 w-3.5 text-[#1d5ca8] dark:text-sky-400" aria-hidden="true" />
                    <span>Add Workspace User (Pre-verified)</span>
                  </div>
                  <input
                    type="email"
                    value={newOpEmail}
                    onChange={(e) => setNewOpEmail(e.target.value)}
                    placeholder="user@company.com"
                    aria-label="New operator email"
                    className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none dark:border-[#24467d] dark:bg-[#071126] dark:text-slate-100 dark:placeholder:text-slate-400 dark:focus:border-sky-400"
                  />
                  <input
                    type="text"
                    value={newOpName}
                    onChange={(e) => setNewOpName(e.target.value)}
                    placeholder="Full name (optional)"
                    aria-label="New operator display name"
                    className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none dark:border-[#24467d] dark:bg-[#071126] dark:text-slate-100 dark:placeholder:text-slate-400 dark:focus:border-sky-400"
                  />
                  <input
                    type="password"
                    value={newOpPassword}
                    onChange={(e) => setNewOpPassword(e.target.value)}
                    placeholder="Password (min 8 characters)"
                    aria-label="New operator passcode"
                    className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none dark:border-[#24467d] dark:bg-[#071126] dark:text-slate-100 dark:placeholder:text-slate-400 dark:focus:border-sky-400"
                  />
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50 dark:border-[#24467d] dark:bg-[#0f2447] dark:text-slate-100 dark:hover:bg-[#15356e]"
                  >
                    Create User Account
                  </button>
                </form>
              )}

              {error && (
                <p role="alert" className="text-xs font-medium text-red-700 dark:text-rose-300">
                  {error}
                </p>
              )}
              {successMsg && (
                <p role="status" className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
                  {successMsg}
                </p>
              )}

              <div className="space-y-2">
                {onOpenSettings && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenSettings();
                    }}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#4886d2]/50 bg-[#eef5fe] px-4 py-2 text-xs font-semibold text-[#1d4ed8] transition-colors hover:bg-[#d8eafd] dark:border-sky-400/35 dark:bg-[#0f2447] dark:text-sky-300 dark:hover:bg-[#15356e]"
                  >
                    <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Appearance &amp; Theme Settings</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => void handleSignOut()}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-[#24467d] dark:bg-[#0c1b36] dark:text-slate-100 dark:hover:bg-[#122b57]"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Sign Out</span>
                </button>

                {onOpenAbout && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenAbout();
                    }}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-[#1d4ed8] dark:text-slate-300 dark:hover:bg-[#0f2447] dark:hover:text-sky-300"
                  >
                    <Info className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>About {OFFICIAL_BRANDING.productName}</span>
                  </button>
                )}
              </div>

              {/* Self-Service Account Deletion (permanently disabled for protected Super Admin) */}
              {onDeleteAccount && authStatus.user?.identityClass !== 'super_admin' && (
                <div className="border-t border-slate-200 pt-3 dark:border-[#1e3a6d]">
                  {!showDeleteConfirm ? (
                    <button
                      type="button"
                      onClick={() => {
                        setError('');
                        setShowDeleteConfirm(true);
                      }}
                      className="inline-flex items-center gap-1.5 text-[11px] font-medium text-red-600 hover:text-red-800 hover:underline dark:text-rose-400 dark:hover:text-rose-300"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                      <span>Delete my account permanently</span>
                    </button>
                  ) : (
                    <form
                      onSubmit={(e) => void handleDeleteOwnAccount(e)}
                      className="space-y-2 rounded-xl border border-red-200 bg-red-50/70 p-3 text-xs dark:border-rose-500/40 dark:bg-rose-950/40"
                    >
                      <div className="font-semibold text-red-900 dark:text-rose-200">
                        Confirm permanent account deletion
                      </div>
                      <p className="text-[11px] leading-relaxed text-red-800 dark:text-rose-200/85">
                        This permanently removes your account, revokes active sessions, and clears
                        your local browser chats and notes. Enter your password to continue.
                      </p>
                      <input
                        type="password"
                        required
                        value={deletePassword}
                        onChange={(e) => setDeletePassword(e.target.value)}
                        placeholder="Current password"
                        aria-label="Current password to confirm deletion"
                        className="w-full rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-red-500 focus:outline-none dark:border-rose-500/40 dark:bg-[#071126] dark:text-slate-100 dark:placeholder:text-slate-400"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="submit"
                          disabled={isSubmitting}
                          className="flex-1 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                        >
                          {isSubmitting ? 'Deleting...' : 'Delete Permanently'}
                        </button>
                        <button
                          type="button"
                          disabled={isSubmitting}
                          onClick={() => {
                            setShowDeleteConfirm(false);
                            setDeletePassword('');
                          }}
                          className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-[#24467d] dark:bg-[#0c1b36] dark:text-slate-200 dark:hover:bg-[#122b57]"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}
            </div>
          ) : (
            <form onSubmit={(e) => void handleSubmitAuth(e)} className="space-y-3">
              {mfaChallenge ? (
                <>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Enter the 6-digit authenticator code or recovery code for{' '}
                    <span className="font-mono font-semibold text-slate-900 dark:text-white">
                      {mfaChallenge.email}
                    </span>
                    .
                  </p>
                  <input
                    type="text"
                    autoFocus
                    required
                    value={loginMfaCode}
                    onChange={(e) =>
                      setLoginMfaCode(e.target.value.replace(/[^a-zA-Z0-9-]/g, '').toUpperCase())
                    }
                    placeholder="000000 or XXXX-XXXX"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-center font-mono text-sm font-bold tracking-[0.22em] text-slate-900 focus:border-[#2563eb] focus:outline-none dark:border-[#24467d] dark:bg-[#071126] dark:text-slate-100 dark:focus:border-sky-400"
                  />
                </>
              ) : (
                <>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    {isSetupMode
                      ? 'Set your primary administrator password to protect automation controls, schedules, approvals, and analytics. Stored salted and hashed on the server.'
                      : 'Sign in with your account credentials to manage autonomous workflows, schedules, and approvals.'}
                  </p>

                  <div>
                    <label
                      htmlFor="auth-operator-email"
                      className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-200"
                    >
                      Operator Email
                    </label>
                    <input
                      id="auth-operator-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none dark:border-[#24467d] dark:bg-[#071126] dark:text-slate-100 dark:focus:border-sky-400"
                    />
                  </div>

                  {isSetupMode && (
                    <div>
                      <label
                        htmlFor="auth-operator-name"
                        className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-200"
                      >
                        Display Name
                      </label>
                      <input
                        id="auth-operator-name"
                        type="text"
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none dark:border-[#24467d] dark:bg-[#071126] dark:text-slate-100 dark:focus:border-sky-400"
                      />
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="auth-operator-password"
                      className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-200"
                    >
                      {isSetupMode ? 'Create Passcode (min 6 chars)' : 'Passcode'}
                    </label>
                    <input
                      id="auth-operator-password"
                      type="password"
                      required
                      minLength={6}
                      autoFocus
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter operator passcode"
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none dark:border-[#24467d] dark:bg-[#071126] dark:text-slate-100 dark:placeholder:text-slate-400 dark:focus:border-sky-400"
                    />
                  </div>
                </>
              )}

              {error && (
                <p role="alert" className="text-xs text-red-700 dark:text-rose-300">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={isSubmitting}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#2563eb] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-50"
              >
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {isSubmitting
                    ? 'Authenticating...'
                    : mfaChallenge
                      ? 'Verify 2FA Code'
                      : isSetupMode
                        ? 'Save Passcode & Sign In'
                        : 'Sign In'}
                </span>
              </button>
              {mfaChallenge && (
                <button
                  type="button"
                  onClick={() => {
                    setMfaChallenge(null);
                    setLoginMfaCode('');
                    setError('');
                  }}
                  className="w-full text-center text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                >
                  Back to password
                </button>
              )}
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
