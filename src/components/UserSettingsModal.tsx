import React, { useEffect, useState } from 'react';
import {
  Check,
  Clock,
  LocateFixed,
  MapPin,
  Moon,
  RotateCcw,
  Settings,
  Sun,
  Sunrise,
  Sunset,
  X,
} from 'lucide-react';
import {
  SOLAR_CITY_PRESETS,
  formatSolarTime,
  formatTimeUntil,
  type ResolvedTheme,
  type ThemeEvaluationResult,
  type ThemePreferenceMode,
  type UserThemePreference,
} from '../lib/themeEngine';
import {
  DEFAULT_PERSONALITY_PREFERENCE,
  type CommunicationTone,
  type UserPersonalityPreference,
} from '../lib/opmie';

interface UserSettingsModalProps {
  open: boolean;
  onClose: () => void;
  userEmail?: string;
  userName?: string;
  preference: UserThemePreference;
  evaluation: ThemeEvaluationResult;
  nowMs: number;
  detectedTimeZone: string;
  saveState: 'idle' | 'saving' | 'saved' | 'local' | 'error';
  saveError: string | null;
  onUpdatePreference: (next: UserThemePreference) => void;
  personalityPreference?: UserPersonalityPreference;
  onUpdatePersonality?: (next: UserPersonalityPreference) => void;
}

const TONE_OPTIONS: Array<{
  id: CommunicationTone;
  label: string;
  hint: string;
}> = [
  { id: 'auto', label: 'Adaptive (Auto)', hint: 'Matches each prompt context' },
  { id: 'professional', label: 'Professional', hint: 'Clear executive tone' },
  { id: 'analytical', label: 'Analytical', hint: 'Structured & precise' },
  { id: 'casual', label: 'Casual', hint: 'Friendly & approachable' },
  { id: 'empathetic', label: 'Empathetic', hint: 'Supportive & calm' },
];

const MODE_OPTIONS: Array<{
  mode: Exclude<ThemePreferenceMode, 'system'>;
  title: string;
  description: string;
  icon: 'dark' | 'light' | 'auto';
}> = [
  {
    mode: 'dark',
    title: 'Dark Mode',
    description: 'Deep midnight-blue interface with comfortable low-light contrast.',
    icon: 'dark',
  },
  {
    mode: 'light',
    title: 'Light Mode',
    description: 'Clean, bright neutral interface for crisp daytime readability.',
    icon: 'light',
  },
  {
    mode: 'auto',
    title: 'Automatic (Sunrise & Sunset)',
    description: 'Activates Light Mode after local sunrise and Dark Mode after local sunset.',
    icon: 'auto',
  },
];

