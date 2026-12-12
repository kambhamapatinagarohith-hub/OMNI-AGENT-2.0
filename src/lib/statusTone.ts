/**
 * Semantic status & notification visual tokens for OMNI AGENT 2.0.
 *
 * Implements five distinct enterprise-grade treatments (info, warning, error,
 * success, processing) aligned to the Midnight Indigo / Electric Blue /
 * Soft Violet / Cool White / Premium Slate Grey colour system with full
 * Light and Dark Mode parity.
 */

export type SemanticStatusTone = 'info' | 'warning' | 'error' | 'success' | 'processing';

export interface StatusToneClasses {
  tone: SemanticStatusTone;
  label: string;
  ariaRole: 'alert' | 'status';
  banner: string;
  card: string;
  iconTile: string;
  iconColor: string;
  heading: string;
  body: string;
  primaryButton: string;
  secondaryButton: string;
  refText: string;
}

/**
 * Authoritative OMNI AGENT 2.0 colour grading constants (WCAG 2.1 AA validated).
 */
export const OMNI_PALETTE = {
  midnightIndigo: '#141b3a',
  midnightIndigoMid: '#1e295b',
  indigoBridge: '#2f3fa0',
  electricBlue: '#2563eb',
  electricBlueDeep: '#1d4ed8',
  softViolet: '#6366f1',
  coolWhiteCanvas: '#f4f6fc',
  coolWhiteTop: '#f8faff',
  coolWhiteAiCard: '#fbfcff',
  coolWhiteBorder: '#dde4f2',
  slateHeading: '#141b3a',
  slateBody: '#2b364f',
  slateMuted: '#52607a',
  errorSurface: '#fff5f6',
  errorBorder: '#fecdd3',
  errorHeading: '#881337',
  errorBody: '#4c1d2c',
  errorPrimaryBg: '#be123c',
  errorPrimaryHover: '#9f1239',
  darkCanvas: '#060b1b',
  darkSurface: '#0c152e',
  darkAiCard: '#0e1836',
  darkUserBubbleStart: '#273578',
  darkUserBubbleEnd: '#2563eb',
  darkTextPrimary: '#f1f5f9',
  darkTextSecondary: '#cbd5e1',
  darkErrorSurface: '#240f19',
  darkErrorHeading: '#ffe4e6',
  darkErrorBody: '#fecdd3',
} as const;

