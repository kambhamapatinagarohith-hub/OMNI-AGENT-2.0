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
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-5 dark:bg-slate-950/75"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-[#1e3a6d] dark:bg-[#08152d]">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 bg-[#d8eafd]/65 px-5 py-4 dark:border-[#1e3a6d] dark:bg-[#091834]">
          <div className="flex items-center gap-3">
            <OmniAgentLogo className="h-9 w-9 shrink-0" />
            <div>
              <h2 className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-slate-100">
                {OFFICIAL_BRANDING.productName}
              </h2>
              <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                {OFFICIAL_BRANDING.primaryTagline}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close About OMNI AGENT"
            className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-white/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-[#122b57] dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-5 sm:px-6">
          {/* Official Developer Identity */}
          <section className="rounded-xl border border-slate-200 bg-slate-50/90 px-5 py-4 text-center dark:border-[#1e3a6d] dark:bg-[#0c1b36]">
            <p className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
              {OFFICIAL_BRANDING.productName}
            </p>
            <p className="mt-0.5 text-sm font-medium text-[#1d4ed8] dark:text-sky-400">
              {OFFICIAL_BRANDING.primaryTagline}
            </p>
            <div className="mx-auto my-3 h-px w-16 bg-slate-300 dark:bg-[#24467d]" />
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
            <h3 className="font-display text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Platform Capabilities
            </h3>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {CAPABILITY_HIGHLIGHTS.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.title}
                    className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-[#1e3a6d] dark:bg-[#0b1933]"
                  >
                    <div className="flex items-center gap-2 text-slate-900 dark:text-slate-100">
                      <Icon className="h-4 w-4 shrink-0 text-[#2563eb] dark:text-sky-400" aria-hidden="true" />
                      <h4 className="font-display text-xs font-semibold">{item.title}</h4>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      {item.description}
                    </p>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Privacy & Data Governance */}
          <section className="border-t border-slate-200 pt-4 dark:border-[#1e3a6d]">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#1d4ed8] dark:text-sky-400" aria-hidden="true" />
              <h3 className="font-display text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-200">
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
        <div className="flex shrink-0 items-center justify-between border-t border-slate-200 bg-slate-50 px-5 py-3 dark:border-[#1e3a6d] dark:bg-[#071126]">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            {OFFICIAL_BRANDING.footerAttribution}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-[#2563eb] dark:hover:bg-[#1d4ed8]"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
