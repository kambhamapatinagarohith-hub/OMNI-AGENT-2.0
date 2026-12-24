/**
 * OMNI 2.0 Musical Notification & Device Audio Engine
 * Pure Web Audio API synthesizer + real browser audio device & permission manager.
 * Zero external audio file dependencies — crisp, warm, playful music notes everywhere.
 */

import { computeAudioLevel } from './audio.ts';

export type SoundPackId = 'marimba' | 'rhodes' | 'harp' | 'celesta' | 'minimal';

export type SoundEventId =
  | 'message_send'
  | 'message_receive'
  | 'click'
  | 'nav'
  | 'success'
  | 'saved'
  | 'error'
  | 'notification'
  | 'astro_chime'
  | 'plugin_toggle';

export type AmbientPadPresetId = 'off' | 'dawn' | 'cosmic' | 'forest' | 'crystal';

export type AudioPermissionState = 'granted' | 'prompt' | 'denied' | 'unsupported' | 'unknown';

export interface SoundPackDefinition {
  id: SoundPackId;
  name: string;
  tagline: string;
  waveform: OscillatorType;
  overtoneWaveform: OscillatorType;
  overtoneRatio: number;
  overtoneGain: number;
  attackSec: number;
  decaySec: number;
  filterHz: number;
  pitchOffsetSemitones: number;
  accentColor: string;
}

export interface SoundNoteStep {
  /** Semitone index into the playful C-major pentatonic scale (or direct Hz override). */
  noteIndex: number;
  /** Delay from event start in milliseconds. */
  delayMs: number;
  /** Note duration in milliseconds. */
  durationMs: number;
  /** Relative velocity 0..1. */
  velocity: number;
}

export interface SoundPreferences {
  enabled: boolean;
  volume: number; // 0..1
  pack: SoundPackId;
  outputDeviceId: string;
  inputDeviceId: string;
  ambientPreset: AmbientPadPresetId;
  ambientVolume: number; // 0..1
  keyboardNotesEnabled: boolean;
  events: Record<SoundEventId, boolean>;
}

export interface AudioDeviceInfo {
  deviceId: string;
  label: string;
  kind: 'audioinput' | 'audiooutput';
  isDefault: boolean;
}

export interface PlayfulScaleNote {
  label: string;
  solfege: string;
  midi: number;
  frequencyHz: number;
}

/** Uplifting C5 -> E6 major pentatonic scale — every combination sounds musical and joyful. */
export const PLAYFUL_SCALE_NOTES: ReadonlyArray<PlayfulScaleNote> = [
  { label: 'C5', solfege: 'Do', midi: 72, frequencyHz: 523.25 },
  { label: 'D5', solfege: 'Re', midi: 74, frequencyHz: 587.33 },
  { label: 'E5', solfege: 'Mi', midi: 76, frequencyHz: 659.25 },
  { label: 'G5', solfege: 'Sol', midi: 79, frequencyHz: 783.99 },
  { label: 'A5', solfege: 'La', midi: 81, frequencyHz: 880.0 },
  { label: 'C6', solfege: 'Do', midi: 84, frequencyHz: 1046.5 },
  { label: 'D6', solfege: 'Re', midi: 86, frequencyHz: 1174.66 },
  { label: 'E6', solfege: 'Mi', midi: 88, frequencyHz: 1318.51 },
];