export const STATUS_TONE_STYLES: Record<SemanticStatusTone, StatusToneClasses> = {
  info: {
    tone: 'info',
    label: 'Information',
    ariaRole: 'status',
    banner:
      'border-[#c7d9fc] bg-gradient-to-r from-[#f0f5ff] via-[#eef4ff] to-[#f4f2ff] text-[#172554] dark:border-[#2a4a8a] dark:from-[#0c1a3a] dark:via-[#0e1f45] dark:to-[#121c42] dark:text-sky-100',
    card:
      'border-[#c7d9fc] bg-gradient-to-br from-[#f4f8ff] to-[#eef3ff] text-[#1e293b] shadow-[0_6px_20px_-12px_rgba(37,99,235,0.18)] dark:border-[#2a4a8a] dark:from-[#0d1b3a] dark:to-[#102046] dark:text-slate-100',
    iconTile:
      'bg-[#dbeafe]/90 text-[#1d4ed8] ring-1 ring-[#bfdbfe] dark:bg-sky-500/15 dark:text-sky-300 dark:ring-sky-400/25',
    iconColor: 'text-[#2563eb] dark:text-sky-400',
    heading: 'text-[#172554] dark:text-sky-100',
    body: 'text-[#2b3b5e] dark:text-slate-200',
    primaryButton:
      'bg-[#2563eb] text-white shadow-xs hover:bg-[#1d4ed8] focus-visible:outline-[#2563eb] dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400',
    secondaryButton:
      'border-[#bfdbfe] bg-white/90 text-[#1e3a8a] hover:bg-white hover:border-[#93c5fd] focus-visible:outline-[#2563eb] dark:border-[#2a4a8a] dark:bg-[#0a152e] dark:text-sky-200 dark:hover:bg-[#122652]',
    refText: 'text-[#52607a] dark:text-slate-400',
  },
  warning: {
    tone: 'warning',
    label: 'Notice',
    ariaRole: 'status',
    banner:
      'border-[#fcd34d]/75 bg-gradient-to-r from-[#fffbeb] via-[#fef9e3] to-[#fffbeb] text-[#78350f] dark:border-amber-500/35 dark:from-[#211706] dark:via-[#291d08] dark:to-[#1e1506] dark:text-amber-100',
    card:
      'border-[#fde68a] bg-gradient-to-br from-[#fffdf4] to-[#fef7db] text-[#451a03] shadow-[0_6px_20px_-12px_rgba(180,83,9,0.16)] dark:border-amber-500/35 dark:from-[#221807] dark:to-[#1b1306] dark:text-amber-100',
    iconTile:
      'bg-[#fef3c7] text-[#b45309] ring-1 ring-[#fde68a] dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-400/25',
    iconColor: 'text-[#b45309] dark:text-amber-400',
    heading: 'text-[#78350f] dark:text-amber-100',
    body: 'text-[#61340f] dark:text-amber-200/90',
    primaryButton:
      'bg-[#b45309] text-white shadow-xs hover:bg-[#92400e] focus-visible:outline-[#b45309] dark:bg-amber-400 dark:text-slate-950 dark:hover:bg-amber-300',
    secondaryButton:
      'border-[#fcd34d]/80 bg-white/90 text-[#78350f] hover:bg-white hover:border-[#f59e0b] focus-visible:outline-[#b45309] dark:border-amber-500/40 dark:bg-[#140e04] dark:text-amber-200 dark:hover:bg-amber-950/60',
    refText: 'text-[#8c5a2b] dark:text-amber-300/75',
  },
  error: {
    tone: 'error',
    label: 'Error',
    ariaRole: 'alert',
    banner:
      'border-[#fecdd3] bg-gradient-to-r from-[#fff5f6] via-[#ffeff1] to-[#fff5f6] text-[#881337] dark:border-rose-500/35 dark:from-[#240e18] dark:via-[#2b111d] dark:to-[#200c15] dark:text-rose-100',
    card:
      'border-[#fecdd3] bg-gradient-to-br from-[#fff7f8] via-[#fff2f4] to-[#ffecef] text-[#4c1d2c] shadow-[0_8px_24px_-14px_rgba(190,18,60,0.22)] dark:border-rose-500/35 dark:from-[#26101a] dark:via-[#220d17] dark:to-[#1b0a12] dark:text-rose-100',
    iconTile:
      'bg-[#ffe4e6] text-[#be123c] ring-1 ring-[#fecdd3] dark:bg-rose-500/18 dark:text-rose-300 dark:ring-rose-400/30',
    iconColor: 'text-[#be123c] dark:text-rose-400',
    heading: 'text-[#881337] dark:text-rose-50',
    body: 'text-[#4c1d2c] dark:text-rose-200/90',
    primaryButton:
      'bg-gradient-to-r from-[#be123c] to-[#e11d48] text-white shadow-[0_4px_14px_-6px_rgba(190,18,60,0.55)] hover:from-[#9f1239] hover:to-[#be123c] active:scale-[0.98] focus-visible:outline-[#be123c] dark:from-rose-600 dark:to-rose-500 dark:hover:from-rose-500 dark:hover:to-rose-400',
    secondaryButton:
      'border-[#fecdd3] bg-white/90 text-[#881337] hover:bg-[#fff1f2] hover:border-[#fda4af] active:scale-[0.98] focus-visible:outline-[#be123c] dark:border-rose-400/30 dark:bg-rose-950/50 dark:text-rose-200 dark:hover:bg-rose-900/55',
    refText: 'text-[#8d5262] dark:text-rose-300/70',
  },
  success: {
    tone: 'success',
    label: 'Completed',
    ariaRole: 'status',
    banner:
      'border-[#a7f3d0] bg-gradient-to-r from-[#ecfdf5] via-[#f0fdf8] to-[#ecfdf5] text-[#064e3b] dark:border-emerald-500/35 dark:from-[#071f18] dark:via-[#09271e] dark:to-[#061c16] dark:text-emerald-100',
    card:
      'border-[#a7f3d0] bg-gradient-to-br from-[#f2fdf8] to-[#e6faef] text-[#064e3b] shadow-[0_6px_20px_-12px_rgba(4,120,87,0.16)] dark:border-emerald-500/35 dark:from-[#08221b] dark:to-[#061a15] dark:text-emerald-100',
    iconTile:
      'bg-[#d1fae5] text-[#047857] ring-1 ring-[#a7f3d0] dark:bg-emerald-500/18 dark:text-emerald-300 dark:ring-emerald-400/25',
    iconColor: 'text-[#047857] dark:text-emerald-400',
    heading: 'text-[#064e3b] dark:text-emerald-50',
    body: 'text-[#0f513e] dark:text-emerald-200/90',
    primaryButton:
      'bg-[#047857] text-white shadow-xs hover:bg-[#065f46] focus-visible:outline-[#047857] dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400',
    secondaryButton:
      'border-[#a7f3d0] bg-white/90 text-[#065f46] hover:bg-white hover:border-[#6ee7b7] focus-visible:outline-[#047857] dark:border-emerald-500/40 dark:bg-emerald-950/50 dark:text-emerald-200 dark:hover:bg-emerald-900/55',
    refText: 'text-[#3c6e5f] dark:text-emerald-300/75',
  },
  processing: {
    tone: 'processing',
    label: 'Processing',
    ariaRole: 'status',
    banner:
      'border-[#d5d0fe] bg-gradient-to-r from-[#f3f2ff] via-[#eef2ff] to-[#eff6ff] text-[#2e1065] dark:border-indigo-400/35 dark:from-[#121636] dark:via-[#141a40] dark:to-[#0f1c3d] dark:text-indigo-100',
    card:
      'border-[#d8d5fe] bg-gradient-to-br from-[#f6f5ff] via-[#f1f4ff] to-[#eef5ff] text-[#1e1b4b] shadow-[0_6px_20px_-12px_rgba(79,70,229,0.18)] dark:border-indigo-400/35 dark:from-[#121738] dark:via-[#11193b] dark:to-[#0f1b3d] dark:text-indigo-100',
    iconTile:
      'bg-[#e6e3ff] text-[#4338ca] ring-1 ring-[#c7d2fe] dark:bg-indigo-500/20 dark:text-indigo-300 dark:ring-indigo-400/30',
    iconColor: 'text-[#4f46e5] dark:text-indigo-300',
    heading: 'text-[#1e1b4b] dark:text-indigo-50',
    body: 'text-[#37306b] dark:text-indigo-200/90',
    primaryButton:
      'bg-gradient-to-r from-[#3730a3] to-[#2563eb] text-white shadow-xs hover:from-[#312e81] hover:to-[#1d4ed8] focus-visible:outline-[#4f46e5]',
    secondaryButton:
      'border-[#c7d2fe] bg-white/90 text-[#312e81] hover:bg-white hover:border-[#a5b4fc] focus-visible:outline-[#4f46e5] dark:border-indigo-400/35 dark:bg-[#0d1430] dark:text-indigo-200 dark:hover:bg-[#17214a]',
    refText: 'text-[#5b5d8a] dark:text-indigo-300/75',
  },
};

