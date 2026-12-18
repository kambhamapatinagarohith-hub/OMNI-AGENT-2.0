import { ShieldCheck, Sparkles, Workflow, Database, Layers, X } from 'lucide-react';
import { OFFICIAL_BRANDING, PRIVACY_GOVERNANCE_POINTS } from '../lib/branding';
import { OmniAgentLogo } from './OmniAgentLogo';

interface AboutOmniAgentModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const CAPABILITY_HIGHLIGHTS = [
  {
    icon: Sparkles,
    title: 'Personalised AI Workspace',
    description: 'Contextual chat experience with adaptive response quality and private per-account history.',
  },
  {
    icon: Layers,
    title: 'Multi-Agent Intelligence',
    description: 'Specialised orchestration across enterprise ERP, CRM, technical troubleshooting, and research.',
  },
  {
    icon: Workflow,
    title: 'Autonomous Workflows',
    description: 'Multi-step planning, scheduled background tasks, and human-in-the-loop approval gates.',
  },
  {
    icon: Database,
    title: 'Enterprise Knowledge & RAG',
    description: 'Structured retrieval across uploaded documents including PDF, DOCX, XLSX, CSV, PPTX, and TXT.',
  },
];

export function AboutOmniAgentModal({ isOpen, onClose }: AboutOmniAgentModalProps) {
  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`About ${OFFICIAL_BRANDING.productName}`}
      className="omni-modal-overlay fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="omni-modal-panel flex max-h-[90dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl">
        {/* Header */}
        <div className="omni-modal-header flex shrink-0 items-center justify-between px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="omni-logo-badge omni-logo-sheen inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl p-1">
              <OmniAgentLogo className="h-full w-full drop-shadow-[0_2px_8px_rgba(37,99,235,0.4)]" />
            </span>
            <div>
              <h2 className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-slate-100">
                {OFFICIAL_BRANDING.productName}
              </h2>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-300">
                {OFFICIAL_BRANDING.primaryTagline}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close About OMNI 2.0"
            className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-[#142954] dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-5 sm:px-6">
          {/* Official Developer Identity */}
          <section className="omni-glass-card rounded-2xl px-5 py-5 text-center">
            <p className="font-display text-xl font-bold tracking-tight text-slate-900 dark:text-white">
              {OFFICIAL_BRANDING.productName}
            </p>
            <p className="mt-1 text-sm font-medium text-[#1d4ed8] dark:text-sky-300">
              {OFFICIAL_BRANDING.primaryTagline}
            </p>
            <div className="mx-auto my-3.5 h-px w-16 bg-gradient-to-r from-transparent via-blue-400/50 to-transparent" />
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {OFFICIAL_BRANDING.developerAttribution}
            </p>
            <p className="mt-1 text-xs font-medium tracking-wide text-slate-600 dark:text-slate-300">
              {OFFICIAL_BRANDING.ownershipStatement}
            </p>
            <p className="mt-2.5 text-xs italic text-slate-500 dark:text-slate-400">
              {OFFICIAL_BRANDING.secondaryTagline}
            </p>
          </section>

          {/* Platform Capabilities */}
          <section>
            <h3 className="font-display text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500 dark:text-slate-400">
              Platform Capabilities
            </h3>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {CAPABILITY_HIGHLIGHTS.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.title}
                    className="rounded-xl border border-slate-200/75 bg-slate-50/55 p-3.5 transition-colors hover:border-blue-300/60 hover:bg-white dark:border-sky-400/14 dark:bg-[#0b1936]/65 dark:hover:border-sky-400/28 dark:hover:bg-[#0e2044]/85"
                  >
                    <div className="flex items-center gap-2.5 text-slate-900 dark:text-slate-100">
                      <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-blue-500/10 text-[#2563eb] dark:bg-sky-400/14 dark:text-sky-300">
                        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                      <h4 className="font-display text-xs font-semibold">{item.title}</h4>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      {item.description}
                    </p>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Privacy & Data Governance */}
          <section className="border-t border-slate-200/75 pt-4 dark:border-sky-400/14">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#1d4ed8] dark:text-sky-400" aria-hidden="true" />
              <h3 className="font-display text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-700 dark:text-slate-200">
                Privacy &amp; Data Governance
              </h3>
            </div>
            <ul className="mt-2.5 space-y-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              {PRIVACY_GOVERNANCE_POINTS.map((point) => (
                <li key={point} className="flex gap-2">
                  <span className="mt-0.5 text-[#2563eb] select-none dark:text-sky-400" aria-hidden="true">
                    &mdash;
                  </span>
                  <span>{point}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>

        {/* Footer */}
        <div className="omni-modal-footer flex shrink-0 items-center justify-between px-5 py-3">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            {OFFICIAL_BRANDING.footerAttribution}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="omni-btn-primary rounded-lg px-4 py-1.5 text-xs font-semibold"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