export const SOUND_PACKS: ReadonlyArray<SoundPackDefinition> = [
  {
    id: 'marimba',
    name: 'Crystal Marimba',
    tagline: 'Playful warm wood-bell notes',
    waveform: 'sine',
    overtoneWaveform: 'triangle',
    overtoneRatio: 3.98,
    overtoneGain: 0.22,
    attackSec: 0.005,
    decaySec: 0.34,
    filterHz: 3800,
    pitchOffsetSemitones: 0,
    accentColor: '#6366f1',
  },
  {
    id: 'rhodes',
    name: 'Warm Rhodes',
    tagline: 'Soft electric piano chords',
    waveform: 'triangle',
    overtoneWaveform: 'sine',
    overtoneRatio: 2,
    overtoneGain: 0.28,
    attackSec: 0.012,
    decaySec: 0.56,
    filterHz: 2200,
    pitchOffsetSemitones: -12,
    accentColor: '#2563eb',
  },
  {
    id: 'harp',
    name: 'Soft Harp',
    tagline: 'Gentle plucked arpeggios',
    waveform: 'triangle',
    overtoneWaveform: 'sine',
    overtoneRatio: 3,
    overtoneGain: 0.16,
    attackSec: 0.008,
    decaySec: 0.68,
    filterHz: 3200,
    pitchOffsetSemitones: 0,
    accentColor: '#0ea5e9',
  },
  {
    id: 'celesta',
    name: 'Celesta Chime',
    tagline: 'Sparkling music-box tones',
    waveform: 'sine',
    overtoneWaveform: 'sine',
    overtoneRatio: 2.005,
    overtoneGain: 0.32,
    attackSec: 0.004,
    decaySec: 0.72,
    filterHz: 5400,
    pitchOffsetSemitones: 12,
    accentColor: '#8b5cf6',
  },
  {
    id: 'minimal',
    name: 'Minimal Ping',
    tagline: 'Clean subtle studio ticks',
    waveform: 'sine',
    overtoneWaveform: 'sine',
    overtoneRatio: 1.5,
    overtoneGain: 0.08,
    attackSec: 0.006,
    decaySec: 0.18,
    filterHz: 2800,
    pitchOffsetSemitones: 0,
    accentColor: '#14b8a6',
  },
];

export const SOUND_EVENT_META: Record<
  SoundEventId,
  { label: string; description: string }
> = {
  message_send: { label: 'Message sent', description: 'Crisp upward pluck when sending a prompt' },
  message_receive: { label: 'AI reply received', description: 'Warm harmonic chime when a reply completes' },
  saved: { label: 'Creation saved', description: 'Joyful rising arpeggio when assets persist' },
  success: { label: 'Success notice', description: 'Bright major triad confirmation' },
  notification: { label: 'Notifications', description: 'Gentle two-note bell for alerts' },
  astro_chime: { label: 'OMNI Astro chime', description: 'Celestial shimmering fifth for chart reveals' },
  plugin_toggle: { label: 'Plugin switch', description: 'Tactile toggle pop when enabling plugins' },
  nav: { label: 'Navigation', description: 'Soft airy tap when switching studios' },
  click: { label: 'Button taps', description: 'Subtle micro-note on interactive taps' },
  error: { label: 'Errors & warnings', description: 'Low mellow double-tone alert' },
};

export const AMBIENT_PAD_PRESETS: ReadonlyArray<{
  id: AmbientPadPresetId;
  name: string;
  description: string;
  freqs: number[];
  filterHz: number;
  lfoHz: number;
}> = [
  { id: 'off', name: 'Off', description: 'Silence ambient soundscape', freqs: [], filterHz: 400, lfoHz: 0.1 },
  {
    id: 'dawn',
    name: 'Warm Dawn',
    description: 'Soft Cmaj7 harmonic glow',
    freqs: [130.81, 164.81, 196.0, 246.94],
    filterHz: 520,
    lfoHz: 0.08,
  },
  {
    id: 'cosmic',
    name: 'Astral Fifths',
    description: 'Deep airy focus bed for OMNI Astro',
    freqs: [110.0, 164.81, 220.0, 329.63],
    filterHz: 460,
    lfoHz: 0.06,
  },
  {
    id: 'forest',
    name: 'Calm Meadow',
    description: 'Grounded Fmaj9 gentle hum',
    freqs: [174.61, 220.0, 261.63, 329.63],
    filterHz: 600,
    lfoHz: 0.11,
  },
  {
    id: 'crystal',
    name: 'Crystal Study',
    description: 'Bright open fifth shimmer',
    freqs: [196.0, 293.66, 392.0, 493.88],
    filterHz: 780,
    lfoHz: 0.09,
  },
];

