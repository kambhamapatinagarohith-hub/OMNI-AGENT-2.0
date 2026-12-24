import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEFAULT_SOUND_PREFERENCES,
  PLAYFUL_SCALE_NOTES,
  SOUND_EVENT_META,
  buildSoundEventPattern,
  getScaleNoteFrequency,
  isSafeAudioDeviceId,
  sanitizeSoundPreferences,
  type SoundEventId,
} from '../soundEngine.ts';
import {
  buildDefaultBuiltInPlugins,
  createCustomPlugin,
  exportPluginsBundle,
  getPluginStats,
  importPluginsBundle,
  mergeStoredPlugins,
  resolvePluginEndpoint,
  validateCustomPluginInput,
  validatePluginEndpointUrl,
} from '../pluginsRegistry.ts';

describe('soundEngine pure musical logic', () => {
  it('computes accurate pentatonic frequencies with octave transposition and clamping', () => {
    assert.equal(getScaleNoteFrequency(0, 0), PLAYFUL_SCALE_NOTES[0].frequencyHz);
    assert.equal(getScaleNoteFrequency(-5, 0), PLAYFUL_SCALE_NOTES[0].frequencyHz);
    assert.equal(
      getScaleNoteFrequency(99, 0),
      PLAYFUL_SCALE_NOTES[PLAYFUL_SCALE_NOTES.length - 1].frequencyHz
    );
    const octaveUp = getScaleNoteFrequency(0, 12);
    assert.ok(Math.abs(octaveUp - PLAYFUL_SCALE_NOTES[0].frequencyHz * 2) < 0.05);
  });

  it('sanitizes sound preferences safely with clamped volume and valid defaults', () => {
    const clean = sanitizeSoundPreferences({
      enabled: false,
      volume: 5.2,
      ambientVolume: -1,
      pack: 'nonexistent',
      ambientPreset: 'invalid',
      outputDeviceId: 'bad\r\ndevice',
      events: { click: true, unknown: false },
    });
    assert.equal(clean.enabled, false);
    assert.equal(clean.volume, 1);
    assert.equal(clean.ambientVolume, 0);
    assert.equal(clean.pack, DEFAULT_SOUND_PREFERENCES.pack);
    assert.equal(clean.ambientPreset, 'off');
    assert.equal(clean.outputDeviceId, 'default');
    assert.equal(clean.events.click, true);
    assert.equal(clean.events.message_receive, true);
  });

  it('rejects unsafe audio device IDs', () => {
    assert.equal(isSafeAudioDeviceId('default'), true);
    assert.equal(isSafeAudioDeviceId('hw-mic-01'), true);
    assert.equal(isSafeAudioDeviceId('<script>'), false);
    assert.equal(isSafeAudioDeviceId(''), false);
  });

  it('builds non-empty musical note patterns for every sound event', () => {
    const events = Object.keys(SOUND_EVENT_META) as SoundEventId[];
    for (const ev of events) {
      const steps = buildSoundEventPattern(ev);
      assert.ok(steps.length >= 1, `Expected steps for ${ev}`);
      for (const s of steps) {
        assert.ok(s.noteIndex >= 0 && s.noteIndex < PLAYFUL_SCALE_NOTES.length);
        assert.ok(s.delayMs >= 0);
        assert.ok(s.durationMs > 0);
        assert.ok(s.velocity > 0 && s.velocity <= 1);
      }
    }
  });
});

describe('pluginsRegistry validation, CRUD, and security', () => {
  it('validates plugin URLs strictly (HTTPS or localhost only)', () => {
    assert.equal(validatePluginEndpointUrl('https://hooks.slack.com/services/a/b').valid, true);
    assert.equal(validatePluginEndpointUrl('http://localhost:8080/mcp').valid, true);
    assert.equal(validatePluginEndpointUrl('http://127.0.0.1:4000/hook').valid, true);
    assert.equal(validatePluginEndpointUrl('javascript:alert(1)').valid, false);
    assert.equal(validatePluginEndpointUrl('data:text/html,hi').valid, false);
    assert.equal(validatePluginEndpointUrl('http://example.com/hook').valid, false);
    assert.equal(validatePluginEndpointUrl('https://user:pass@example.com').valid, false);
    assert.equal(validatePluginEndpointUrl('https://169.254.169.254/latest/meta-data').valid, false);
  });

  it('rejects invalid custom plugin names and restricted headers', () => {
    const bad = validateCustomPluginInput({
      name: 'x',
      category: 'webhooks',
      description: 'desc',
      endpointUrl: 'javascript:alert(1)',
      headerName: 'Cookie',
    });
    assert.equal(bad.valid, false);
    assert.ok(bad.errors.length >= 3);
  });

  it('creates custom plugins, merges with built-ins, and exports/imports cleanly without secrets', () => {
    const created = createCustomPlugin({
      name: 'Team Discord Chime',
      category: 'webhooks',
      description: 'Posts OMNI milestones to our Discord channel.',
      endpointUrl: 'https://discord.com/api/webhooks/123/abc',
      headerName: 'X-Custom-Token',
      triggers: ['saved', 'astro_chime'],
    });
    assert.ok(created.plugin);
    assert.equal(resolvePluginEndpoint(created.plugin), 'https://discord.com/api/webhooks/123/abc');

    const withVolatileSecret = {
      ...created.plugin,
      config: { ...created.plugin.config, headerValue: 'SUPER_SECRET_DO_NOT_EXPORT' },
    };

    const all = [withVolatileSecret, ...buildDefaultBuiltInPlugins()];
    const stats = getPluginStats(all);
    assert.equal(stats.custom, 1);
    assert.ok(stats.total > 5);

    const bundle = exportPluginsBundle(all);
    assert.equal(bundle.includes('SUPER_SECRET_DO_NOT_EXPORT'), false);

    const imported = importPluginsBundle(bundle, buildDefaultBuiltInPlugins());
    assert.ok(imported.plugins);
    assert.ok(imported.plugins.some((p) => p.name === 'Team Discord Chime'));

    const badImport = importPluginsBundle('{not-json', []);
    assert.ok(badImport.error);

    const merged = mergeStoredPlugins([{ id: 'builtin_sound_chimes', enabled: false }]);
    const chime = merged.find((p) => p.id === 'builtin_sound_chimes');
    assert.equal(chime?.enabled, false);
  });
});
