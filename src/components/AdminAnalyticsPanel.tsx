import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Database,
  Download,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  deleteAdminUser,
  downloadAdminAnalyticsCsv,
  fetchAdminAnalytics,
  fetchAdminRegistrationHealthApi,
  reconcileAdminIdentitiesApi,
  updateAdminUserStatus,
  type AdminAnalyticsResponse,
  type AdminRegistrationHealthResponse,
} from '../lib/autonomousClient';
import { getFirestoreConnectionHealth, isFirebaseConfigured } from '../lib/firebase';
import {
  fetchAdminFirestoreIdentitySnapshot,
  type AdminFirestoreIdentitySnapshot,
} from '../lib/firebaseIdentity';
import { updateUserRoleApi } from '../lib/phase2Client';
import type { EnterpriseRole } from '../lib/securityGuard';
import type {
  AdminUserRecord,
  RetentionCohortPoint,
  TimeSeriesPoint,
  UserAccountStatus,
} from '../lib/userAnalytics';

interface AdminAnalyticsPanelProps {
  currentUserEmail?: string;
  onUsersChanged?: () => void;
}

const ROLE_OPTIONS: EnterpriseRole[] = ['admin', 'architect', 'operator', 'viewer'];
const RANGE_OPTIONS = [7, 14, 30, 90] as const;

function formatDateTime(iso?: string): string {
  if (!iso) return '—';
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return '—';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(parsed));
}

function formatDateOnly(iso?: string): string {
  if (!iso) return '—';
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return '—';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(parsed));
}

function formatStatusLabel(status: UserAccountStatus): string {
  if (status === 'active') return 'Active';
  if (status === 'pending_verification') return 'Pending verification';
  return 'Suspended';
}

function statusTextClass(status: UserAccountStatus): string {
  if (status === 'active') return 'text-emerald-700 font-semibold';
  if (status === 'pending_verification') return 'text-amber-700 font-semibold';
  return 'text-red-700 font-semibold';
}

// -------------------- Crisp Inline SVG Chart Primitives --------------------