export const DEFAULT_SOUND_PREFERENCES: SoundPreferences = {
  enabled: true,
  volume: 0.55,
  pack: 'marimba',
  outputDeviceId: 'default',
  inputDeviceId: 'default',
  ambientPreset: 'off',
  ambientVolume: 0.2,
  keyboardNotesEnabled: false,
  events: {
    message_send: true,
    message_receive: true,
    click: false,
    nav: true,
    success: true,
    saved: true,
    error: true,
    notification: true,
    astro_chime: true,
    plugin_toggle: true,
  },
};

const VALID_PACK_IDS = new Set<SoundPackId>(SOUND_PACKS.map((p) => p.id));
const VALID_AMBIENT_IDS = new Set<AmbientPadPresetId>(AMBIENT_PAD_PRESETS.map((p) => p.id));
const VALID_EVENT_IDS = Object.keys(SOUND_EVENT_META) as SoundEventId[];

export function getScaleNoteFrequency(noteIndex: number, semitoneOffset = 0): number {
  const safeIndex = Math.max(0, Math.min(PLAYFUL_SCALE_NOTES.length - 1, Math.round(noteIndex)));
  const baseHz = PLAYFUL_SCALE_NOTES[safeIndex].frequencyHz;
  if (!Number.isFinite(semitoneOffset) || semitoneOffset === 0) return baseHz;
  return Number((baseHz * Math.pow(2, semitoneOffset / 12)).toFixed(2));
}

export function getSoundPack(packId: SoundPackId): SoundPackDefinition {
  return SOUND_PACKS.find((p) => p.id === packId) ?? SOUND_PACKS[0];
}

export function isSafeAudioDeviceId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 256 && !/[\r\n<>]/.test(value);
}

export function sanitizeSoundPreferences(raw: unknown): SoundPreferences {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const rawEvents =
    src.events && typeof src.events === 'object' ? (src.events as Record<string, unknown>) : {};

  const events = { ...DEFAULT_SOUND_PREFERENCES.events };
  for (const key of VALID_EVENT_IDS) {
    if (typeof rawEvents[key] === 'boolean') {
      events[key] = rawEvents[key];
    }
  }

  const volumeNum = typeof src.volume === 'number' && Number.isFinite(src.volume)
    ? Math.max(0, Math.min(1, src.volume))
    : DEFAULT_SOUND_PREFERENCES.volume;

  const ambientVolumeNum =
    typeof src.ambientVolume === 'number' && Number.isFinite(src.ambientVolume)
      ? Math.max(0, Math.min(1, src.ambientVolume))
      : DEFAULT_SOUND_PREFERENCES.ambientVolume;

  const pack =
    typeof src.pack === 'string' && VALID_PACK_IDS.has(src.pack as SoundPackId)
      ? (src.pack as SoundPackId)
      : DEFAULT_SOUND_PREFERENCES.pack;

  const ambientPreset =
    typeof src.ambientPreset === 'string' && VALID_AMBIENT_IDS.has(src.ambientPreset as AmbientPadPresetId)
      ? (src.ambientPreset as AmbientPadPresetId)
      : DEFAULT_SOUND_PREFERENCES.ambientPreset;

  return {
    enabled: typeof src.enabled === 'boolean' ? src.enabled : DEFAULT_SOUND_PREFERENCES.enabled,
    volume: volumeNum,
    pack,
    outputDeviceId: isSafeAudioDeviceId(src.outputDeviceId) ? src.outputDeviceId : 'default',
    inputDeviceId: isSafeAudioDeviceId(src.inputDeviceId) ? src.inputDeviceId : 'default',
    ambientPreset,
    ambientVolume: ambientVolumeNum,
    keyboardNotesEnabled:
      typeof src.keyboardNotesEnabled === 'boolean'
        ? src.keyboardNotesEnabled
        : DEFAULT_SOUND_PREFERENCES.keyboardNotesEnabled,
    events,
  };
}