export function getStatusToneClasses(tone: SemanticStatusTone): StatusToneClasses {
  return STATUS_TONE_STYLES[tone] ?? STATUS_TONE_STYLES.info;
}

/**
 * Classifies an error description into a calm, clear, enterprise heading
 * so error cards immediately orient the user without sounding alarming.
 */
export function classifyErrorHeading(message: string): {
  heading: string;
  category: 'offline' | 'rate_limit' | 'timeout' | 'auth' | 'validation' | 'service';
} {
  const normalized = String(message || '').trim().toLowerCase();
  if (!normalized) {
    return { heading: 'Unable to complete request', category: 'service' };
  }
  if (/(offline|internet|network|connection|disconnect|reach the server|failed to fetch)/i.test(normalized)) {
    return { heading: 'Connection interrupted', category: 'offline' };
  }
  if (/(rate limit|too many requests|quota|busy right now|429|capacity)/i.test(normalized)) {
    return { heading: 'High demand — temporary pause', category: 'rate_limit' };
  }
  if (/(timed out|timeout|took too long|deadline|aborted)/i.test(normalized)) {
    return { heading: 'Request timed out', category: 'timeout' };
  }
  if (/(sign in|session|expired|unauthorized|permission|forbidden|access denied|401|403)/i.test(normalized)) {
    return { heading: 'Authentication required', category: 'auth' };
  }
  if (/(too long|invalid|unsupported|empty|missing|file format|characters)/i.test(normalized)) {
    return { heading: 'Input needs adjustment', category: 'validation' };
  }
  return { heading: 'Unable to complete request', category: 'service' };
}
