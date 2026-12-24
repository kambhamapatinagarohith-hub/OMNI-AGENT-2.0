import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Headphones,
  Mic,
  MicOff,
  Music2,
  Plug,
  Volume2,
  VolumeX,
  Waves,
  X,
} from 'lucide-react';
import {
  AMBIENT_PAD_PRESETS,
  PLAYFUL_SCALE_NOTES,
  SOUND_PACKS,
  listAudioDevices,
  playNotePreview,
  playSoundEvent,
  queryAudioPermissionState,
  requestAudioDevicePermission,
  startMicLevelMonitor,
  supportsOutputSinkSelection,
  unlockAudioEngine,
  type AmbientPadPresetId,
  type AudioDeviceInfo,
  type AudioPermissionState,
  type SoundPackId,
  type SoundPreferences,
} from '../lib/soundEngine';

interface SoundControlPopoverProps {
  prefs: SoundPreferences;
  onChangePrefs: (next: SoundPreferences) => void;
  onOpenPlugins: (initialTab?: 'all' | 'audio' | 'devices') => void;
  onClose: () => void;
}

const PERMISSION_LABEL: Record<AudioPermissionState, string> = {
  granted: 'Audio access granted',
  prompt: 'Permission required',
  denied: 'Blocked in browser',
  unsupported: 'Unsupported browser',
  unknown: 'Not yet checked',
};