export function buildSoundEventPattern(event: SoundEventId): SoundNoteStep[] {
  switch (event) {
    case 'message_send':
      return [
        { noteIndex: 1, delayMs: 0, durationMs: 110, velocity: 0.45 },
        { noteIndex: 3, delayMs: 55, durationMs: 160, velocity: 0.58 },
      ];
    case 'message_receive':
      return [
        { noteIndex: 0, delayMs: 0, durationMs: 180, velocity: 0.45 },
        { noteIndex: 2, delayMs: 70, durationMs: 220, velocity: 0.55 },
        { noteIndex: 3, delayMs: 140, durationMs: 280, velocity: 0.5 },
        { noteIndex: 5, delayMs: 215, durationMs: 420, velocity: 0.65 },
      ];
    case 'saved':
      return [
        { noteIndex: 0, delayMs: 0, durationMs: 140, velocity: 0.48 },
        { noteIndex: 2, delayMs: 65, durationMs: 160, velocity: 0.55 },
        { noteIndex: 4, delayMs: 130, durationMs: 200, velocity: 0.6 },
        { noteIndex: 5, delayMs: 195, durationMs: 360, velocity: 0.68 },
      ];
    case 'success':
      return [
        { noteIndex: 2, delayMs: 0, durationMs: 150, velocity: 0.5 },
        { noteIndex: 5, delayMs: 75, durationMs: 300, velocity: 0.64 },
      ];
    case 'notification':
      return [
        { noteIndex: 3, delayMs: 0, durationMs: 190, velocity: 0.52 },
        { noteIndex: 4, delayMs: 115, durationMs: 280, velocity: 0.46 },
      ];
    case 'astro_chime':
      return [
        { noteIndex: 0, delayMs: 0, durationMs: 480, velocity: 0.42 },
        { noteIndex: 3, delayMs: 90, durationMs: 520, velocity: 0.48 },
        { noteIndex: 5, delayMs: 180, durationMs: 620, velocity: 0.52 },
        { noteIndex: 7, delayMs: 290, durationMs: 780, velocity: 0.44 },
      ];
    case 'plugin_toggle':
      return [
        { noteIndex: 2, delayMs: 0, durationMs: 100, velocity: 0.46 },
        { noteIndex: 5, delayMs: 48, durationMs: 180, velocity: 0.56 },
      ];
    case 'nav':
      return [{ noteIndex: 3, delayMs: 0, durationMs: 110, velocity: 0.28 }];
    case 'click':
      return [{ noteIndex: 4, delayMs: 0, durationMs: 70, velocity: 0.22 }];
    case 'error':
      return [
        { noteIndex: 1, delayMs: 0, durationMs: 170, velocity: 0.45 },
        { noteIndex: 0, delayMs: 140, durationMs: 260, velocity: 0.42 },
      ];
  }
}

export function getSoundStorageKey(scope = 'default'): string {
  const clean = scope.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'default';
  return `omni2.soundPrefs.v1.${clean}`;
}

export function loadSoundPreferences(scope = 'default'): SoundPreferences {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_SOUND_PREFERENCES, events: { ...DEFAULT_SOUND_PREFERENCES.events } };
  }
  try {
    const raw = window.localStorage.getItem(getSoundStorageKey(scope));
    if (!raw) {
      return { ...DEFAULT_SOUND_PREFERENCES, events: { ...DEFAULT_SOUND_PREFERENCES.events } };
    }
    return sanitizeSoundPreferences(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_SOUND_PREFERENCES, events: { ...DEFAULT_SOUND_PREFERENCES.events } };
  }
}

export function saveSoundPreferences(prefs: SoundPreferences, scope = 'default'): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(
      getSoundStorageKey(scope),
      JSON.stringify(sanitizeSoundPreferences(prefs))
    );
  } catch {
    // Storage quota or private mode — keep running cleanly in memory.
  }
}

type AudioContextWithSink = AudioContext & {
  setSinkId?: (deviceId: string) => Promise<void>;
};