function BarSeriesChart({
  title,
  subtitle,
  points,
  color = '#2563eb',
  unitLabel = 'count',
}: {
  title: string;
  subtitle: string;
  points: TimeSeriesPoint[];
  color?: string;
  unitLabel?: string;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const w = 420;
  const h = 164;
  const pad = { top: 14, right: 12, bottom: 26, left: 32 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;

  const maxVal = Math.max(1, ...points.map((p) => p.value));
  const yTicks = Array.from(new Set([0, Math.ceil(maxVal / 2), maxVal]));
  const barStep = points.length > 0 ? plotW / points.length : plotW;
  const barW = Math.max(3, Math.min(24, barStep * 0.64));
  const labelStride = Math.max(1, Math.ceil(points.length / 5));
  const shouldShowLabel = (idx: number) => {
    if (idx === points.length - 1) return true;
    if (idx % labelStride !== 0) return false;
    return points.length - 1 - idx >= Math.max(2, Math.ceil(labelStride * 0.65));
  };
  const activePoint = hoveredIdx !== null ? points[hoveredIdx] : points[points.length - 1];

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3.5">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <div className="min-w-0">
          <h4 className="font-display truncate text-xs font-bold text-slate-900">{title}</h4>
          <p className="truncate text-[11px] text-slate-500">{subtitle}</p>
        </div>
        {activePoint && (
          <div className="shrink-0 text-right text-[11px] tabular-nums">
            <span className="font-semibold text-slate-900">{activePoint.value}</span>{' '}
            <span className="text-slate-500">
              {unitLabel} · {activePoint.label}
            </span>
          </div>
        )}
      </div>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        role="img"
        aria-label={title}
        className="h-40 w-full select-none"
        onMouseLeave={() => setHoveredIdx(null)}
      >
        {yTicks.map((tick, idx) => {
          const y = pad.top + plotH - (tick / maxVal) * plotH;
          return (
            <g key={`${tick}-${idx}`}>
              <line
                x1={pad.left}
                x2={w - pad.right}
                y1={y}
                y2={y}
                stroke="#e2e8f0"
                strokeWidth="1"
                strokeDasharray={tick === 0 ? undefined : '2 3'}
              />
              <text
                x={pad.left - 6}
                y={y + 3}
                textAnchor="end"
                fontSize="9"
                fill="#64748b"
                className="font-mono"
              >
                {tick}
              </text>
            </g>
          );
        })}

        {points.map((pt, idx) => {
          const cx = pad.left + idx * barStep + barStep / 2;
          const barH = pt.value > 0 ? Math.max(2, (pt.value / maxVal) * plotH) : 0;
          const y = pad.top + plotH - barH;
          const isHovered = hoveredIdx === idx;
          return (
            <g
              key={pt.key}
              onMouseEnter={() => setHoveredIdx(idx)}
              className="cursor-pointer"
            >
              <rect
                x={pad.left + idx * barStep}
                y={pad.top}
                width={barStep}
                height={plotH}
                fill={isHovered ? '#f1f5f9' : 'transparent'}
              />
              <rect
                x={cx - barW / 2}
                y={y}
                width={barW}
                height={barH}
                rx="2"
                fill={color}
                fillOpacity={hoveredIdx === null || isHovered ? 0.92 : 0.48}
              >
                <title>
                  {pt.label}: {pt.value} {unitLabel}
                </title>
              </rect>
              {shouldShowLabel(idx) && (
                <text
                  x={cx}
                  y={h - 7}
                  textAnchor="middle"
                  fontSize="8.5"
                  fill="#64748b"
                >
                  {pt.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function GrowthComboChart({
  title,
  subtitle,
  points,
  barLabel = 'new',
  lineLabel = 'total',
}: {
  title: string;
  subtitle: string;
  points: TimeSeriesPoint[];
  barLabel?: string;
  lineLabel?: string;
}) {
  const gradId = useId();
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const w = 420;
  const h = 164;
  const pad = { top: 14, right: 12, bottom: 26, left: 32 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;

  const maxCum = Math.max(
    1,
    ...points.map((p) => Math.max(p.value, p.secondaryValue ?? 0))
  );
  const yTicks = Array.from(new Set([0, Math.ceil(maxCum / 2), maxCum]));
  const step = points.length > 0 ? plotW / points.length : plotW;
  const barW = Math.max(6, Math.min(26, step * 0.42));

  const lineCoords = points.map((pt, idx) => {
    const x = pad.left + idx * step + step / 2;
    const totalVal = pt.secondaryValue ?? pt.value;
    const y = pad.top + plotH - (totalVal / maxCum) * plotH;
    return { x, y, pt, totalVal };
  });

  const linePath = lineCoords
    .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');
  const areaPath =
    lineCoords.length > 0
      ? `${linePath} L ${lineCoords[lineCoords.length - 1].x.toFixed(1)} ${(pad.top + plotH).toFixed(1)} L ${lineCoords[0].x.toFixed(1)} ${(pad.top + plotH).toFixed(1)} Z`
      : '';

  const activePoint = hoveredIdx !== null ? points[hoveredIdx] : points[points.length - 1];

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3.5">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <div className="min-w-0">
          <h4 className="font-display truncate text-xs font-bold text-slate-900">{title}</h4>
          <p className="truncate text-[11px] text-slate-500">{subtitle}</p>
        </div>
        {activePoint && (
          <div className="shrink-0 text-right text-[11px] tabular-nums">
            <span className="font-semibold text-[#1d4ed8]">+{activePoint.value}</span>{' '}
            <span className="text-slate-500">{barLabel} · </span>
            <span className="font-semibold text-slate-900">
              {activePoint.secondaryValue ?? activePoint.value}
            </span>{' '}
            <span className="text-slate-500">{lineLabel}</span>
          </div>
        )}
      </div>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        role="img"
        aria-label={title}
        className="h-40 w-full select-none"
        onMouseLeave={() => setHoveredIdx(null)}
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#1d4ed8" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#1d4ed8" stopOpacity="0.01" />
          </linearGradient>
        </defs>
        {yTicks.map((tick, idx) => {
          const y = pad.top + plotH - (tick / maxCum) * plotH;
          return (
            <g key={`${tick}-${idx}`}>
              <line
                x1={pad.left}
                x2={w - pad.right}
                y1={y}
                y2={y}
                stroke="#e2e8f0"
                strokeWidth="1"
                strokeDasharray={tick === 0 ? undefined : '2 3'}
              />
              <text
                x={pad.left - 6}
                y={y + 3}
                textAnchor="end"
                fontSize="9"
                fill="#64748b"
                className="font-mono"
              >
                {tick}
              </text>
            </g>
          );
        })}

        {areaPath && <path d={areaPath} fill={`url(#${gradId})`} />}

        {lineCoords.map(({ x, pt }, idx) => {
          const barH = pt.value > 0 ? Math.max(2, (pt.value / maxCum) * plotH) : 0;
          const by = pad.top + plotH - barH;
          const isHovered = hoveredIdx === idx;
          return (
            <g key={pt.key} onMouseEnter={() => setHoveredIdx(idx)} className="cursor-pointer">
              <rect
                x={pad.left + idx * step}
                y={pad.top}
                width={step}
                height={plotH}
                fill={isHovered ? '#f1f5f9' : 'transparent'}
                fillOpacity="0.55"
              />
              <rect
                x={x - barW / 2}
                y={by}
                width={barW}
                height={barH}
                rx="2"
                fill="#60a5fa"
                fillOpacity={hoveredIdx === null || isHovered ? 0.88 : 0.45}
              />
              <text x={x} y={h - 7} textAnchor="middle" fontSize="8.5" fill="#64748b">
                {pt.label}
              </text>
            </g>
          );
        })}

        {linePath && (
          <path d={linePath} fill="none" stroke="#0f172a" strokeWidth="2" strokeLinejoin="round" />
        )}

        {lineCoords.map(({ x, y, pt, totalVal }, idx) => (
          <circle
            key={`dot-${pt.key}`}
            cx={x}
            cy={y}
            r={hoveredIdx === idx ? 4 : 2.5}
            fill="#0f172a"
            stroke="#ffffff"
            strokeWidth="1"
            onMouseEnter={() => setHoveredIdx(idx)}
          >
            <title>
              {pt.label}: +{pt.value} {barLabel}, {totalVal} {lineLabel}
            </title>
          </circle>
        ))}
      </svg>
    </div>
  );
}

function DualLineEngagementChart({
  title,
  subtitle,
  points,
}: {
  title: string;
  subtitle: string;
  points: TimeSeriesPoint[];
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const w = 420;
  const h = 164;
  const pad = { top: 14, right: 12, bottom: 26, left: 32 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;

  const maxVal = Math.max(
    1,
    ...points.map((p) => Math.max(p.value, p.secondaryValue ?? 0))
  );
  const yTicks = Array.from(new Set([0, Math.ceil(maxVal / 2), maxVal]));
  const step = points.length > 1 ? plotW / (points.length - 1) : plotW;
  const labelStride = Math.max(1, Math.ceil(points.length / 5));
  const shouldShowLabel = (idx: number) => {
    if (idx === points.length - 1) return true;
    if (idx % labelStride !== 0) return false;
    return points.length - 1 - idx >= Math.max(2, Math.ceil(labelStride * 0.65));
  };

  const coords = points.map((pt, idx) => {
    const x = points.length > 1 ? pad.left + idx * step : pad.left + plotW / 2;
    const yActive = pad.top + plotH - (pt.value / maxVal) * plotH;
    const qVal = pt.secondaryValue ?? 0;
    const yQueries = pad.top + plotH - (qVal / maxVal) * plotH;
    return { x, yActive, yQueries, pt, qVal };
  });

  const activePath = coords
    .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.yActive.toFixed(1)}`)
    .join(' ');
  const queryPath = coords
    .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.yQueries.toFixed(1)}`)
    .join(' ');

  const current = hoveredIdx !== null ? points[hoveredIdx] : points[points.length - 1];

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3.5">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <div className="min-w-0">
          <h4 className="font-display truncate text-xs font-bold text-slate-900">{title}</h4>
          <p className="truncate text-[11px] text-slate-500">{subtitle}</p>
        </div>
        {current && (
          <div className="shrink-0 text-right text-[11px] tabular-nums">
            <span className="font-semibold text-[#1d4ed8]">{current.value}</span>{' '}
            <span className="text-slate-500">active · </span>
            <span className="font-semibold text-teal-700">{current.secondaryValue ?? 0}</span>{' '}
            <span className="text-slate-500">queries</span>
          </div>
        )}
      </div>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        role="img"
        aria-label={title}
        className="h-40 w-full select-none"
        onMouseLeave={() => setHoveredIdx(null)}
      >
        {yTicks.map((tick, idx) => {
          const y = pad.top + plotH - (tick / maxVal) * plotH;
          return (
            <g key={`${tick}-${idx}`}>
              <line
                x1={pad.left}
                x2={w - pad.right}
                y1={y}
                y2={y}
                stroke="#e2e8f0"
                strokeWidth="1"
                strokeDasharray={tick === 0 ? undefined : '2 3'}
              />
              <text
                x={pad.left - 6}
                y={y + 3}
                textAnchor="end"
                fontSize="9"
                fill="#64748b"
                className="font-mono"
              >
                {tick}
              </text>
            </g>
          );
        })}

        {queryPath && (
          <path
            d={queryPath}
            fill="none"
            stroke="#0f766e"
            strokeWidth="1.75"
            strokeDasharray="4 2.5"
          />
        )}
        {activePath && (
          <path d={activePath} fill="none" stroke="#2563eb" strokeWidth="2.2" />
        )}

        {coords.map(({ x, yActive, yQueries, pt, qVal }, idx) => {
          const hitW = points.length > 1 ? plotW / points.length : plotW;
          const isHovered = hoveredIdx === idx;
          return (
            <g key={pt.key} onMouseEnter={() => setHoveredIdx(idx)} className="cursor-pointer">
              <rect
                x={Math.max(pad.left, x - hitW / 2)}
                y={pad.top}
                width={hitW}
                height={plotH}
                fill="transparent"
              >
                <title>
                  {pt.label}: {pt.value} active users, {qVal} queries
                </title>
              </rect>
              {isHovered && (
                <line
                  x1={x}
                  x2={x}
                  y1={pad.top}
                  y2={pad.top + plotH}
                  stroke="#cbd5e1"
                  strokeWidth="1"
                />
              )}
              <circle cx={x} cy={yQueries} r={isHovered ? 3.5 : 2} fill="#0f766e" />
              <circle cx={x} cy={yActive} r={isHovered ? 4 : 2.5} fill="#2563eb" />
              {shouldShowLabel(idx) && (
                <text x={x} y={h - 7} textAnchor="middle" fontSize="8.5" fill="#64748b">
                  {pt.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function RetentionCohortChart({ cohorts }: { cohorts: RetentionCohortPoint[] }) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const w = 420;
  const h = 168;
  const pad = { top: 20, right: 12, bottom: 26, left: 34 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;

  const yTicks = [0, 50, 100];
  const step = cohorts.length > 0 ? plotW / cohorts.length : plotW;
  const barW = Math.max(12, Math.min(34, step * 0.56));
  const current = hoveredIdx !== null ? cohorts[hoveredIdx] : cohorts[cohorts.length - 1];

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3.5">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <div className="min-w-0">
          <h4 className="font-display truncate text-xs font-bold text-slate-900">
            User Retention (Weekly Cohorts)
          </h4>
          <p className="truncate text-[11px] text-slate-500">
            % returning or active after signup (last 6 weeks)
          </p>
        </div>
        {current && (
          <div className="shrink-0 text-right text-[11px] tabular-nums">
            <span className="font-semibold text-emerald-700">{current.retentionRatePct}%</span>{' '}
            <span className="text-slate-500">
              ({current.retainedCount}/{current.registeredCount})
            </span>
          </div>
        )}
      </div>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        role="img"
        aria-label="User Retention Weekly Cohorts"
        className="h-40 w-full select-none"
        onMouseLeave={() => setHoveredIdx(null)}
      >
        {yTicks.map((tick) => {
          const y = pad.top + plotH - (tick / 100) * plotH;
          return (
            <g key={tick}>
              <line
                x1={pad.left}
                x2={w - pad.right}
                y1={y}
                y2={y}
                stroke="#e2e8f0"
                strokeWidth="1"
                strokeDasharray={tick === 0 ? undefined : '2 3'}
              />
              <text
                x={pad.left - 5}
                y={y + 3}
                textAnchor="end"
                fontSize="8.5"
                fill="#64748b"
                className="font-mono"
              >
                {tick}%
              </text>
            </g>
          );
        })}

        {cohorts.map((cohort, idx) => {
          const cx = pad.left + idx * step + step / 2;
          const barH =
            cohort.retentionRatePct > 0
              ? Math.max(3, (cohort.retentionRatePct / 100) * plotH)
              : 0;
          const y = pad.top + plotH - barH;
          const isHovered = hoveredIdx === idx;
          return (
            <g
              key={cohort.key}
              onMouseEnter={() => setHoveredIdx(idx)}
              className="cursor-pointer"
            >
              <rect
                x={pad.left + idx * step}
                y={pad.top}
                width={step}
                height={plotH}
                fill={isHovered ? '#f1f5f9' : 'transparent'}
              />
              <rect
                x={cx - barW / 2}
                y={pad.top}
                width={barW}
                height={plotH}
                rx="2"
                fill="#f1f5f9"
              />
              <rect
                x={cx - barW / 2}
                y={y}
                width={barW}
                height={barH}
                rx="2"
                fill={cohort.registeredCount === 0 ? '#cbd5e1' : '#059669'}
                fillOpacity={hoveredIdx === null || isHovered ? 0.88 : 0.5}
              >
                <title>
                  Week of {cohort.label}: {cohort.retentionRatePct}% ({cohort.retainedCount} of{' '}
                  {cohort.registeredCount} users retained)
                </title>
              </rect>
              {cohort.registeredCount > 0 && (
                <text
                  x={cx}
                  y={y - 5}
                  textAnchor="middle"
                  fontSize="8.5"
                  fill="#0f172a"
                  className="font-mono font-semibold"
                >
                  {cohort.retentionRatePct}%
                </text>
              )}
              <text x={cx} y={h - 7} textAnchor="middle" fontSize="8.5" fill="#64748b">
                {cohort.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

// -------------------- Main Admin Control Centre Panel --------------------

export function AdminAnalyticsPanel({
  currentUserEmail,
  onUsersChanged,
}: AdminAnalyticsPanelProps) {
  const [data, setData] = useState<AdminAnalyticsResponse | null>(null);
  const [regHealth, setRegHealth] = useState<AdminRegistrationHealthResponse | null>(null);
  const [cloudSnapshot, setCloudSnapshot] = useState<AdminFirestoreIdentitySnapshot | null>(null);
  const [reconciling, setReconciling] = useState(false);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Filters
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | UserAccountStatus>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [rangeDays, setRangeDays] = useState<(typeof RANGE_OPTIONS)[number]>(14);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchInput.trim()), 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [res, healthRes, firestoreSnap] = await Promise.all([
        fetchAdminAnalytics({
          search: debouncedSearch || undefined,
          status: statusFilter,
          from: fromDate || undefined,
          to: toDate || undefined,
          rangeDays,
        }),
        fetchAdminRegistrationHealthApi().catch(() => null),
        isFirebaseConfigured
          ? fetchAdminFirestoreIdentitySnapshot().catch(() => null)
          : Promise.resolve(null),
      ]);
      setData(res);
      if (healthRes) setRegHealth(healthRes);
      setCloudSnapshot(firestoreSnap);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load user analytics.');
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, statusFilter, fromDate, toDate, rangeDays]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  const handleReconcileIdentities = async () => {
    setReconciling(true);
    setError('');
    setNotice('');
    try {
      const res = await reconcileAdminIdentitiesApi();
      setRegHealth(res.snapshot);
      const totalFixed =
        res.repairedProfiles +
        res.reconciledAdminProfiles +
        res.purgedVerificationTokens +
        res.purgedResetTokens;
      setNotice(
        totalFixed > 0
          ? `Consistency check completed: repaired ${res.repairedProfiles} profile(s), reconciled ${res.reconciledAdminProfiles} admin record(s), removed ${res.purgedVerificationTokens + res.purgedResetTokens} stale token(s).`
          : 'Consistency check completed: all persisted identities, emails, and tokens are healthy.'
      );
      await loadAnalytics();
      onUsersChanged?.();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not run identity consistency reconciliation.'
      );
    } finally {
      setReconciling(false);
    }
  };

  const handleExportCsv = async () => {
    setExporting(true);
    setError('');
    setNotice('');
    try {
      await downloadAdminAnalyticsCsv({
        search: debouncedSearch || undefined,
        status: statusFilter,
        from: fromDate || undefined,
        to: toDate || undefined,
      });
      setNotice('Exported formula-safe user analytics CSV.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'CSV export failed.');
    } finally {
      setExporting(false);
    }
  };

  const handleRoleChange = async (user: AdminUserRecord, nextRole: EnterpriseRole) => {
    if (user.role === nextRole) return;
    setBusyUserId(user.id);
    setError('');
    setNotice('');
    try {
      await updateUserRoleApi(user.id, nextRole);
      setNotice(`Updated role for ${user.email} to ${nextRole}.`);
      await loadAnalytics();
      onUsersChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update role.');
    } finally {
      setBusyUserId(null);
    }
  };

  const handleToggleStatus = async (user: AdminUserRecord) => {
    const nextStatus = user.status === 'suspended' ? 'active' : 'suspended';
    setBusyUserId(user.id);
    setError('');
    setNotice('');
    try {
      await updateAdminUserStatus(user.id, nextStatus);
      setNotice(
        nextStatus === 'suspended'
          ? `Suspended ${user.email} and revoked active sessions.`
          : `Reactivated ${user.email}.`
      );
      await loadAnalytics();
      onUsersChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update account status.');
    } finally {
      setBusyUserId(null);
    }
  };

  const handleDeleteUser = async (user: AdminUserRecord) => {
    setBusyUserId(user.id);
    setError('');
    setNotice('');
    try {
      await deleteAdminUser(user.id);
      setConfirmDeleteId(null);
      setNotice(`Removed user account ${user.email} (${user.id}).`);
      await loadAnalytics();
      onUsersChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete user.');
    } finally {
      setBusyUserId(null);
    }
  };

  const hasActiveFilters = Boolean(
    searchInput.trim() || statusFilter !== 'all' || fromDate || toDate
  );

  const clearFilters = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setStatusFilter('all');
    setFromDate('');
    setToDate('');
  };

  const kpiCards = useMemo(() => {
    if (!data) return [];
    const k = data.summary.kpis;
    return [
      { label: 'Total Registered Users', value: k.totalRegisteredUsers, tone: 'text-slate-900' },
      { label: 'New Today', value: k.newRegistrationsToday, tone: 'text-[#1d4ed8]' },
      { label: 'New This Week', value: k.newRegistrationsThisWeek, tone: 'text-[#1d4ed8]' },
      { label: 'New This Month', value: k.newRegistrationsThisMonth, tone: 'text-[#1d4ed8]' },
      { label: 'Daily Active (DAU)', value: k.dailyActiveUsers, tone: 'text-emerald-700' },
      { label: 'Weekly Active (WAU)', value: k.weeklyActiveUsers, tone: 'text-emerald-700' },
      { label: 'Monthly Active (MAU)', value: k.monthlyActiveUsers, tone: 'text-emerald-700' },
      { label: 'Returning Users', value: k.returningUsers, tone: 'text-slate-900' },
      { label: 'Inactive Accounts', value: k.inactiveAccounts, tone: 'text-amber-700' },
    ];
  }, [data]);

  return (
    <div className="space-y-5">
      {/* Header & Global Controls */}
      <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <h3 className="font-display text-base font-bold text-slate-900">
            Admin Control Centre &amp; User Analytics
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Persistent backend metrics — repeated logins are never counted as new registrations.
          </p>
          {data && (
            <p className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
              Active sessions: {data.activeSessionsCount} · Email:{' '}
              {data.emailDeliveryConfigured ? 'Live (Resend)' : 'Local Preview'} · Storage:{' '}
              {data.encryptionAtRestEnabled ? 'AES-256-GCM' : 'Atomic JSON'}
            </p>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-nowrap">
          {/* Range selector */}
          <div
            role="group"
            aria-label="Chart day range"
            className="inline-flex overflow-hidden rounded-lg border border-slate-200 bg-white"
          >
            {RANGE_OPTIONS.map((days) => (
              <button
                key={days}
                type="button"
                onClick={() => setRangeDays(days)}
                className={`px-2.5 py-1.5 text-[11px] font-semibold tabular-nums transition-colors ${
                  rangeDays === days
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                {days}d
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadAnalytics()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            disabled={exporting || loading}
            onClick={() => void handleExportCsv()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563eb] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#1d4ed8] disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{exporting ? 'Exporting...' : 'Export CSV'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800"
        >
          {error}
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-medium text-emerald-900"
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice('')}
            aria-label="Dismiss message"
            className="text-emerald-700 hover:text-emerald-950"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {!data && loading ? (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-10 text-center text-xs text-slate-500">
          Loading administrator analytics...
        </div>
      ) : data ? (
        <>
          {/* 9 Required KPIs in clean hairline grid */}
          <section aria-label="Key User Analytics Metrics">
            <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-slate-200 bg-slate-200 sm:grid-cols-3 lg:grid-cols-9">
              {kpiCards.map((item) => (
                <div key={item.label} className="bg-white px-3 py-3">
                  <div className={`font-display text-xl font-extrabold tabular-nums ${item.tone}`}>
                    {item.value.toLocaleString()}
                  </div>
                  <div className="mt-0.5 text-[11px] leading-tight font-medium text-slate-600">
                    {item.label}
                  </div>
                </div>
              ))}
            </div>

            {/* Platform Activity Totals strip */}
            <div className="mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-1.5 rounded-lg border border-slate-200 bg-slate-50/80 px-3.5 py-2 text-[11px] text-slate-600 tabular-nums">
              <span>
                Verified: <strong className="text-slate-900">{data.summary.kpis.verifiedUsers}</strong>
              </span>
              <span>
                Pending:{' '}
                <strong className="text-amber-700">
                  {data.summary.kpis.pendingVerificationUsers}
                </strong>
              </span>
              <span>
                Suspended:{' '}
                <strong className="text-red-700">{data.summary.kpis.suspendedUsers}</strong>
              </span>
              <span className="text-slate-300" aria-hidden="true">
                |
              </span>
              <span>
                Total Sessions:{' '}
                <strong className="text-slate-900">
                  {data.summary.kpis.totalSessions.toLocaleString()}
                </strong>
              </span>
              <span>
                Total Conversations:{' '}
                <strong className="text-slate-900">
                  {data.summary.kpis.totalConversations.toLocaleString()}
                </strong>
              </span>
              <span>
                Total Queries:{' '}
                <strong className="text-slate-900">
                  {data.summary.kpis.totalQueries.toLocaleString()}
                </strong>
              </span>
              <span>
                Automation Runs:{' '}
                <strong className="text-slate-900">
                  {data.summary.kpis.totalAutomationExecutions.toLocaleString()}
                </strong>
              </span>
            </div>
          </section>

          {/* Registration & Database Persistence Integrity Monitoring (Admin-Only, Non-Sensitive) */}
          {regHealth && (
            <section
              aria-label="Registration and Database Persistence Monitoring"
              data-testid="admin-registration-health-panel"
              className="overflow-hidden rounded-xl border border-slate-200 bg-white"
            >
              <div className="flex flex-col gap-2.5 border-b border-slate-200 bg-slate-50/80 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Database className="h-4 w-4 text-[#1d4ed8]" aria-hidden="true" />
                    <h4 className="font-display text-xs font-bold tracking-wider text-slate-900 uppercase">
                      Registration &amp; Database Persistence Integrity
                    </h4>
                    <span
                      className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                        regHealth.firebaseConfigured
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          : 'border-amber-200 bg-amber-50 text-amber-800'
                      }`}
                    >
                      {regHealth.firebaseConfigured
                        ? `Cloud Firestore + Local Store (${getFirestoreConnectionHealth()})`
                        : 'Local Store Only'}
                    </span>
                  </div>
                  <p className="mt-0.5 font-mono text-[10.5px] text-slate-500 tabular-nums">
                    {regHealth.firebaseProjectId ? `Project: ${regHealth.firebaseProjectId} · ` : ''}
                    {regHealth.storage.encryptionAtRest ? 'AES-256-GCM' : 'Atomic fsync JSON'} ·{' '}
                    Checksum:{' '}
                    {regHealth.storage.integrityChecksumSha256
                      ? regHealth.storage.integrityChecksumSha256.slice(0, 12)
                      : '—'}
                    {regHealth.storage.lastPersistedAt
                      ? ` · Last write: ${formatDateTime(regHealth.storage.lastPersistedAt)}`
                      : ''}
                  </p>
                </div>

                <button
                  type="button"
                  data-testid="reconcile-identities-btn"
                  disabled={reconciling || loading}
                  onClick={() => void handleReconcileIdentities()}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-100 disabled:opacity-50"
                >
                  <ShieldCheck
                    className={`h-3.5 w-3.5 text-[#1d4ed8] ${reconciling ? 'animate-pulse' : ''}`}
                    aria-hidden="true"
                  />
                  <span>
                    {reconciling ? 'Checking...' : 'Run Consistency Check & Reconcile'}
                  </span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-px border-b border-slate-200 bg-slate-200 sm:grid-cols-4 lg:grid-cols-8">
                {[
                  {
                    label: 'Persisted Users',
                    value: regHealth.totalRegisteredUsers,
                    tone: 'text-slate-900',
                  },
                  {
                    label: 'Successful Signups',
                    value: regHealth.counters.successfulRegistrations,
                    tone: 'text-emerald-700',
                  },
                  {
                    label: 'Failed Signups',
                    value: regHealth.counters.failedRegistrations,
                    tone:
                      regHealth.counters.failedRegistrations > 0
                        ? 'text-amber-700'
                        : 'text-slate-900',
                  },
                  {
                    label: 'Auth/DB Sync Fails',
                    value: regHealth.counters.authDbSyncFailures,
                    tone:
                      regHealth.counters.authDbSyncFailures > 0
                        ? 'text-red-700'
                        : 'text-slate-900',
                  },
                  {
                    label: 'Duplicates Blocked',
                    value: regHealth.counters.duplicateAttempts,
                    tone: 'text-slate-900',
                  },
                  {
                    label: 'Incomplete Profiles',
                    value: regHealth.consistency.missingOrIncompleteProfiles,
                    tone:
                      regHealth.consistency.missingOrIncompleteProfiles > 0
                        ? 'text-red-700'
                        : 'text-emerald-700',
                  },
                  {
                    label: 'DB Write Failures',
                    value: regHealth.counters.dbWriteFailures,
                    tone:
                      regHealth.counters.dbWriteFailures > 0
                        ? 'text-red-700'
                        : 'text-emerald-700',
                  },
                  {
                    label: 'Recovered / Linked',
                    value: regHealth.counters.recoveredIdentities,
                    tone: 'text-[#1d4ed8]',
                  },
                ].map((metric) => (
                  <div key={metric.label} className="bg-white px-3 py-2.5">
                    <div
                      className={`font-display text-lg font-extrabold tabular-nums ${metric.tone}`}
                    >
                      {metric.value.toLocaleString()}
                    </div>
                    <div className="mt-0.5 text-[10.5px] leading-tight font-medium text-slate-600">
                      {metric.label}
                    </div>
                  </div>
                ))}
              </div>

              <div className="space-y-3 p-3.5">
                {cloudSnapshot && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-200 bg-sky-50/70 px-3 py-2 text-[11px] text-sky-950 tabular-nums">
                    <span className="font-semibold">
                      Cloud Firestore Live Snapshot:{' '}
                      <span className="font-mono">{cloudSnapshot.totalPersistedUsers}</span>{' '}
                      persisted user profile(s)
                    </span>
                    <span className="font-mono text-[10.5px] text-sky-800">
                      Registered: {cloudSnapshot.eventCounts.registered} · Reconciled:{' '}
                      {cloudSnapshot.eventCounts.reconciled} · Write fails:{' '}
                      {cloudSnapshot.eventCounts.profileWriteFailed} · Sync mismatches:{' '}
                      {cloudSnapshot.eventCounts.syncMismatch}
                    </span>
                  </div>
                )}

                <div
                  className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-[11.5px] ${
                    regHealth.consistency.healthy
                      ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
                      : 'border-amber-200 bg-amber-50/80 text-amber-950'
                  }`}
                >
                  {regHealth.consistency.healthy ? (
                    <CheckCircle2
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700"
                      aria-hidden="true"
                    />
                  ) : (
                    <AlertTriangle
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700"
                      aria-hidden="true"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold">
                      {regHealth.consistency.healthy
                        ? `Identity consistency verified (${regHealth.consistency.totalUsersScanned} user record(s) scanned, 0 anomalies)`
                        : `${regHealth.consistency.issues.length} identity hygiene item(s) detected`}
                    </div>
                    <div className="mt-0.5 font-mono text-[10.5px] opacity-80 tabular-nums">
                      Cloud-linked: {regHealth.cloudLinkedUsers} · Local-only:{' '}
                      {regHealth.localOnlyUsers} · Idempotent replays:{' '}
                      {regHealth.counters.idempotentReplays} · Write retries:{' '}
                      {regHealth.counters.transientWriteRetries} · Orphaned sessions:{' '}
                      {regHealth.consistency.orphanedSessions}
                    </div>
                    {regHealth.consistency.issues.length > 0 && (
                      <ul className="mt-1.5 space-y-1 text-[11px]">
                        {regHealth.consistency.issues.slice(0, 8).map((iss, idx) => (
                          <li key={`${iss.code}-${iss.referenceId}-${idx}`} className="font-mono">
                            [{iss.severity.toUpperCase()}] {iss.code} ({iss.referenceId}):{' '}
                            {iss.detail}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>

                {regHealth.recentEvents.length > 0 && (
                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                    <table className="w-full min-w-[600px] border-collapse text-left text-[11px]">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-semibold tracking-wide text-slate-500 uppercase">
                          <th className="px-2.5 py-1.5">Timestamp</th>
                          <th className="px-2.5 py-1.5">Event</th>
                          <th className="px-2.5 py-1.5">Account (Masked)</th>
                          <th className="px-2.5 py-1.5">Provider</th>
                          <th className="px-2.5 py-1.5">Detail</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {regHealth.recentEvents.slice(0, 10).map((ev) => (
                          <tr key={ev.id} className="hover:bg-slate-50/70">
                            <td className="px-2.5 py-1.5 font-mono text-[10px] whitespace-nowrap text-slate-500 tabular-nums">
                              {formatDateTime(ev.timestamp)}
                            </td>
                            <td className="px-2.5 py-1.5 font-mono text-[10px] font-semibold whitespace-nowrap text-slate-800">
                              {ev.eventType}
                            </td>
                            <td className="px-2.5 py-1.5 font-mono text-[10.5px] whitespace-nowrap text-slate-600">
                              {ev.emailMasked}
                            </td>
                            <td className="px-2.5 py-1.5 text-[10.5px] capitalize text-slate-600">
                              {ev.authProvider}
                            </td>
                            <td className="max-w-[280px] truncate px-2.5 py-1.5 text-[10.5px] text-slate-600" title={ev.detail}>
                              {ev.detail}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* 6 Visual Analytics Charts */}
          <section aria-label="Growth, Engagement and Retention Charts" className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
            <BarSeriesChart
              title="Daily Registration Trends"
              subtitle={`New unique user accounts per UTC day (last ${data.summary.rangeDays} days)`}
              points={data.summary.charts.dailyRegistrations}
              color="#2563eb"
              unitLabel="signups"
            />
            <GrowthComboChart
              title="Weekly User Growth"
              subtitle="Bars: new signups per week · Line: cumulative accounts (8 weeks)"
              points={data.summary.charts.weeklyUserGrowth}
            />
            <GrowthComboChart
              title="Monthly User Growth"
              subtitle="Bars: new signups per month · Line: cumulative accounts (6 months)"
              points={data.summary.charts.monthlyUserGrowth}
            />
            <BarSeriesChart
              title="Daily Query Volume"
              subtitle={`Total AI prompts submitted per UTC day (last ${data.summary.rangeDays} days)`}
              points={data.summary.charts.dailyQueryVolume}
              color="#0f766e"
              unitLabel="queries"
            />
            <DualLineEngagementChart
              title="User Engagement Trends"
              subtitle="Solid blue: unique active users · Dashed teal: AI queries"
              points={data.summary.charts.userEngagementTrends}
            />
            <RetentionCohortChart cohorts={data.summary.charts.userRetention} />
          </section>

          {/* Registered Users & Activity Table */}
          <section
            aria-label="Registered Users and Activity Tracking"
            className="overflow-hidden rounded-xl border border-slate-200 bg-white"
          >
            <div className="flex flex-col gap-3 border-b border-slate-200 bg-slate-50/80 px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-[#1d4ed8]" aria-hidden="true" />
                <h4 className="font-display text-xs font-bold uppercase tracking-wider text-slate-900">
                  Registered Users &amp; Activity ({data.users.length} of{' '}
                  {data.totalUnfilteredUsers})
                </h4>
              </div>

              {/* Search, Status & Date Range Filters */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[190px] flex-1 sm:flex-initial">
                  <Search
                    className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="Search name, email, or ID..."
                    aria-label="Search registered users"
                    className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#2563eb] focus:outline-none"
                  />
                </div>

                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as 'all' | UserAccountStatus)}
                  aria-label="Filter by account status"
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-[#2563eb] focus:outline-none"
                >
                  <option value="all">All statuses</option>
                  <option value="active">Active</option>
                  <option value="pending_verification">Pending verification</option>
                  <option value="suspended">Suspended</option>
                </select>

                <label className="inline-flex items-center gap-1 text-[11px] text-slate-600">
                  <span>From</span>
                  <input
                    type="date"
                    value={fromDate}
                    onChange={(e) => setFromDate(e.target.value)}
                    aria-label="Registered from date"
                    className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-800 focus:border-[#2563eb] focus:outline-none"
                  />
                </label>

                <label className="inline-flex items-center gap-1 text-[11px] text-slate-600">
                  <span>To</span>
                  <input
                    type="date"
                    value={toDate}
                    onChange={(e) => setToDate(e.target.value)}
                    aria-label="Registered to date"
                    className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-800 focus:border-[#2563eb] focus:outline-none"
                  />
                </label>

                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] border-collapse text-left text-[11.5px]">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/50 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    <th className="px-2.5 py-2">User ID</th>
                    <th className="px-2.5 py-2">User</th>
                    <th className="px-2 py-2">Role</th>
                    <th className="px-2 py-2">Status</th>
                    <th className="px-2 py-2">Registered</th>
                    <th className="px-2 py-2">Last Login</th>
                    <th className="px-2 py-2">Last Active</th>
                    <th className="px-1.5 py-2 text-right">Sess.</th>
                    <th className="px-1.5 py-2 text-right">Chats</th>
                    <th className="px-1.5 py-2 text-right">Queries</th>
                    <th className="px-1.5 py-2 text-right">Auto.</th>
                    <th className="px-2.5 py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.users.length === 0 ? (
                    <tr>
                      <td colSpan={12} className="px-4 py-8 text-center text-xs text-slate-500">
                        {hasActiveFilters
                          ? 'No user accounts match the active filters.'
                          : 'No registered users found yet.'}
                      </td>
                    </tr>
                  ) : (
                    data.users.map((u) => {
                      const isSelf =
                        Boolean(currentUserEmail) &&
                        u.email.toLowerCase() === currentUserEmail?.toLowerCase();
                      const isBusy = busyUserId === u.id;
                      const confirmingDelete = confirmDeleteId === u.id;
                      return (
                        <tr key={u.id} className="hover:bg-slate-50/70">
                          <td className="px-2.5 py-2 font-mono text-[10.5px] whitespace-nowrap text-slate-500">
                            {u.id}
                          </td>
                          <td className="px-2.5 py-2 max-w-[175px]">
                            <div className="truncate font-semibold text-slate-900">
                              {u.displayName}
                              {isSelf && (
                                <span className="ml-1 text-[10px] font-medium text-[#1d4ed8]">
                                  (you)
                                </span>
                              )}
                            </div>
                            <div className="truncate font-mono text-[10.5px] text-slate-500" title={u.email}>
                              {u.email}
                            </div>
                          </td>
                          <td className="px-2 py-2">
                            <select
                              value={u.role}
                              disabled={isBusy}
                              aria-label={`Role for ${u.email}`}
                              onChange={(e) =>
                                void handleRoleChange(u, e.target.value as EnterpriseRole)
                              }
                              className="rounded-md border border-slate-200 bg-white px-1.5 py-1 text-[10.5px] font-medium capitalize text-slate-800 focus:border-[#2563eb] focus:outline-none disabled:opacity-50"
                            >
                              {ROLE_OPTIONS.map((roleOpt) => (
                                <option key={roleOpt} value={roleOpt}>
                                  {roleOpt}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="px-2 py-2 whitespace-nowrap">
                            <div className={`text-[10.5px] ${statusTextClass(u.status)}`}>
                              {formatStatusLabel(u.status)}
                            </div>
                            <div className="text-[9.5px] text-slate-400">
                              {u.emailVerified ? 'Verified' : 'Unverified'}
                            </div>
                          </td>
                          <td className="px-2 py-2 whitespace-nowrap text-[10.5px] text-slate-600 tabular-nums">
                            {formatDateOnly(u.createdAt)}
                          </td>
                          <td className="px-2 py-2 whitespace-nowrap text-[10.5px] text-slate-600 tabular-nums">
                            {formatDateTime(u.lastLoginAt)}
                          </td>
                          <td className="px-2 py-2 whitespace-nowrap text-[10.5px] text-slate-600 tabular-nums">
                            {formatDateTime(u.lastActiveAt)}
                          </td>
                          <td className="px-1.5 py-2 text-right font-mono text-[10.5px] text-slate-800 tabular-nums">
                            {u.totalSessions}
                          </td>
                          <td className="px-1.5 py-2 text-right font-mono text-[10.5px] text-slate-800 tabular-nums">
                            {u.totalConversations}
                          </td>
                          <td className="px-1.5 py-2 text-right font-mono text-[10.5px] text-slate-800 tabular-nums">
                            {u.totalQueries}
                          </td>
                          <td className="px-1.5 py-2 text-right font-mono text-[10.5px] text-slate-800 tabular-nums">
                            {u.automationExecutions}
                          </td>
                          <td className="px-2.5 py-2 text-right whitespace-nowrap">
                            {confirmingDelete ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleDeleteUser(u)}
                                  className="rounded-md bg-red-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleToggleStatus(u)}
                                  title={
                                    u.status === 'suspended'
                                      ? 'Reactivate account'
                                      : 'Suspend account'
                                  }
                                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                                    u.status === 'suspended'
                                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                      : 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                                  }`}
                                >
                                  {u.status === 'suspended' ? (
                                    <>
                                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                                      <span>Activate</span>
                                    </>
                                  ) : (
                                    <>
                                      <Ban className="h-3 w-3" aria-hidden="true" />
                                      <span>Suspend</span>
                                    </>
                                  )}
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => setConfirmDeleteId(u.id)}
                                  aria-label={`Delete ${u.email}`}
                                  title="Delete account permanently"
                                  className="inline-flex items-center rounded-md border border-red-200 bg-white p-1 text-red-600 transition-colors hover:bg-red-50 disabled:opacity-50"
                                >
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}