export function SoundControlPopover({
  prefs,
  onChangePrefs,
  onOpenPlugins,
  onClose,
}: SoundControlPopoverProps) {
  const [permState, setPermState] = useState<AudioPermissionState>('unknown');
  const [permMessage, setPermMessage] = useState<string | null>(null);
  const [isRequestingPerm, setIsRequestingPerm] = useState(false);
  const [inputs, setInputs] = useState<AudioDeviceInfo[]>([]);
  const [outputs, setOutputs] = useState<AudioDeviceInfo[]>([]);
  const [labelsAvailable, setLabelsAvailable] = useState(false);
  const [isTestingMic, setIsTestingMic] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [activeNoteIdx, setActiveNoteIdx] = useState<number | null>(null);
  const stopMicRef = useRef<(() => void) | null>(null);
  const canRouteOutput = supportsOutputSinkSelection();

  const refreshDevices = useCallback(async () => {
    const [perm, devs] = await Promise.all([queryAudioPermissionState(), listAudioDevices()]);
    setPermState(perm);
    setInputs(devs.inputs);
    setOutputs(devs.outputs);
    setLabelsAvailable(devs.labelsAvailable);
  }, []);

  useEffect(() => {
    void refreshDevices();
    return () => {
      stopMicRef.current?.();
      stopMicRef.current = null;
    };
  }, [refreshDevices]);

  const handleToggleMaster = () => {
    const nextEnabled = !prefs.enabled;
    onChangePrefs({ ...prefs, enabled: nextEnabled });
    if (nextEnabled) {
      void unlockAudioEngine().then(() => playSoundEvent('success', true));
    }
  };

  const handleSelectPack = (packId: SoundPackId) => {
    onChangePrefs({ ...prefs, pack: packId });
    void unlockAudioEngine().then(() => playNotePreview(3, packId));
  };

  const handleSelectAmbient = (preset: AmbientPadPresetId) => {
    void unlockAudioEngine().then(() => {
      onChangePrefs({
        ...prefs,
        enabled: preset !== 'off' ? true : prefs.enabled,
        ambientPreset: preset,
      });
    });
  };

  const handleTapNote = (idx: number) => {
    setActiveNoteIdx(idx);
    void unlockAudioEngine().then(() => playNotePreview(idx));
    window.setTimeout(() => {
      setActiveNoteIdx((cur) => (cur === idx ? null : cur));
    }, 220);
  };

  const handleRequestPermission = async () => {
    setIsRequestingPerm(true);
    setPermMessage(null);
    const result = await requestAudioDevicePermission();
    setPermState(result.state);
    if (result.error) {
      setPermMessage(result.error);
    } else if (result.state === 'granted') {
      setPermMessage('Microphone & audio devices connected.');
      playSoundEvent('success', true);
    }
    await refreshDevices();
    setIsRequestingPerm(false);
  };

  const handleToggleMicTest = async () => {
    if (isTestingMic) {
      stopMicRef.current?.();
      stopMicRef.current = null;
      setIsTestingMic(false);
      setMicLevel(0);
      return;
    }
    setPermMessage(null);
    const monitor = await startMicLevelMonitor(prefs.inputDeviceId, setMicLevel);
    if (monitor.error) {
      setPermMessage(monitor.error);
      setIsTestingMic(false);
      return;
    }
    stopMicRef.current = monitor.stop;
    setIsTestingMic(true);
    await refreshDevices();
  };

  return (
    <div
      role="dialog"
      aria-label="Sound and audio device controls"
      data-testid="sound-control-popover"
      className="omni-notice-enter absolute right-2 top-12 z-30 max-h-[calc(100dvh-4.25rem)] w-[calc(100vw-1rem)] max-w-[360px] overflow-y-auto rounded-2xl border border-[#d9e1f2] bg-white p-4 shadow-[0_22px_50px_-18px_rgba(20,27,58,0.32)] sm:right-6 sm:top-14 dark:border-[#213362] dark:bg-[#0b142e] dark:shadow-slate-950/80"
    >
      {/* Header */}
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-sky-500/15 dark:text-sky-300">
            <Music2 className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Sound &amp; Notes
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {prefs.enabled ? 'Musical chimes active' : 'Sounds muted'} ·{' '}
              <span className="font-mono tabular-nums">{Math.round(prefs.volume * 100)}%</span>
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleToggleMaster}
            data-testid="sound-master-toggle"
            aria-label={prefs.enabled ? 'Mute all sounds' : 'Unmute sounds'}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
              prefs.enabled
                ? 'border-indigo-500/30 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:border-sky-400/30 dark:bg-sky-500/15 dark:text-sky-200 dark:hover:bg-sky-500/25'
                : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-[#213362] dark:bg-[#0e1a3a] dark:text-slate-300'
            }`}
          >
            {prefs.enabled ? (
              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {prefs.enabled ? 'On' : 'Muted'}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sound controls"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/10 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Volume Slider */}
      <div className="mb-3.5">
        <div className="mb-1 flex items-center justify-between text-[11px] font-medium text-slate-600 dark:text-slate-300">
          <label htmlFor="omni-sound-volume">Chime volume</label>
          <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {Math.round(prefs.volume * 100)}%
          </span>
        </div>
        <input
          id="omni-sound-volume"
          type="range"
          min={0}
          max={100}
          value={Math.round(prefs.volume * 100)}
          onChange={(e) => {
            const v = Number(e.target.value) / 100;
            onChangePrefs({ ...prefs, volume: v, enabled: v > 0 ? prefs.enabled : prefs.enabled });
          }}
          className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-slate-200 accent-indigo-600 dark:bg-[#1e3260] dark:accent-sky-400"
        />
      </div>

      {/* Sound Pack Selector */}
      <div className="mb-3.5 border-t border-slate-100 pt-3 dark:border-[#1c2c57]">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
            Musical Theme
          </span>
          <button
            type="button"
            onClick={() => void unlockAudioEngine().then(() => playSoundEvent('message_receive', true))}
            className="text-[11px] font-medium text-indigo-600 hover:underline dark:text-sky-400"
          >
            Preview chime
          </button>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {SOUND_PACKS.map((pack) => {
            const selected = prefs.pack === pack.id;
            return (
              <button
                key={pack.id}
                type="button"
                data-testid={`sound-pack-${pack.id}`}
                onClick={() => handleSelectPack(pack.id)}
                className={`flex flex-col items-start rounded-xl border px-2.5 py-2 text-left transition-all active:scale-[0.98] ${
                  selected
                    ? 'border-indigo-500/45 bg-indigo-50/80 text-indigo-950 dark:border-sky-400/50 dark:bg-sky-500/15 dark:text-sky-100'
                    : 'border-slate-200/90 bg-slate-50/50 text-slate-700 hover:border-slate-300 hover:bg-white dark:border-[#1e305e] dark:bg-[#0d1836] dark:text-slate-200 dark:hover:border-[#2e4885]'
                }`}
              >
                <span className="text-xs font-semibold leading-tight">{pack.name}</span>
                <span className="mt-0.5 text-[10px] leading-snug text-slate-500 dark:text-slate-400">
                  {pack.tagline}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Playful Pentatonic Mini-Keyboard */}
      <div className="mb-3.5 border-t border-slate-100 pt-3 dark:border-[#1c2c57]">
        <div className="mb-1.5 flex items-center justify-between">
          <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
            Playful Note Pad
          </span>
          <span className="text-[10px] text-slate-500 dark:text-slate-400">Tap to play</span>
        </div>
        <div className="grid grid-cols-8 gap-1" role="group" aria-label="Playful musical notes">
          {PLAYFUL_SCALE_NOTES.map((n, idx) => {
            const active = activeNoteIdx === idx;
            return (
              <button
                key={n.label}
                type="button"
                data-testid={`sound-note-key-${idx}`}
                onClick={() => handleTapNote(idx)}
                title={`${n.label} (${n.solfege})`}
                className={`flex h-11 flex-col items-center justify-center rounded-lg border text-[10px] font-semibold transition-transform duration-75 active:scale-95 ${
                  active
                    ? 'border-indigo-600 bg-indigo-600 text-white shadow-sm dark:border-sky-400 dark:bg-sky-400 dark:text-slate-950'
                    : 'border-slate-200 bg-gradient-to-b from-white to-slate-50 text-slate-700 hover:border-indigo-300 hover:text-indigo-700 dark:border-[#24396d] dark:from-[#12224a] dark:to-[#0c1733] dark:text-slate-200 dark:hover:border-sky-400/60 dark:hover:text-sky-200'
                }`}
              >
                <span>{n.solfege}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Ambient Soundscape */}
      <div className="mb-3.5 border-t border-slate-100 pt-3 dark:border-[#1c2c57]">
        <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
          <Waves className="h-3.5 w-3.5 text-indigo-600 dark:text-sky-400" aria-hidden="true" />
          <span>Ambient Focus Bed</span>
        </div>
        <div className="flex flex-wrap gap-1">
          {AMBIENT_PAD_PRESETS.map((preset) => {
            const selected = prefs.ambientPreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleSelectAmbient(preset.id)}
                className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
                  selected
                    ? 'border-indigo-500/45 bg-indigo-50 text-indigo-700 dark:border-sky-400/50 dark:bg-sky-500/20 dark:text-sky-200'
                    : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-[#1e305e] dark:text-slate-300 dark:hover:bg-white/5'
                }`}
              >
                {preset.name}
              </button>
            );
          })}
        </div>
      </div>

      {/* Real Device Audio Integration */}
      <div className="mb-3 border-t border-slate-100 pt-3 dark:border-[#1c2c57]">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
            <Headphones className="h-3.5 w-3.5 text-indigo-600 dark:text-sky-400" aria-hidden="true" />
            <span>Audio Devices</span>
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400" data-testid="audio-permission-status">
            {PERMISSION_LABEL[permState]}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={isRequestingPerm || permState === 'unsupported'}
            onClick={() => void handleRequestPermission()}
            data-testid="request-audio-permission-btn"
            className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-semibold text-slate-800 transition-colors hover:bg-slate-100 disabled:opacity-50 dark:border-[#243a70] dark:bg-[#101e42] dark:text-slate-100 dark:hover:bg-[#162856]"
          >
            <Mic className="h-3.5 w-3.5" aria-hidden="true" />
            {isRequestingPerm
              ? 'Requesting…'
              : permState === 'granted'
                ? 'Refresh Devices'
                : 'Allow Audio Devices'}
          </button>
          <button
            type="button"
            onClick={() => void handleToggleMicTest()}
            className={`inline-flex h-8 items-center justify-center gap-1 rounded-lg border px-2.5 text-[11px] font-semibold transition-colors ${
              isTestingMic
                ? 'border-emerald-500/40 bg-emerald-50 text-emerald-700 dark:border-emerald-400/40 dark:bg-emerald-500/15 dark:text-emerald-200'
                : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-[#243a70] dark:text-slate-200 dark:hover:bg-white/5'
            }`}
          >
            {isTestingMic ? (
              <>
                <MicOff className="h-3.5 w-3.5" aria-hidden="true" /> Stop
              </>
            ) : (
              <>
                <Mic className="h-3.5 w-3.5" aria-hidden="true" /> Test Mic
              </>
            )}
          </button>
        </div>

        {isTestingMic && (
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-[#1b2d59]">
            <div
              className="h-full rounded-full bg-emerald-500 transition-[width] duration-75 dark:bg-emerald-400"
              style={{ width: `${Math.round(micLevel * 100)}%` }}
            />
          </div>
        )}

        {permMessage && (
          <p className="mt-1.5 text-[11px] leading-snug text-slate-600 dark:text-slate-300">
            {permMessage}
          </p>
        )}

        {(outputs.length > 0 || inputs.length > 0) && (
          <div className="mt-2 space-y-1.5">
            {outputs.length > 0 && (
              <label className="block">
                <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                  Output speaker {canRouteOutput ? '' : '(browser default)'}
                </span>
                <select
                  aria-label="Audio output device"
                  value={prefs.outputDeviceId}
                  onChange={(e) => onChangePrefs({ ...prefs, outputDeviceId: e.target.value })}
                  className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] text-slate-800 focus:border-indigo-500 focus:outline-none dark:border-[#243a70] dark:bg-[#0d1836] dark:text-slate-100"
                >
                  <option value="default">System default output</option>
                  {outputs.map((d) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {inputs.length > 0 && (
              <label className="block">
                <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                  Input microphone {labelsAvailable ? '' : '(allow access for names)'}
                </span>
                <select
                  aria-label="Audio input microphone"
                  value={prefs.inputDeviceId}
                  onChange={(e) => onChangePrefs({ ...prefs, inputDeviceId: e.target.value })}
                  className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] text-slate-800 focus:border-indigo-500 focus:outline-none dark:border-[#243a70] dark:bg-[#0d1836] dark:text-slate-100"
                >
                  <option value="default">System default microphone</option>
                  {inputs.map((d) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}
      </div>

      {/* Footer Link to Plugins Hub */}
      <div className="border-t border-slate-100 pt-2.5 dark:border-[#1c2c57]">
        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenPlugins('audio');
          }}
          className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 text-xs font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-sky-500/20 dark:text-sky-200 dark:hover:bg-sky-500/30"
        >
          <Plug className="h-3.5 w-3.5" aria-hidden="true" />
          Manage Sound &amp; Custom Plugins
        </button>
      </div>
    </div>
  );
}