let sharedCtx: AudioContextWithSink | null = null;
let sharedMasterGain: GainNode | null = null;
let activePrefs: SoundPreferences = {
  ...DEFAULT_SOUND_PREFERENCES,
  events: { ...DEFAULT_SOUND_PREFERENCES.events },
};
let lastKeyNoteIdx = 0;

let ambientNodes: {
  oscs: OscillatorNode[];
  lfo: OscillatorNode;
  gain: GainNode;
  preset: AmbientPadPresetId;
} | null = null;

type PrefListener = (prefs: SoundPreferences) => void;
const prefListeners = new Set<PrefListener>();

type SoundVisualListener = (event: SoundEventId | 'note', noteIndex: number) => void;
const visualListeners = new Set<SoundVisualListener>();

export function subscribeSoundPreferences(listener: PrefListener): () => void {
  prefListeners.add(listener);
  return () => {
    prefListeners.delete(listener);
  };
}

export function subscribeSoundVisualPulse(listener: SoundVisualListener): () => void {
  visualListeners.add(listener);
  return () => {
    visualListeners.delete(listener);
  };
}

export function getActiveSoundPreferences(): SoundPreferences {
  return activePrefs;
}

export function setActiveSoundPreferences(next: SoundPreferences, scope = 'default'): void {
  const sanitized = sanitizeSoundPreferences(next);
  activePrefs = sanitized;
  saveSoundPreferences(sanitized, scope);
  if (sharedMasterGain && sharedCtx) {
    sharedMasterGain.gain.setTargetAtTime(sanitized.volume * 0.42, sharedCtx.currentTime, 0.025);
  }
  if (sanitized.outputDeviceId) {
    void applyAudioOutputSink(sanitized.outputDeviceId);
  }
  syncAmbientPad(sanitized);
  prefListeners.forEach((fn) => fn(sanitized));
}

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

function ensureAudioContext(): AudioContextWithSink | null {
  const Ctor = getAudioContextCtor();
  if (!Ctor) return null;
  if (!sharedCtx || sharedCtx.state === 'closed') {
    sharedCtx = new Ctor() as AudioContextWithSink;
    sharedMasterGain = sharedCtx.createGain();
    sharedMasterGain.gain.value = activePrefs.volume * 0.42;
    sharedMasterGain.connect(sharedCtx.destination);
    if (activePrefs.outputDeviceId && activePrefs.outputDeviceId !== 'default') {
      void applyAudioOutputSink(activePrefs.outputDeviceId);
    }
  }
  return sharedCtx;
}

export async function unlockAudioEngine(): Promise<boolean> {
  const ctx = ensureAudioContext();
  if (!ctx) return false;
  if (ctx.state === 'suspended') {
    try {
      await ctx.resume();
    } catch {
      return false;
    }
  }
  if (activePrefs.ambientPreset !== 'off' && !ambientNodes) {
    syncAmbientPad(activePrefs);
  }
  return ctx.state === 'running';
}

function triggerTone(
  ctx: AudioContext,
  destination: AudioNode,
  freqHz: number,
  pack: SoundPackDefinition,
  startAt: number,
  durationSec: number,
  velocity: number
): void {
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(pack.filterHz, startAt);

  const env = ctx.createGain();
  const peak = Math.max(0.001, Math.min(1, velocity)) * 0.55;
  const decayTotal = Math.max(durationSec, pack.decaySec);
  env.gain.setValueAtTime(0.0001, startAt);
  env.gain.linearRampToValueAtTime(peak, startAt + pack.attackSec);
  env.gain.exponentialRampToValueAtTime(0.0001, startAt + decayTotal);

  const osc1 = ctx.createOscillator();
  osc1.type = pack.waveform;
  osc1.frequency.setValueAtTime(freqHz, startAt);

  const osc2 = ctx.createOscillator();
  osc2.type = pack.overtoneWaveform;
  osc2.frequency.setValueAtTime(freqHz * pack.overtoneRatio, startAt);

  const osc2Gain = ctx.createGain();
  osc2Gain.gain.setValueAtTime(pack.overtoneGain, startAt);

  osc1.connect(filter);
  osc2.connect(osc2Gain);
  osc2Gain.connect(filter);
  filter.connect(env);
  env.connect(destination);

  osc1.start(startAt);
  osc2.start(startAt);
  const stopAt = startAt + decayTotal + 0.04;
  osc1.stop(stopAt);
  osc2.stop(stopAt);
}

