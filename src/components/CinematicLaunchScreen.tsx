import { ArrowRight, Lock, Sparkles } from 'lucide-react';
import { OFFICIAL_BRANDING } from '../lib/branding';
import { GUEST_LANDING_DESCRIPTION } from '../lib/guestAccess';
import type { ResolvedTheme } from '../lib/themeEngine';
import { OmniAgentLogo } from './OmniAgentLogo';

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
          <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <OmniAgentLogo
              className={`h-7 w-7 shrink-0 ${
                isLight
                  ? 'drop-shadow-[0_2px_8px_rgba(37,99,235,0.22)]'
                  : 'drop-shadow-[0_0_12px_rgba(56,189,248,0.4)]'
              }`}
            />
            <span
              className={`font-cinema text-xs font-semibold tracking-[0.22em] uppercase sm:text-sm ${
                isLight ? 'text-slate-900' : 'text-slate-100'
              }`}
            >
              {OFFICIAL_BRANDING.shortName}
            </span>
          </div>

          <nav
            aria-label="Launch screen navigation"
            className={`flex items-center gap-5 text-xs font-medium tracking-wide sm:gap-7 sm:text-[13px] ${
              isLight ? 'text-slate-700' : 'text-slate-300'
            }`}
          >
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
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-center px-5 py-4 text-center sm:px-8 sm:py-6">
        {/* Holographic orbital compass crest echoing OmniAgentLogo geometry */}
        <div className="omni-anim-crest relative mb-5 flex h-24 w-24 items-center justify-center sm:mb-7 sm:h-28 sm:w-28 lg:h-32 lg:w-32">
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
            className={`relative flex h-13 w-13 items-center justify-center rounded-2xl border sm:h-15 sm:w-15 ${
              isLight
                ? 'border-blue-300/75 bg-white/95 shadow-[0_12px_32px_rgba(37,99,235,0.18)]'
                : 'border-sky-300/35 bg-[#061530]/92 shadow-[0_0_36px_rgba(37,99,235,0.48)]'
            }`}
          >
            <OmniAgentLogo className="h-9 w-9 sm:h-10 sm:w-10" />
          </div>
        </div>

        {/* Official Product Title — Primary Visual Focus */}
        <h1
          className={`omni-anim-title font-cinema text-balance text-[clamp(2.35rem,7.2vw,5.4rem)] leading-[1.03] font-extrabold tracking-[0.08em] uppercase sm:tracking-[0.12em] ${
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
        <div className="omni-anim-actions mt-8 flex w-full max-w-2xl flex-col items-center gap-3.5 sm:mt-10">
          <div className="flex w-full flex-col items-stretch justify-center gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3.5">
            <button
              type="button"
              data-testid="launch-login-btn"
              onClick={onSelectLogin}
              disabled={isGuestStarting}
              className={`inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border px-6 py-3 text-xs font-bold tracking-[0.18em] uppercase whitespace-nowrap transition-all duration-150 hover:-translate-y-0.5 active:translate-y-0 focus-visible:outline-2 focus-visible:outline-offset-3 disabled:opacity-60 sm:min-w-[164px] sm:text-[13px] ${
                isLight
                  ? 'border-blue-300 bg-white/95 text-slate-900 shadow-xs hover:border-blue-500 hover:bg-blue-50/70 focus-visible:outline-blue-600'
                  : 'border-sky-300/35 bg-[#06132b]/88 text-sky-50 hover:border-sky-300/70 hover:bg-[#0c2147]/95 hover:text-white focus-visible:outline-sky-300'
              }`}
            >
              <Lock
                className={`h-3.5 w-3.5 ${isLight ? 'text-blue-600' : 'text-sky-300'}`}
                aria-hidden="true"
              />
              <span>LOGIN</span>
            </button>

            <button
              type="button"
              data-testid="launch-register-btn"
              onClick={onSelectRegister}
              disabled={isGuestStarting}
              className="omni-cta-primary group inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-7 py-3 text-xs font-bold tracking-[0.18em] text-white uppercase whitespace-nowrap transition-all duration-150 hover:-translate-y-0.5 active:translate-y-0 focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-sky-300 disabled:opacity-60 sm:min-w-[214px] sm:text-[13px]"
            >
              <span>REGISTER FOR FREE</span>
              <ArrowRight
                className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </button>

            <button
              type="button"
              data-testid="launch-guest-btn"
              onClick={onSelectGuest}
              disabled={isGuestStarting}
              className={`inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border px-6 py-3 text-xs font-bold tracking-[0.16em] uppercase whitespace-nowrap transition-all duration-150 hover:-translate-y-0.5 active:translate-y-0 focus-visible:outline-2 focus-visible:outline-offset-3 disabled:cursor-not-allowed disabled:opacity-60 sm:min-w-[210px] sm:text-[13px] ${
                isLight
                  ? 'border-blue-400/70 bg-blue-50/85 text-blue-950 shadow-xs hover:border-blue-600 hover:bg-blue-100/90 focus-visible:outline-blue-600'
                  : 'border-sky-400/45 bg-[#081a3a]/85 text-sky-200 hover:border-sky-300 hover:bg-[#0d2754]/95 hover:text-white focus-visible:outline-sky-300'
              }`}
            >
              <Sparkles
                className={`h-3.5 w-3.5 ${isLight ? 'text-blue-600' : 'text-sky-300'}`}
                aria-hidden="true"
              />
              <span>{isGuestStarting ? 'STARTING PREVIEW...' : 'CONTINUE AS GUEST'}</span>
            </button>
          </div>

          <p
            data-testid="launch-guest-description"
            className={`max-w-xl text-center text-xs leading-relaxed tracking-wide sm:text-[13px] ${
              isLight ? 'text-slate-600' : 'text-sky-100/80'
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

        {/* Official Developer Identity */}
        <div className="omni-anim-attribution mt-10 flex flex-col items-center space-y-1.5 sm:mt-12">
          <p
            className={`font-cinema text-[13px] font-medium tracking-[0.04em] sm:text-sm ${
              isLight ? 'text-slate-900' : 'text-white/95'
            }`}
          >
            {OFFICIAL_BRANDING.developerAttribution}
          </p>
          <p
            className={`text-[11px] font-medium tracking-[0.18em] sm:text-xs ${
              isLight ? 'text-blue-800/85' : 'text-sky-200/90'
            }`}
          >
            {OFFICIAL_BRANDING.ownershipStatement}
          </p>
        </div>
      </main>

      {/* Secondary Brand Statement Footer */}
      <footer className="omni-anim-statement w-full shrink-0 px-5 pt-2 pb-5 text-center sm:px-8 sm:pb-6">
        <div className="mx-auto flex w-full max-w-4xl flex-col items-center gap-3">
          <div
            aria-hidden="true"
            className={`h-px w-full max-w-xs bg-gradient-to-r from-transparent to-transparent ${
              isLight ? 'via-blue-500/35' : 'via-sky-400/30'
            }`}
          />
          <p
            className={`font-cinema text-[11px] font-semibold tracking-[0.24em] uppercase sm:text-xs sm:tracking-[0.28em] ${
              isLight ? 'text-slate-700' : 'text-slate-200/95'
            }`}
          >
            {OFFICIAL_BRANDING.secondaryBrandStatement}
          </p>
        </div>
      </footer>
    </div>
  );
}
