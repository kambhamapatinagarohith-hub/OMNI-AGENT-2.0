import { ArrowRight, Lock, Sparkles } from 'lucide-react';
import { OFFICIAL_BRANDING } from '../lib/branding';
import { GUEST_LANDING_DESCRIPTION } from '../lib/guestAccess';
import type { ResolvedTheme } from '../lib/themeEngine';
import { OmniAgentLogo } from './OmniAgentLogo';
import { PWAInstallButton } from './PWAInstallButton';

interface CinematicLaunchScreenProps {
  instantReveal: boolean;
  theme?: ResolvedTheme;
  isGuestStarting?: boolean;
  guestError?: string;
  onSelectRegister: () => void;
  onSelectLogin: () => void;
  onSelectGuest: () => void;
  onSelectWhatsNew: () => void;
  onOpenAbout: () => void;
}

export function CinematicLaunchScreen({
  instantReveal,
  theme = 'dark',
  isGuestStarting = false,
  guestError,
  onSelectRegister,
  onSelectLogin,
  onSelectGuest,
  onSelectWhatsNew,
  onOpenAbout,
}: CinematicLaunchScreenProps) {
  const isLight = theme === 'light';

  return (
    <div
      data-testid="cinematic-launch-screen"
      data-reveal={instantReveal ? 'instant' : 'animated'}
      data-theme={theme}
      className={`safe-app-shell relative z-10 flex h-dvh w-full flex-col overflow-y-auto ${
        isLight ? 'text-slate-900' : 'text-white'
      } ${instantReveal ? 'omni-intro-instant' : ''}`}
    >
      {/* Minimal quiet top bar */}
      <header className="w-full shrink-0">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-6 px-5 py-4 sm:px-8 sm:py-5">
          <div
            aria-label={OFFICIAL_BRANDING.productName}
            title={OFFICIAL_BRANDING.productName}
            className="omni-logo-badge omni-logo-sheen inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl p-1"
          >
            <OmniAgentLogo className="h-full w-full drop-shadow-[0_2px_10px_rgba(37,99,235,0.45)]" />
          </div>

          <nav
            aria-label="Launch screen navigation"
            className={`flex items-center gap-3 text-xs font-medium tracking-wide sm:gap-5 sm:text-[13px] ${
              isLight ? 'text-slate-700' : 'text-slate-300'
            }`}
          >
            <PWAInstallButton variant="header" />
            <button
              type="button"
              onClick={onSelectWhatsNew}
              className={`whitespace-nowrap shrink-0 py-1.5 transition-colors duration-150 focus-visible:rounded focus-visible:outline-2 focus-visible:outline-offset-4 ${
                isLight
                  ? 'hover:text-blue-700 focus-visible:outline-blue-600'
                  : 'hover:text-sky-200 focus-visible:outline-sky-400'
              }`}
            >
              What&apos;s New
            </button>
            <button
              type="button"
              onClick={onOpenAbout}
              className={`whitespace-nowrap shrink-0 py-1.5 transition-colors duration-150 focus-visible:rounded focus-visible:outline-2 focus-visible:outline-offset-4 ${
                isLight
                  ? 'hover:text-blue-700 focus-visible:outline-blue-600'
                  : 'hover:text-sky-200 focus-visible:outline-sky-400'
              }`}
            >
              About
            </button>
          </nav>
        </div>
      </header>

      {/* Center Monumental Cinematic Stage */}
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col items-center justify-center px-5 pt-4 pb-2 text-center sm:px-8 sm:pt-6 sm:pb-3">
        {/* Holographic orbital compass crest echoing OmniAgentLogo geometry */}
        <div className="omni-anim-crest relative mt-auto mb-5 flex h-24 w-24 items-center justify-center sm:mb-7 sm:h-28 sm:w-28 lg:h-32 lg:w-32">
          <svg
            viewBox="0 0 160 160"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full"
          >
            {/* Outer slowly rotating holographic arc ring */}
            <g className="omni-anim-orbit-cw">
              <circle
                cx="80"
                cy="80"
                r="74"
                stroke={isLight ? '#2563EB' : '#38BDF8'}
                strokeOpacity={isLight ? '0.28' : '0.22'}
                strokeWidth="1"
                strokeDasharray="28 18 8 18"
              />
              <circle
                cx="80"
                cy="80"
                r="66"
                stroke={isLight ? '#1D4ED8' : '#60A5FA'}
                strokeOpacity={isLight ? '0.18' : '0.16'}
                strokeWidth="0.75"
              />
              <path
                d="M80 2V11M80 149V158M2 80H11M149 80H158"
                stroke={isLight ? '#1D4ED8' : '#93C5FD'}
                strokeOpacity={isLight ? '0.52' : '0.55'}
                strokeWidth="1.25"
                strokeLinecap="round"
              />
            </g>
            {/* Inner counter-rotating precision meridian ring */}
            <g className="omni-anim-orbit-ccw">
              <circle
                cx="80"
                cy="80"
                r="52"
                stroke={isLight ? '#0284C7' : '#7DD3FC'}
                strokeOpacity={isLight ? '0.35' : '0.34'}
                strokeWidth="1"
                strokeDasharray="44 20 12 20"
              />
              <circle
                cx="80"
                cy="28"
                r="2"
                fill={isLight ? '#1D4ED8' : '#BAE6FD'}
                fillOpacity="0.85"
              />
              <circle
                cx="80"
                cy="132"
                r="1.75"
                fill={isLight ? '#0284C7' : '#60A5FA'}
                fillOpacity="0.75"
              />
            </g>
          </svg>
          <div
            className={`omni-logo-badge omni-logo-sheen relative flex h-16 w-16 items-center justify-center rounded-2xl p-2 sm:h-[4.5rem] sm:w-[4.5rem] ${
              isLight
                ? 'shadow-[0_14px_38px_rgba(37,99,235,0.28)]'
                : 'shadow-[0_0_46px_rgba(56,189,248,0.45),0_0_24px_rgba(37,99,235,0.5)]'
            }`}
          >
            <OmniAgentLogo className="h-full w-full drop-shadow-[0_4px_14px_rgba(56,189,248,0.45)]" />
          </div>
        </div>

        {/* Official Product Title — Primary Visual Focus */}
        <h1
          className={`omni-anim-title font-cinema text-balance text-[clamp(2.9rem,8.8vw,6.2rem)] leading-[1.02] font-extrabold tracking-[0.1em] uppercase sm:tracking-[0.15em] ${
            isLight ? 'omni-title-metallic-light' : 'omni-title-metallic'
          }`}
        >
          {OFFICIAL_BRANDING.productName}
        </h1>

        {/* Fine holographic light horizon line */}
        <div
          aria-hidden="true"
          className={`omni-anim-rule my-5 h-px w-48 sm:my-6 sm:w-72 md:w-96 ${
            isLight ? 'omni-horizon-rule-light' : 'omni-horizon-rule'
          }`}
        />

        {/* Primary Tagline Hierarchy */}
        <div className="omni-anim-tagline max-w-2xl space-y-2 sm:space-y-2.5">
          <p
            className={`font-cinema text-balance text-[clamp(0.84rem,1.75vw,1.22rem)] leading-snug font-semibold tracking-[0.2em] uppercase sm:tracking-[0.26em] ${
              isLight ? 'text-blue-950' : 'text-sky-100'
            }`}
          >
            {OFFICIAL_BRANDING.heroTagline}
          </p>
          <p
            className={`text-[clamp(0.95rem,1.4vw,1.15rem)] leading-relaxed font-normal tracking-[0.03em] ${
              isLight ? 'text-slate-700' : 'text-slate-300'
            }`}
          >
            {OFFICIAL_BRANDING.primaryTagline}
          </p>
        </div>

        {/* Prominent Three-Path Authentication Gateway Actions */}
        <div className="omni-anim-actions mt-8 flex w-full max-w-[46rem] flex-col items-center gap-4 sm:mt-9 sm:gap-4.5">
          <div className="flex w-full flex-col items-stretch justify-center gap-2.5 sm:flex-row sm:flex-nowrap sm:items-center sm:gap-3">
            <button
              type="button"
              data-testid="launch-login-btn"
              onClick={onSelectLogin}
              disabled={isGuestStarting}
              className={`inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border px-5 py-2.5 text-xs font-semibold tracking-[0.14em] uppercase whitespace-nowrap transition-all duration-150 hover:-translate-y-0.5 active:translate-y-0 focus-visible:outline-2 focus-visible:outline-offset-3 disabled:opacity-60 sm:flex-1 sm:min-w-[144px] sm:text-[12.5px] ${
                isLight
                  ? 'border-blue-300 bg-white/95 text-slate-900 shadow-xs hover:border-blue-500 hover:bg-blue-50/70 focus-visible:outline-blue-600'
                  : 'border-sky-300/30 bg-[#06132b]/85 text-sky-50 hover:border-sky-300/65 hover:bg-[#0c2147]/95 hover:text-white focus-visible:outline-sky-300'
              }`}
            >
              <Lock
                className={`h-3.5 w-3.5 shrink-0 ${isLight ? 'text-blue-600' : 'text-sky-300'}`}
                aria-hidden="true"
              />
              <span>LOGIN</span>
            </button>

            <button
              type="button"
              data-testid="launch-register-btn"
              onClick={onSelectRegister}
              disabled={isGuestStarting}
              className="omni-cta-primary group inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl px-6 py-2.5 text-xs font-semibold tracking-[0.14em] text-white uppercase whitespace-nowrap transition-all duration-150 hover:-translate-y-0.5 active:translate-y-0 focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-sky-300 disabled:opacity-60 sm:flex-[1.2] sm:min-w-[208px] sm:text-[12.5px]"
            >
              <span>REGISTER FOR FREE</span>
              <ArrowRight
                className="h-3.5 w-3.5 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </button>

            <button
              type="button"
              data-testid="launch-guest-btn"
              onClick={onSelectGuest}
              disabled={isGuestStarting}
              className={`inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border px-5 py-2.5 text-xs font-semibold tracking-[0.13em] uppercase whitespace-nowrap transition-all duration-150 hover:-translate-y-0.5 active:translate-y-0 focus-visible:outline-2 focus-visible:outline-offset-3 disabled:cursor-not-allowed disabled:opacity-60 sm:flex-[1.15] sm:min-w-[204px] sm:text-[12.5px] ${
                isLight
                  ? 'border-blue-300/80 bg-blue-50/85 text-blue-950 shadow-xs hover:border-blue-500 hover:bg-blue-100/90 focus-visible:outline-blue-600'
                  : 'border-sky-400/35 bg-[#081a3a]/80 text-sky-100 hover:border-sky-300/75 hover:bg-[#0d2754]/95 hover:text-white focus-visible:outline-sky-300'
              }`}
            >
              <Sparkles
                className={`h-3.5 w-3.5 shrink-0 ${isLight ? 'text-blue-600' : 'text-sky-300'}`}
                aria-hidden="true"
              />
              <span>{isGuestStarting ? 'STARTING PREVIEW...' : 'CONTINUE AS GUEST'}</span>
            </button>
          </div>

          <p
            data-testid="launch-guest-description"
            className={`w-full text-balance rounded-xl border px-4 py-2.5 text-center text-[12.5px] leading-[1.55] font-normal tracking-[0.01em] backdrop-blur-md sm:px-6 sm:py-3 sm:text-[13px] ${
              isLight
                ? 'border-blue-200/80 bg-white/72 text-slate-600 shadow-[0_1px_2px_rgba(15,23,42,0.04)]'
                : 'border-sky-300/14 bg-[#06132b]/45 text-slate-300/90 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]'
            }`}
          >
            {GUEST_LANDING_DESCRIPTION}
          </p>

          {guestError && (
            <p
              role="alert"
              className="rounded-lg border border-red-400/40 bg-red-950/50 px-3 py-1.5 text-xs text-red-200"
            >
              {guestError}
            </p>
          )}
        </div>

        {/* Official Developer Identity — docked to bottom grid edge */}
        <div
          className={`omni-anim-attribution mt-auto flex w-full flex-col items-center gap-1 pt-8 pb-2 text-center sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:pt-10 sm:pb-2.5 sm:text-left`}
        >
          <p
            className={`font-cinema text-[12px] font-medium tracking-[0.02em] sm:text-[13px] ${
              isLight ? 'text-slate-700' : 'text-slate-200/90'
            }`}
          >
            {OFFICIAL_BRANDING.developerAttribution}
          </p>
          <p
            className={`text-[11px] font-medium tracking-[0.12em] uppercase sm:text-[11.5px] sm:tracking-[0.15em] ${
              isLight ? 'text-blue-700/80' : 'text-sky-300/75'
            }`}
          >
            {OFFICIAL_BRANDING.ownershipStatement}
          </p>
        </div>
      </main>

      {/* Secondary Brand Statement Footer — matches header max-w-6xl edges */}
      <footer className="omni-anim-statement mx-auto w-full max-w-6xl shrink-0 px-5 pb-4 sm:px-8 sm:pb-5">
        <div
          className={`flex w-full items-center justify-center gap-4 border-t pt-3.5 sm:gap-6 sm:pt-4 ${
            isLight ? 'border-blue-200/85' : 'border-sky-300/15'
          }`}
        >
          <span
            aria-hidden="true"
            className={`hidden h-px flex-1 bg-gradient-to-r from-transparent sm:block ${
              isLight ? 'to-blue-400/30' : 'to-sky-400/20'
            }`}
          />
          <p
            className={`font-cinema text-center text-[10.5px] font-semibold tracking-[0.2em] uppercase whitespace-nowrap sm:text-[11px] sm:tracking-[0.24em] ${
              isLight ? 'text-slate-500' : 'text-slate-400'
            }`}
          >
            {OFFICIAL_BRANDING.secondaryBrandStatement}
          </p>
          <span
            aria-hidden="true"
            className={`hidden h-px flex-1 bg-gradient-to-l from-transparent sm:block ${
              isLight ? 'to-blue-400/30' : 'to-sky-400/20'
            }`}
          />
        </div>
      </footer>
    </div>
  );
}