export const UserSettingsModal: React.FC<UserSettingsModalProps> = ({
  open,
  onClose,
  userEmail,
  userName,
  preference,
  evaluation,
  nowMs,
  detectedTimeZone,
  saveState,
  saveError,
  onUpdatePreference,
  personalityPreference,
  onUpdatePersonality,
}) => {
  const activePersonality = personalityPreference ?? DEFAULT_PERSONALITY_PREFERENCE;
  const [geoBusy, setGeoBusy] = useState(false);
  const [geoNotice, setGeoNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setGeoNotice(null);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const isDarkActive = evaluation.resolvedTheme === 'dark';

  const handleSelectMode = (mode: ThemePreferenceMode) => {
    setGeoNotice(null);
    onUpdatePreference({
      ...preference,
      mode,
      timeZone: preference.timeZone || detectedTimeZone,
      manualOverride: null,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleCityChange = (cityId: string) => {
    setGeoNotice(null);
    if (!cityId) {
      const next: UserThemePreference = {
        ...preference,
        mode: 'auto',
        timeZone: detectedTimeZone,
        manualOverride: null,
        updatedAt: new Date().toISOString(),
      };
      delete next.cityId;
      delete next.locationLabel;
      onUpdatePreference(next);
      return;
    }
    const preset = SOLAR_CITY_PRESETS.find((c) => c.id === cityId);
    if (!preset) return;
    onUpdatePreference({
      ...preference,
      mode: 'auto',
      cityId: preset.id,
      locationLabel: `${preset.label}, ${preset.country}`,
      timeZone: preset.timeZone,
      manualOverride: null,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleRequestDeviceLocation = () => {
    if (geoBusy) return;
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setGeoNotice('Device location is not supported in this browser. Choose a city or timezone fallback below.');
      onUpdatePreference({
        ...preference,
        mode: 'auto',
        locationPermissionState: 'unsupported',
        timeZone: preference.timeZone || detectedTimeZone,
        updatedAt: new Date().toISOString(),
      });
      return;
    }

    setGeoBusy(true);
    setGeoNotice(null);

    navigator.geolocation.getCurrentPosition(
      (position) => {
        setGeoBusy(false);
        const lat = Math.round(position.coords.latitude * 10000) / 10000;
        const lon = Math.round(position.coords.longitude * 10000) / 10000;
        const latDir = lat >= 0 ? 'N' : 'S';
        const lonDir = lon >= 0 ? 'E' : 'W';
        const next: UserThemePreference = {
          ...preference,
          mode: 'auto',
          latitude: lat,
          longitude: lon,
          locationLabel: `Device location (${Math.abs(lat).toFixed(2)}°${latDir}, ${Math.abs(lon).toFixed(2)}°${lonDir})`,
          locationPermissionState: 'granted',
          timeZone: detectedTimeZone,
          manualOverride: null,
          updatedAt: new Date().toISOString(),
        };
        delete next.cityId;
        onUpdatePreference(next);
        setGeoNotice('Sunrise and sunset updated using your device location.');
      },
      (err) => {
        setGeoBusy(false);
        const denied = err.code === err.PERMISSION_DENIED;
        setGeoNotice(
          denied
            ? 'Location permission was declined. OmniAgent will not ask again automatically — using your city or timezone fallback instead.'
            : 'Could not read your device location right now. Using your city or timezone fallback.'
        );
        onUpdatePreference({
          ...preference,
          mode: 'auto',
          locationPermissionState: denied ? 'denied' : preference.locationPermissionState || 'prompt',
          timeZone: preference.timeZone || detectedTimeZone,
          updatedAt: new Date().toISOString(),
        });
      },
      {
        enableHighAccuracy: false,
        timeout: 10000,
        maximumAge: 30 * 60 * 1000,
      }
    );
  };

  const handleApplyManualOverride = () => {
    const targetTheme: ResolvedTheme = evaluation.resolvedTheme === 'dark' ? 'light' : 'dark';
    const fallbackExpiry = nowMs + 12 * 60 * 60 * 1000;
    const expiresAtMs =
      evaluation.nextTransitionUtcMs && evaluation.nextTransitionUtcMs > nowMs
        ? evaluation.nextTransitionUtcMs
        : fallbackExpiry;

    onUpdatePreference({
      ...preference,
      mode: 'auto',
      manualOverride: {
        theme: targetTheme,
        expiresAt: new Date(expiresAtMs).toISOString(),
      },
      updatedAt: new Date().toISOString(),
    });
  };

  const handleClearManualOverride = () => {
    onUpdatePreference({
      ...preference,
      manualOverride: null,
      updatedAt: new Date().toISOString(),
    });
  };

  const activeTimeZone = evaluation.location?.timeZone || preference.timeZone || detectedTimeZone;
  const locationSourceText =
    evaluation.location?.source === 'geolocation'
      ? 'Device location'
      : evaluation.location?.source === 'city'
        ? 'Selected city'
        : 'Local timezone estimate';

  const overrideTargetTheme: ResolvedTheme = evaluation.resolvedTheme === 'dark' ? 'light' : 'dark';
  const nextSolarEventLabel =
    evaluation.nextTransitionTheme === 'dark'
      ? 'sunset'
      : evaluation.nextTransitionTheme === 'light'
        ? 'sunrise'
        : 'next schedule check';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-xs sm:p-4 dark:bg-black/75"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="user-settings-title"
        className="flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl dark:border-[#1e3a6d] dark:bg-[#071126] dark:text-slate-100"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-[#f4f9ff] px-5 py-4 dark:border-[#1e3a6d] dark:bg-[#091834]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#4886d2]/30 bg-white text-[#1d4ed8] shadow-xs dark:border-sky-400/30 dark:bg-[#0c2046] dark:text-sky-300">
              <Settings className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="user-settings-title"
                className="text-base font-bold tracking-tight text-slate-900 dark:text-white"
              >
                User Settings
              </h2>
              <p className="truncate text-xs text-slate-600 dark:text-slate-300">
                {userName ? `${userName} · ` : ''}
                {userEmail || 'Personalize your OmniAgent workspace'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close user settings"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:text-slate-300 dark:hover:bg-[#132952] dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
          {/* Active Theme Summary */}
          <div className="flex flex-col gap-2.5 rounded-xl border border-slate-200 bg-slate-50/90 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3 dark:border-[#1e3a6d] dark:bg-[#0b1b38]">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${
                  isDarkActive
                    ? 'border-sky-400/35 bg-[#0f254d] text-sky-300'
                    : 'border-amber-300/80 bg-amber-50 text-amber-600'
                }`}
              >
                {isDarkActive ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Currently Active Theme
                </p>
                <p
                  data-testid="active-theme-status"
                  className="text-sm font-semibold text-slate-900 dark:text-slate-50"
                >
                  {evaluation.statusLabel}
                </p>
              </div>
            </div>
            {preference.mode !== 'system' && (
              <button
                type="button"
                onClick={() => handleSelectMode('system')}
                className="inline-flex w-fit shrink-0 items-center gap-1 self-start rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 sm:self-center dark:border-[#24437a] dark:bg-[#091834] dark:text-slate-200 dark:hover:bg-[#12284f]"
                title="Follow your device's operating system appearance"
              >
                <RotateCcw className="h-3 w-3" />
                System default
              </button>
            )}
          </div>

          {/* Appearance Mode Selector */}
          <section aria-labelledby="appearance-heading" className="space-y-2.5">
            <div className="flex items-baseline justify-between">
              <h3
                id="appearance-heading"
                className="text-sm font-bold tracking-tight text-slate-900 dark:text-white"
              >
                Appearance
              </h3>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Saved privately to your account
              </span>
            </div>

            <div role="radiogroup" aria-label="Appearance theme mode" className="grid gap-2.5">
              {MODE_OPTIONS.map((option) => {
                const selected = preference.mode === option.mode;
                return (
                  <button
                    key={option.mode}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    data-testid={`theme-option-${option.mode}`}
                    onClick={() => handleSelectMode(option.mode)}
                    className={`group flex w-full items-start gap-3.5 rounded-xl border p-3.5 text-left transition-all focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                      selected
                        ? 'border-blue-600 bg-blue-50/75 shadow-xs dark:border-sky-400 dark:bg-[#0f264f]'
                        : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70 dark:border-[#1e3a6d] dark:bg-[#091834] dark:hover:border-[#2e579e] dark:hover:bg-[#0d2044]'
                    }`}
                  >
                    <div
                      className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                        selected
                          ? 'border-blue-600/30 bg-blue-600 text-white dark:border-sky-400/40 dark:bg-sky-500 dark:text-slate-950'
                          : 'border-slate-200 bg-slate-50 text-slate-600 group-hover:text-slate-900 dark:border-[#24437a] dark:bg-[#0c1f40] dark:text-slate-300 dark:group-hover:text-white'
                      }`}
                    >
                      {option.icon === 'dark' && <Moon className="h-4 w-4" />}
                      {option.icon === 'light' && <Sun className="h-4 w-4" />}
                      {option.icon === 'auto' && <Sunrise className="h-4 w-4" />}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-slate-900 dark:text-white">
                          {option.title}
                        </span>
                        <span
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                            selected
                              ? 'border-blue-600 bg-blue-600 text-white dark:border-sky-400 dark:bg-sky-400 dark:text-slate-950'
                              : 'border-slate-300 bg-transparent dark:border-[#2e579e]'
                          }`}
                        >
                          {selected && <Check className="h-3 w-3 stroke-[3]" />}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                        {option.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Automatic Sunrise & Sunset Solar Schedule */}
          {preference.mode === 'auto' && evaluation.schedule && (
            <section
              aria-labelledby="solar-schedule-heading"
              data-testid="solar-schedule-panel"
              className="space-y-4 rounded-xl border border-blue-200/80 bg-[#f4f9ff] p-4 dark:border-[#234580] dark:bg-[#0a1a36]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4
                    id="solar-schedule-heading"
                    className="text-xs font-bold uppercase tracking-wider text-blue-900 dark:text-sky-300"
                  >
                    Today&apos;s Solar Schedule ({evaluation.schedule.localDateKey})
                  </h4>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                    Calculated daily for your local timezone ({activeTimeZone})
                  </p>
                </div>
                {evaluation.nextTransitionUtcMs && evaluation.schedule.polarState === 'normal' && (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-200">
                    <Clock className="h-3.5 w-3.5 text-blue-600 dark:text-sky-400" />
                    Next switch {formatTimeUntil(evaluation.nextTransitionUtcMs, nowMs)}
                  </span>
                )}
              </div>

              {evaluation.schedule.polarState === 'normal' ? (
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-lg border border-slate-200/90 bg-white px-3.5 py-2.5 dark:border-[#1e3a6d] dark:bg-[#071329]">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                      <Sunrise className="h-3.5 w-3.5 text-amber-500 dark:text-amber-300" />
                      Local Sunrise
                    </div>
                    <p
                      data-testid="solar-sunrise-time"
                      className="mt-1 font-mono text-base font-bold tabular-nums text-slate-900 dark:text-white"
                    >
                      {formatSolarTime(evaluation.schedule.sunriseUtcMs, activeTimeZone)}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Switches to Light Mode
                    </p>
                  </div>

                  <div className="rounded-lg border border-slate-200/90 bg-white px-3.5 py-2.5 dark:border-[#1e3a6d] dark:bg-[#071329]">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                      <Sunset className="h-3.5 w-3.5 text-indigo-500 dark:text-sky-400" />
                      Local Sunset
                    </div>
                    <p
                      data-testid="solar-sunset-time"
                      className="mt-1 font-mono text-base font-bold tabular-nums text-slate-900 dark:text-white"
                    >
                      {formatSolarTime(evaluation.schedule.sunsetUtcMs, activeTimeZone)}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Switches to Dark Mode
                    </p>
                  </div>
                </div>
              ) : (
                <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs text-slate-700 dark:border-[#1e3a6d] dark:bg-[#071329] dark:text-slate-200">
                  {evaluation.schedule.polarState === 'midnight_sun'
                    ? 'Continuous polar daylight today at this latitude — Light Mode stays active until tomorrow’s recalculation.'
                    : 'Continuous polar night today at this latitude — Dark Mode stays active until tomorrow’s recalculation.'}
                </div>
              )}

              {/* Location & Fallback Controls */}
              <div className="space-y-2.5 border-t border-blue-200/70 pt-3 dark:border-[#1e3a6d]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-200">
                    <MapPin className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-sky-400" />
                    <span className="font-semibold">{locationSourceText}:</span>
                    <span className="text-slate-600 dark:text-slate-300">
                      {evaluation.location?.label || activeTimeZone}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleRequestDeviceLocation}
                    disabled={geoBusy}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-blue-700 transition-colors hover:bg-blue-50 disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:border-sky-400/40 dark:bg-[#0d2247] dark:text-sky-200 dark:hover:bg-[#133063]"
                  >
                    <LocateFixed className="h-3.5 w-3.5" />
                    {geoBusy ? 'Locating…' : 'Use Device Location'}
                  </button>
                </div>

                <div>
                  <label
                    htmlFor="solar-city-select"
                    className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300"
                  >
                    City / Timezone Fallback
                  </label>
                  <select
                    id="solar-city-select"
                    value={preference.cityId || ''}
                    onChange={(event) => handleCityChange(event.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30 dark:border-[#24437a] dark:bg-[#071329] dark:text-slate-100 dark:focus:border-sky-400"
                  >
                    <option value="">
                      Auto from timezone ({detectedTimeZone})
                    </option>
                    {SOLAR_CITY_PRESETS.map((city) => (
                      <option key={city.id} value={city.id}>
                        {city.label}, {city.country} ({city.timeZone})
                      </option>
                    ))}
                  </select>
                </div>

                {geoNotice && (
                  <p className="rounded-lg border border-blue-200 bg-white px-3 py-2 text-xs text-slate-700 dark:border-[#24437a] dark:bg-[#071329] dark:text-slate-200">
                    {geoNotice}
                  </p>
                )}

                {!geoNotice && preference.locationPermissionState === 'denied' && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Browser location permission is blocked. OmniAgent will not prompt again automatically — select a fallback city above or re-enable permission in browser settings anytime.
                  </p>
                )}
              </div>

              {/* Temporary Manual Override inside Automatic mode */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-blue-200/70 pt-3 dark:border-[#1e3a6d]">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900 dark:text-white">
                    Temporary Manual Override
                  </p>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300">
                    {evaluation.isOverrideActive
                      ? `Paused automatic switch until ${formatSolarTime(evaluation.overrideExpiresAtMs, activeTimeZone)}.`
                      : 'Switch immediately without leaving Automatic mode.'}
                  </p>
                </div>
                {evaluation.isOverrideActive ? (
                  <button
                    type="button"
                    data-testid="solar-override-clear"
                    onClick={handleClearManualOverride}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:border-[#2a4e8f] dark:bg-[#071329] dark:text-slate-100 dark:hover:bg-[#10264c]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Resume automatic
                  </button>
                ) : (
                  <button
                    type="button"
                    data-testid="solar-override-toggle"
                    onClick={handleApplyManualOverride}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:border-[#2a4e8f] dark:bg-[#071329] dark:text-slate-100 dark:hover:bg-[#10264c]"
                  >
                    {overrideTargetTheme === 'dark' ? (
                      <Moon className="h-3.5 w-3.5" />
                    ) : (
                      <Sun className="h-3.5 w-3.5" />
                    )}
                    Switch to {overrideTargetTheme === 'dark' ? 'Dark' : 'Light'} until {nextSolarEventLabel}
                  </button>
                )}
              </div>
            </section>
          )}

          {/* OPMIE Communication Style (saved privately to account) */}
          {onUpdatePersonality && (
            <section
              aria-labelledby="communication-style-heading"
              data-testid="opmie-settings-section"
              className="space-y-3 border-t border-slate-200 pt-4 dark:border-[#1e3a6d]"
            >
              <div className="flex items-baseline justify-between gap-2">
                <h3
                  id="communication-style-heading"
                  className="text-sm font-bold tracking-tight text-slate-900 dark:text-white"
                >
                  Communication Style
                </h3>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Adaptive personality (OPMIE)
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Response tone">
                {TONE_OPTIONS.map((option) => {
                  const selected = activePersonality.tone === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      data-testid={`tone-option-${option.id}`}
                      onClick={() =>
                        onUpdatePersonality({
                          ...activePersonality,
                          tone: option.id,
                          updatedAt: new Date().toISOString(),
                        })
                      }
                      className={`rounded-lg border px-3 py-2 text-left transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                        selected
                          ? 'border-blue-600 bg-blue-50/75 text-blue-950 dark:border-sky-400 dark:bg-[#0f264f] dark:text-white'
                          : 'border-slate-200 bg-white text-slate-800 hover:border-slate-300 dark:border-[#1e3a6d] dark:bg-[#091834] dark:text-slate-200 dark:hover:border-[#2e579e]'
                      }`}
                    >
                      <div className="text-xs font-semibold">{option.label}</div>
                      <div className="mt-0.5 text-[10.5px] text-slate-500 dark:text-slate-400">
                        {option.hint}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/80 px-3 py-2 text-xs dark:border-[#1e3a6d] dark:bg-[#091834]">
                  <div>
                    <div className="font-semibold text-slate-800 dark:text-slate-100">Light humor</div>
                    <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                      Auto-disabled in critical/audit chats
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    data-testid="opmie-allow-humor"
                    checked={activePersonality.allowHumor}
                    onChange={(e) =>
                      onUpdatePersonality({
                        ...activePersonality,
                        allowHumor: e.target.checked,
                        updatedAt: new Date().toISOString(),
                      })
                    }
                    className="h-4 w-4 shrink-0 rounded border-slate-300 text-blue-600 focus:ring-blue-500 dark:border-[#2e579e] dark:bg-[#071126]"
                  />
                </label>

                <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/80 px-3 py-2 text-xs dark:border-[#1e3a6d] dark:bg-[#091834]">
                  <div>
                    <div className="font-semibold text-slate-800 dark:text-slate-100">Subtle emojis</div>
                    <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                      Auto-disabled in formal contexts
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    data-testid="opmie-allow-emoji"
                    checked={activePersonality.allowEmoji}
                    onChange={(e) =>
                      onUpdatePersonality({
                        ...activePersonality,
                        allowEmoji: e.target.checked,
                        updatedAt: new Date().toISOString(),
                      })
                    }
                    className="h-4 w-4 shrink-0 rounded border-slate-300 text-blue-600 focus:ring-blue-500 dark:border-[#2e579e] dark:bg-[#071126]"
                  />
                </label>
              </div>
            </section>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3 dark:border-[#1e3a6d] dark:bg-[#091834]">
          <div className="min-w-0 text-xs">
            {saveState === 'saving' && (
              <span className="text-slate-500 dark:text-slate-400">Saving preference…</span>
            )}
            {saveState === 'saved' && (
              <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-300">
                <Check className="h-3.5 w-3.5" />
                Saved to your account
              </span>
            )}
            {saveState === 'local' && (
              <span className="text-slate-600 dark:text-slate-300">Saved on this device</span>
            )}
            {saveState === 'error' && (
              <span className="text-rose-600 dark:text-rose-300">
                {saveError || 'Saved locally; account sync failed.'}
              </span>
            )}
            {saveState === 'idle' && (
              <span className="text-slate-500 dark:text-slate-400">
                Theme applies immediately across your session.
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