export function playNotePreview(noteIndex: number, packOverride?: SoundPackId): void {
  if (typeof window === 'undefined') return;
  const ctx = ensureAudioContext();
  if (!ctx || !sharedMasterGain) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
  const pack = getSoundPack(packOverride ?? activePrefs.pack);
  const freq = getScaleNoteFrequency(noteIndex, pack.pitchOffsetSemitones);
  const now = ctx.currentTime + 0.005;
  sharedMasterGain.gain.setTargetAtTime(Math.max(0.12, activePrefs.volume) * 0.45, now, 0.01);
  triggerTone(ctx, sharedMasterGain, freq, pack, now, pack.decaySec, 0.72);
  visualListeners.forEach((fn) => fn('note', noteIndex));
}

export function playSoundEvent(event: SoundEventId, force = false): void {
  if (typeof window === 'undefined') return;
  if (!force && (!activePrefs.enabled || !activePrefs.events[event])) return;
  if (!force && activePrefs.volume <= 0.001) return;

  const ctx = ensureAudioContext();
  if (!ctx || !sharedMasterGain) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }

  const pack = getSoundPack(activePrefs.pack);
  const pattern = buildSoundEventPattern(event);
  const now = ctx.currentTime + 0.006;

  // Error tone uses a calmer lower offset regardless of bright pack
  const semitoneShift = event === 'error' ? Math.min(pack.pitchOffsetSemitones, -12) : pack.pitchOffsetSemitones;

  for (const step of pattern) {
    const freq = getScaleNoteFrequency(step.noteIndex, semitoneShift);
    triggerTone(
      ctx,
      sharedMasterGain,
      freq,
      pack,
      now + step.delayMs / 1000,
      step.durationMs / 1000,
      step.velocity
    );
  }
  visualListeners.forEach((fn) => fn(event, pattern[pattern.length - 1]?.noteIndex ?? 0));
}

export function playKeyboardTick(): void {
  if (!activePrefs.enabled || !activePrefs.keyboardNotesEnabled) return;
  const idx = lastKeyNoteIdx % PLAYFUL_SCALE_NOTES.length;
  lastKeyNoteIdx = (lastKeyNoteIdx + 1) % PLAYFUL_SCALE_NOTES.length;
  const ctx = ensureAudioContext();
  if (!ctx || !sharedMasterGain || ctx.state !== 'running') return;
  const pack = getSoundPack(activePrefs.pack);
  const freq = getScaleNoteFrequency(idx, pack.pitchOffsetSemitones);
  triggerTone(ctx, sharedMasterGain, freq, pack, ctx.currentTime + 0.002, 0.14, 0.22);
}

export function stopAmbientPad(): void {
  if (!ambientNodes) return;
  const { oscs, lfo, gain } = ambientNodes;
  ambientNodes = null;
  if (sharedCtx && sharedCtx.state !== 'closed') {
    const now = sharedCtx.currentTime;
    try {
      gain.gain.cancelScheduledValues(now);
      gain.gain.setTargetAtTime(0.0001, now, 0.15);
    } catch {
      // ignore teardown errors
    }
    window.setTimeout(() => {
      try {
        lfo.stop();
        oscs.forEach((o) => o.stop());
        gain.disconnect();
      } catch {
        // already stopped
      }
    }, 550);
  }
}

