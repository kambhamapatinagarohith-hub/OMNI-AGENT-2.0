import { useState } from 'react';
import { ArrowUpLeft, Eye, ShieldAlert } from 'lucide-react';
import {
  AuthRequiredError,
  restoreSuperAdminRoleApi,
  type OperatorUser,
} from '../lib/autonomousClient';

interface RoleContextBannerProps {
  user: OperatorUser | null | undefined;
  onRestored: (user: OperatorUser) => void;
  onSessionExpired: (message: string) => void;
}

function formatAssumedRoleLabel(user: OperatorUser): string {
  if (user.assumedCustomRoleName) {
    return `${user.assumedCustomRoleName} (Custom Role)`;
  }
  const active = (user.assumedRole || user.role || 'viewer').toLowerCase();
  if (active === 'viewer') return 'Viewer Mode';
  if (active === 'editor') return 'Editor Mode';
  if (active === 'operator') return 'Operator Mode';
  if (active === 'architect') return 'Architect Mode';
  return `${active.charAt(0).toUpperCase()}${active.slice(1)} Mode`;
}

export function RoleContextBanner({
  user,
  onRestored,
  onSessionExpired,
}: RoleContextBannerProps) {
  const [restoring, setRestoring] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!user || !user.isAssumingRole || user.identityClass !== 'super_admin') {
    return null;
  }

  const roleLabel = formatAssumedRoleLabel(user);

  const handleRestore = async () => {
    if (restoring) return;
    setRestoring(true);
    setErrorMsg(null);
    try {
      const restored = await restoreSuperAdminRoleApi();
      onRestored(restored);
    } catch (err) {
      if (err instanceof AuthRequiredError) {
        onSessionExpired(
          err.message ||
            'Your original Super Admin session has expired. Please sign in through the Super Admin login.'
        );
        return;
      }
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Unable to verify Super Admin session. Please sign in again.'
      );
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div
      role="region"
      aria-label="Active temporary role context"
      data-testid="role-context-banner"
      className="relative z-40 shrink-0 border-b border-amber-500/40 bg-amber-950 text-amber-50 shadow-sm dark:border-amber-400/35 dark:bg-[#231704]"
    >
      <div className="mx-auto flex w-full max-w-[1600px] flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-amber-400/40 bg-amber-500/20 text-amber-300">
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs">
            <span className="font-semibold tracking-wide text-amber-200 uppercase">
              Temporary Role Active:
            </span>
            <span
              data-testid="role-context-active-label"
              className="font-bold text-white"
            >
              {roleLabel}
            </span>
            {user.assumedScope && (
              <span className="hidden text-amber-200/80 sm:inline">
                ({user.assumedScope})
              </span>
            )}
            <span className="hidden text-amber-100/75 md:inline">
              — Super Admin session preserved
            </span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {errorMsg && (
            <span
              role="alert"
              className="inline-flex items-center gap-1 rounded-md border border-rose-400/40 bg-rose-950/80 px-2 py-1 text-[11px] font-medium text-rose-200"
            >
              <ShieldAlert className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span className="max-w-[220px] truncate">{errorMsg}</span>
            </span>
          )}
          <button
            type="button"
            data-testid="return-to-super-admin-btn"
            disabled={restoring}
            onClick={() => void handleRestore()}
            className="inline-flex items-center gap-1.5 rounded-md border border-amber-300 bg-amber-400 px-3 py-1.5 text-[11px] font-bold tracking-wider text-slate-950 uppercase transition-colors hover:bg-amber-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <ArrowUpLeft className="h-3.5 w-3.5 stroke-[2.5]" aria-hidden="true" />
            <span>{restoring ? 'Verifying...' : 'RETURN TO SUPER ADMIN'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