export function syncAmbientPad(prefs: SoundPreferences = activePrefs): void {
  if (typeof window === 'undefined') return;
  if (prefs.ambientPreset === 'off' || !prefs.enabled) {
    stopAmbientPad();
    return;
  }
  const preset = AMBIENT_PAD_PRESETS.find((p) => p.id === prefs.ambientPreset);
  if (!preset || preset.freqs.length === 0) {
    stopAmbientPad();
    return;
  }
  const ctx = ensureAudioContext();
  if (!ctx || !sharedMasterGain) return;
  if (ctx.state === 'suspended') {
    // Only start oscillators once unlocked so browsers don't warn on autoplay
    return;
  }
  if (ambientNodes && ambientNodes.preset === prefs.ambientPreset) {
    ambientNodes.gain.gain.setTargetAtTime(prefs.ambientVolume * 0.28, ctx.currentTime, 0.18);
    return;
  }
  stopAmbientPad();

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, ctx.currentTime);
  gain.gain.setTargetAtTime(prefs.ambientVolume * 0.28, ctx.currentTime, 0.4);

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(preset.filterHz, ctx.currentTime);
  filter.Q.value = 1.2;

  const lfo = ctx.createOscillator();
  lfo.type = 'sine';
  lfo.frequency.value = preset.lfoHz;
  const lfoGain = ctx.createGain();
  lfoGain.gain.value = 140;
  lfo.connect(lfoGain);
  lfoGain.connect(filter.frequency);

  const oscs: OscillatorNode[] = [];
  preset.freqs.forEach((f, idx) => {
    const osc = ctx.createOscillator();
    osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
    osc.frequency.value = f;
    osc.detune.value = (idx - 1.5) * 4.5;
    const voiceGain = ctx.createGain();
    voiceGain.gain.value = 0.24 / preset.freqs.length;
    osc.connect(voiceGain);
    voiceGain.connect(filter);
    osc.start();
    oscs.push(osc);
  });

  lfo.start();
  filter.connect(gain);
  gain.connect(sharedMasterGain);

  ambientNodes = { oscs, lfo, gain, preset: prefs.ambientPreset };
}

export function supportsOutputSinkSelection(): boolean {
  if (typeof window === 'undefined') return false;
  const ctxCtor = getAudioContextCtor();
  const hasCtxSink = Boolean(ctxCtor && 'setSinkId' in ctxCtor.prototype);
  const hasMediaSink =
    typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype;
  return hasCtxSink || hasMediaSink;
}

let lastAppliedSinkId = 'default';

export async function applyAudioOutputSink(deviceId: string): Promise<{ ok: boolean; note?: string }> {
  if (!isSafeAudioDeviceId(deviceId)) return { ok: false, note: 'Invalid device ID.' };
  if (deviceId === 'default' && lastAppliedSinkId === 'default') {
    return { ok: true };
  }
  const ctx = sharedCtx;
  if (!ctx) return { ok: true, note: 'Will apply when audio starts.' };
  if (typeof ctx.setSinkId !== 'function') {
    return { ok: false, note: 'This browser routes Web Audio through the system default output.' };
  }
  try {
    await ctx.setSinkId(deviceId === 'default' ? '' : deviceId);
    lastAppliedSinkId = deviceId;
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      note: err instanceof Error ? err.message : 'Unable to switch audio output device.',
    };
  }
}

export async function queryAudioPermissionState(): Promise<AudioPermissionState> {
  if (typeof navigator === 'undefined') return 'unsupported';
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
    return 'unsupported';
  }
  if (navigator.permissions && typeof navigator.permissions.query === 'function') {
    try {
      const status = await navigator.permissions.query({
        name: 'microphone' as PermissionName,
      });
      if (status.state === 'granted' || status.state === 'prompt' || status.state === 'denied') {
        return status.state;
      }
    } catch {
      // Safari/some browsers don't support 'microphone' permission query — fall through cleanly.
    }
  }
  return 'unknown';
}

export async function requestAudioDevicePermission(): Promise<{
  state: AudioPermissionState;
  error?: string;
}> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return { state: 'unsupported', error: 'Audio device access is not supported in this browser.' };
  }
  try {
    await unlockAudioEngine();
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    // Release mic immediately once permission is granted so hardware indicator turns off.
    stream.getTracks().forEach((t) => t.stop());
    return { state: 'granted' };
  } catch (err) {
    const domErr = err as { name?: string; message?: string };
    if (domErr?.name === 'NotAllowedError' || domErr?.name === 'PermissionDeniedError') {
      return {
        state: 'denied',
        error: 'Microphone permission was denied. Enable it in your browser site settings to integrate audio devices.',
      };
    }
    if (domErr?.name === 'NotFoundError' || domErr?.name === 'DevicesNotFoundError') {
      return {
        state: 'prompt',
        error: 'No microphone hardware was detected on this device.',
      };
    }
    return {
      state: 'unknown',
      error: domErr?.message || 'Could not request audio device permission.',
    };
  }
}

export async function listAudioDevices(): Promise<{
  inputs: AudioDeviceInfo[];
  outputs: AudioDeviceInfo[];
  labelsAvailable: boolean;
}> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return { inputs: [], outputs: [], labelsAvailable: false };
  }
  try {
    const raw = await navigator.mediaDevices.enumerateDevices();
    const inputs: AudioDeviceInfo[] = [];
    const outputs: AudioDeviceInfo[] = [];
    let labelsAvailable = false;

    for (const dev of raw) {
      if (dev.kind !== 'audioinput' && dev.kind !== 'audiooutput') continue;
      const hasLabel = Boolean(dev.label && dev.label.trim().length > 0);
      if (hasLabel) labelsAvailable = true;
      const entry: AudioDeviceInfo = {
        deviceId: dev.deviceId || 'default',
        label:
          hasLabel
            ? dev.label
            : dev.kind === 'audioinput'
              ? `Microphone ${inputs.length + 1}`
              : `Speaker / Output ${outputs.length + 1}`,
        kind: dev.kind,
        isDefault: dev.deviceId === 'default',
      };
      if (dev.kind === 'audioinput') inputs.push(entry);
      else outputs.push(entry);
    }

    return { inputs, outputs, labelsAvailable };
  } catch {
    return { inputs: [], outputs: [], labelsAvailable: false };
  }
}

/**
 * Starts a real live microphone level meter using AnalyserNode.
 * Returns a stop function that cleanly releases the microphone hardware track.
 */
export async function startMicLevelMonitor(
  deviceId: string | undefined,
  onLevel: (level01: number) => void
): Promise<{ stop: () => void; error?: string }> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return { stop: () => {}, error: 'Microphone monitoring is not supported here.' };
  }
  let stream: MediaStream | null = null;
  let rafId = 0;
  let source: MediaStreamAudioSourceNode | null = null;
  let analyser: AnalyserNode | null = null;
  let stopped = false;

  const stop = () => {
    stopped = true;
    if (rafId) cancelAnimationFrame(rafId);
    try {
      source?.disconnect();
      analyser?.disconnect();
    } catch {
      // ignore
    }
    stream?.getTracks().forEach((t) => t.stop());
    onLevel(0);
  };

  try {
    const ctx = ensureAudioContext();
    if (!ctx) return { stop, error: 'Web Audio API unavailable.' };
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    const constraints: MediaStreamConstraints = {
      audio:
        deviceId && deviceId !== 'default'
          ? { deviceId: { exact: deviceId }, echoCancellation: true, noiseSuppression: true }
          : { echoCancellation: true, noiseSuppression: true },
    };
    stream = await navigator.mediaDevices.getUserMedia(constraints);
    if (stopped) {
      stream.getTracks().forEach((t) => t.stop());
      return { stop };
    }
    source = ctx.createMediaStreamSource(stream);
    analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    source.connect(analyser);

    const buf = new Float32Array(analyser.fftSize);
    const tick = () => {
      if (stopped || !analyser) return;
      analyser.getFloatTimeDomainData(buf);
      onLevel(computeAudioLevel(buf));
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return { stop };
  } catch (err) {
    stop();
    const domErr = err as { name?: string; message?: string };
    return {
      stop,
      error:
        domErr?.name === 'NotAllowedError'
          ? 'Microphone access denied. Please allow access in browser settings.'
          : domErr?.message || 'Unable to start microphone monitor.',
    };
  }
}
