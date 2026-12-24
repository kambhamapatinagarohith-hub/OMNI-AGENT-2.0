import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  Globe,
  Headphones,
  Keyboard,
  Mic,
  MicOff,
  Music2,
  Plug,
  Plus,
  Radio,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Waves,
  Webhook,
  X,
} from 'lucide-react';
import {
  AMBIENT_PAD_PRESETS,
  PLAYFUL_SCALE_NOTES,
  SOUND_EVENT_META,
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
  type SoundEventId,
  type SoundPreferences,
} from '../lib/soundEngine';
import {
  PLUGIN_CATEGORIES,
  PLUGIN_TRIGGER_LABELS,
  createCustomPlugin,
  exportPluginsBundle,
  getPluginStats,
  importPluginsBundle,
  testPluginConnection,
  type OmniPlugin,
  type PluginCategory,
  type PluginTriggerEvent,
} from '../lib/pluginsRegistry';

interface PluginsHubModalProps {
  isOpen: boolean;
  initialTab?: 'all' | 'audio' | 'devices';
  plugins: OmniPlugin[];
  soundPrefs: SoundPreferences;
  onUpdatePlugins: (next: OmniPlugin[]) => void;
  onUpdateSoundPrefs: (next: SoundPreferences) => void;
  onClose: () => void;
  onNotify?: (tone: 'success' | 'warning' | 'error' | 'info', msg: string) => void;
}

type ModalTab = 'all' | PluginCategory | 'devices';

function PluginIcon({ iconKey }: { iconKey: OmniPlugin['iconKey'] }) {
  const cls = 'h-4 w-4';
  switch (iconKey) {
    case 'music':
      return <Music2 className={cls} aria-hidden="true" />;
    case 'waves':
      return <Waves className={cls} aria-hidden="true" />;
    case 'keyboard':
      return <Keyboard className={cls} aria-hidden="true" />;
    case 'mic':
      return <Mic className={cls} aria-hidden="true" />;
    case 'webhook':
      return <Webhook className={cls} aria-hidden="true" />;
    case 'globe':
      return <Globe className={cls} aria-hidden="true" />;
    case 'sparkles':
      return <Sparkles className={cls} aria-hidden="true" />;
    case 'radio':
      return <Radio className={cls} aria-hidden="true" />;
    default:
      return <Plug className={cls} aria-hidden="true" />;
  }
}

const PERM_LABEL: Record<AudioPermissionState, string> = {
  granted: 'Granted',
  prompt: 'Needs permission',
  denied: 'Denied in browser',
  unsupported: 'Unsupported',
  unknown: 'Not checked',
};

export function PluginsHubModal({
  isOpen,
  initialTab = 'all',
  plugins,
  soundPrefs,
  onUpdatePlugins,
  onUpdateSoundPrefs,
  onClose,
  onNotify,
}: PluginsHubModalProps) {
  const [activeTab, setActiveTab] = useState<ModalTab>(initialTab);
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showCustomBuilder, setShowCustomBuilder] = useState(false);
  const [testResults, setTestResults] = useState<
    Record<string, { loading: boolean; ok?: boolean; message?: string }>
  >({});
  const [sessionHeaders, setSessionHeaders] = useState<Record<string, string>>({});
  const [savedNoticeId, setSavedNoticeId] = useState<string | null>(null);

  // Custom plugin builder state
  const [customName, setCustomName] = useState('');
  const [customCategory, setCustomCategory] = useState<PluginCategory>('custom');
  const [customDesc, setCustomDesc] = useState('');
  const [customUrl, setCustomUrl] = useState('');
  const [customHeaderName, setCustomHeaderName] = useState('');
  const [customTriggers, setCustomTriggers] = useState<PluginTriggerEvent[]>(['saved']);
  const [builderErrors, setBuilderErrors] = useState<string[]>([]);

  // Audio Devices state (Devices tab)
  const [permState, setPermState] = useState<AudioPermissionState>('unknown');
  const [permError, setPermError] = useState<string | null>(null);
  const [inputs, setInputs] = useState<AudioDeviceInfo[]>([]);
  const [outputs, setOutputs] = useState<AudioDeviceInfo[]>([]);
  const [isTestingMic, setIsTestingMic] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const stopMicRef = useRef<(() => void) | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setShowCustomBuilder(false);
      setBuilderErrors([]);
    } else {
      stopMicRef.current?.();
      stopMicRef.current = null;
      setIsTestingMic(false);
      setMicLevel(0);
    }
  }, [isOpen, initialTab]);

  const refreshAudio = useCallback(async () => {
    const [p, devs] = await Promise.all([queryAudioPermissionState(), listAudioDevices()]);
    setPermState(p);
    setInputs(devs.inputs);
    setOutputs(devs.outputs);
  }, []);

  useEffect(() => {
    if (isOpen && activeTab === 'devices') {
      void refreshAudio();
    }
  }, [isOpen, activeTab, refreshAudio]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const stats = useMemo(() => getPluginStats(plugins), [plugins]);

  const filteredPlugins = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return plugins.filter((p) => {
      const catMatch =
        activeTab === 'all' ||
        activeTab === 'devices' ||
        (activeTab === 'custom' ? !p.builtIn : p.category === activeTab);
      if (!catMatch) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.author.toLowerCase().includes(q)
      );
    });
  }, [plugins, activeTab, searchQuery]);

  if (!isOpen) return null;

  const handleTogglePlugin = (plugin: OmniPlugin) => {
    const nextEnabled = !plugin.enabled;
    const updated = plugins.map((p) =>
      p.id === plugin.id ? { ...p, enabled: nextEnabled, updatedAt: new Date().toISOString() } : p
    );
    onUpdatePlugins(updated);
    void unlockAudioEngine().then(() => playSoundEvent('plugin_toggle', nextEnabled));

    // Sync built-in audio plugins directly to active soundEngine preferences
    if (plugin.id === 'builtin_sound_chimes') {
      onUpdateSoundPrefs({ ...soundPrefs, enabled: nextEnabled });
    } else if (plugin.id === 'builtin_ambient_pad') {
      const preset = (plugin.config.preset as AmbientPadPresetId) || 'dawn';
      onUpdateSoundPrefs({
        ...soundPrefs,
        enabled: nextEnabled ? true : soundPrefs.enabled,
        ambientPreset: nextEnabled ? preset : 'off',
      });
    } else if (plugin.id === 'builtin_keyboard_notes') {
      onUpdateSoundPrefs({ ...soundPrefs, keyboardNotesEnabled: nextEnabled });
    }
  };

  const handleUpdateConfig = (pluginId: string, key: string, value: string | boolean) => {
    const updated = plugins.map((p) =>
      p.id === pluginId
        ? {
            ...p,
            config: { ...p.config, [key]: value },
            updatedAt: new Date().toISOString(),
          }
        : p
    );
    onUpdatePlugins(updated);

    if (pluginId === 'builtin_ambient_pad' && key === 'preset' && typeof value === 'string') {
      const target = updated.find((p) => p.id === pluginId);
      if (target?.enabled) {
        onUpdateSoundPrefs({
          ...soundPrefs,
          enabled: true,
          ambientPreset: value as AmbientPadPresetId,
        });
      }
    }
    setSavedNoticeId(pluginId);
    window.setTimeout(() => {
      setSavedNoticeId((cur) => (cur === pluginId ? null : cur));
    }, 1500);
  };

  const handleTestPlugin = async (plugin: OmniPlugin) => {
    if (plugin.category === 'audio') {
      await unlockAudioEngine();
      playSoundEvent(plugin.id === 'builtin_ambient_pad' ? 'astro_chime' : 'message_receive', true);
      setTestResults((prev) => ({
        ...prev,
        [plugin.id]: { ok: true, loading: false, message: 'Audio preview played.' },
      }));
      return;
    }
    setTestResults((prev) => ({ ...prev, [plugin.id]: { loading: true } }));
    const res = await testPluginConnection(plugin, sessionHeaders[plugin.id]);
    setTestResults((prev) => ({
      ...prev,
      [plugin.id]: { loading: false, ok: res.ok, message: res.message },
    }));
    playSoundEvent(res.ok ? 'success' : 'error');
  };

  const handleDeletePlugin = (plugin: OmniPlugin) => {
    if (plugin.builtIn) return;
    onUpdatePlugins(plugins.filter((p) => p.id !== plugin.id));
    onNotify?.('info', `Removed plugin "${plugin.name}".`);
    playSoundEvent('nav');
  };

  const handleCreateCustom = () => {
    const result = createCustomPlugin({
      name: customName,
      category: customCategory,
      description: customDesc,
      endpointUrl: customUrl,
      headerName: customHeaderName,
      triggers: customTriggers,
    });
    if (result.errors || !result.plugin) {
      setBuilderErrors(result.errors ?? ['Unable to add plugin.']);
      playSoundEvent('error');
      return;
    }
    onUpdatePlugins([result.plugin, ...plugins]);
    setBuilderErrors([]);
    setCustomName('');
    setCustomDesc('');
    setCustomUrl('');
    setCustomHeaderName('');
    setCustomTriggers(['saved']);
    setShowCustomBuilder(false);
    setActiveTab('all');
    setExpandedId(result.plugin.id);
    playSoundEvent('saved', true);
    onNotify?.('success', `Plugged in "${result.plugin.name}".`);
  };

  const handleExportBundle = () => {
    const json = exportPluginsBundle(plugins);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `omni2-plugins-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    playSoundEvent('saved');
    onNotify?.('success', 'Exported plugins bundle.');
  };

  const handleImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    const res = importPluginsBundle(text, plugins);
    if (res.error || !res.plugins) {
      onNotify?.('error', res.error ?? 'Import failed.');
      playSoundEvent('error');
      return;
    }
    onUpdatePlugins(res.plugins);
    playSoundEvent('saved', true);
    onNotify?.('success', `Imported ${res.importedCount ?? 0} plugin entries.`);
  };

  const handleToggleTrigger = (ev: PluginTriggerEvent) => {
    setCustomTriggers((prev) =>
      prev.includes(ev) ? prev.filter((item) => item !== ev) : [...prev, ev]
    );
  };

  const handleRequestPerm = async () => {
    setPermError(null);
    const res = await requestAudioDevicePermission();
    setPermState(res.state);
    if (res.error) setPermError(res.error);
    else if (res.state === 'granted') playSoundEvent('success', true);
    await refreshAudio();
  };

  const handleToggleMic = async () => {
    if (isTestingMic) {
      stopMicRef.current?.();
      stopMicRef.current = null;
      setIsTestingMic(false);
      setMicLevel(0);
      return;
    }
    setPermError(null);
    const m = await startMicLevelMonitor(soundPrefs.inputDeviceId, setMicLevel);
    if (m.error) {
      setPermError(m.error);
      return;
    }
    stopMicRef.current = m.stop;
    setIsTestingMic(true);
    await refreshAudio();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-2 backdrop-blur-sm sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Plugins Hub"
        data-testid="plugins-hub-modal"
        className="omni-notice-enter flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[#d6dff2] bg-white shadow-[0_30px_70px_-20px_rgba(15,23,42,0.45)] dark:border-[#223568] dark:bg-[#091229] dark:shadow-black/75"
      >
        {/* Sticky Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 px-4 py-3.5 sm:px-6 dark:border-[#1c2e5a]">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-sky-500 text-white shadow-sm">
              <Plug className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-slate-100">
                Plugins Hub
              </h2>
              <p className="text-xs text-slate-500 tabular-nums dark:text-slate-400">
                {stats.enabled} active · {stats.total} total · {stats.custom} custom
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={(e) => void handleImportFile(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Import plugins JSON"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-[#233769] dark:text-slate-200 dark:hover:bg-white/5"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Import</span>
            </button>
            <button
              type="button"
              onClick={handleExportBundle}
              title="Export plugins JSON"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-[#233769] dark:text-slate-200 dark:hover:bg-white/5"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Export</span>
            </button>
            <button
              type="button"
              data-testid="plugins-add-custom-btn"
              onClick={() => {
                setShowCustomBuilder((v) => !v);
                setBuilderErrors([]);
                playSoundEvent('nav');
              }}
              className="omni-btn-primary inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Plug In Custom</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Plugins Hub"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/10 dark:hover:text-slate-100"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs + Search */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/70 bg-slate-50/70 px-4 py-2.5 sm:px-6 dark:border-[#1c2e5a] dark:bg-[#070f22]">
          <div className="flex max-w-full items-center gap-1 overflow-x-auto" role="tablist" aria-label="Plugin categories">
            {PLUGIN_CATEGORIES.map((cat) => {
              const active = activeTab === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(cat.id)}
                  className={`h-8 rounded-lg px-2.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'bg-white text-indigo-700 shadow-sm ring-1 ring-slate-200 dark:bg-[#13254f] dark:text-sky-200 dark:ring-sky-400/30'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'devices'}
              data-testid="plugins-tab-devices"
              onClick={() => setActiveTab('devices')}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                activeTab === 'devices'
                  ? 'bg-white text-indigo-700 shadow-sm ring-1 ring-slate-200 dark:bg-[#13254f] dark:text-sky-200 dark:ring-sky-400/30'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              <Headphones className="h-3.5 w-3.5" aria-hidden="true" />
              Audio &amp; Devices
            </button>
          </div>

          {activeTab !== 'devices' && (
            <div className="relative w-full sm:w-52">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter plugins…"
                aria-label="Filter plugins"
                className="h-8 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-[#22376a] dark:bg-[#0d1836] dark:text-slate-100 dark:placeholder:text-slate-500"
              />
            </div>
          )}
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {/* Custom Plugin Builder */}
          {showCustomBuilder && (
            <section
              data-testid="custom-plugin-builder"
              className="mb-5 rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 dark:border-sky-400/25 dark:bg-[#0d1a3b]"
            >
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Plug In a Custom Service
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Connect webhooks, MCP/REST APIs, or local workflow integrations safely in your browser.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCustomBuilder(false)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-white/60 hover:text-slate-700 dark:hover:bg-white/10"
                  aria-label="Cancel custom plugin"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                    Plugin name *
                  </span>
                  <input
                    type="text"
                    data-testid="custom-plugin-name-input"
                    value={customName}
                    onChange={(e) => setCustomName(e.target.value)}
                    placeholder="e.g. Slack Alert Hook"
                    className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-[#243a70] dark:bg-[#091229] dark:text-slate-100"
                  />
                </label>

                <label className="block">
                  <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                    Category
                  </span>
                  <select
                    value={customCategory}
                    onChange={(e) => setCustomCategory(e.target.value as PluginCategory)}
                    className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-[#243a70] dark:bg-[#091229] dark:text-slate-100"
                  >
                    <option value="custom">Custom</option>
                    <option value="webhooks">Webhooks</option>
                    <option value="apis">APIs &amp; MCP</option>
                    <option value="audio">Audio &amp; Notes</option>
                    <option value="productivity">Productivity</option>
                  </select>
                </label>

                <label className="block sm:col-span-2">
                  <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                    Description
                  </span>
                  <input
                    type="text"
                    value={customDesc}
                    onChange={(e) => setCustomDesc(e.target.value)}
                    placeholder="What does this plugin do when connected?"
                    className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-[#243a70] dark:bg-[#091229] dark:text-slate-100"
                  />
                </label>

                <label className="block">
                  <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                    HTTPS Endpoint URL
                  </span>
                  <input
                    type="url"
                    data-testid="custom-plugin-url-input"
                    value={customUrl}
                    onChange={(e) => setCustomUrl(e.target.value)}
                    placeholder="https://hooks.example.com/omni"
                    className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-[#243a70] dark:bg-[#091229] dark:text-slate-100"
                  />
                </label>

                <label className="block">
                  <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                    Optional auth header name
                  </span>
                  <input
                    type="text"
                    value={customHeaderName}
                    onChange={(e) => setCustomHeaderName(e.target.value)}
                    placeholder="e.g. X-API-Key (values stay session-only)"
                    className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-[#243a70] dark:bg-[#091229] dark:text-slate-100"
                  />
                </label>
              </div>

              <div className="mt-3">
                <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                  Trigger on events
                </span>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {(Object.keys(PLUGIN_TRIGGER_LABELS) as PluginTriggerEvent[]).map((ev) => {
                    const selected = customTriggers.includes(ev);
                    return (
                      <button
                        key={ev}
                        type="button"
                        onClick={() => handleToggleTrigger(ev)}
                        className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                          selected
                            ? 'border-indigo-500 bg-indigo-600 text-white dark:border-sky-400 dark:bg-sky-500/25 dark:text-sky-100'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-[#243a70] dark:bg-[#091229] dark:text-slate-300'
                        }`}
                      >
                        {PLUGIN_TRIGGER_LABELS[ev]}
                      </button>
                    );
                  })}
                </div>
              </div>

              {builderErrors.length > 0 && (
                <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200">
                  {builderErrors.join(' ')}
                </div>
              )}

              <div className="mt-3.5 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCustomBuilder(false)}
                  className="h-9 rounded-lg px-3 text-xs font-medium text-slate-600 hover:bg-slate-200/60 dark:text-slate-300 dark:hover:bg-white/10"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  data-testid="custom-plugin-submit-btn"
                  onClick={handleCreateCustom}
                  className="omni-btn-primary inline-flex h-9 items-center gap-1.5 rounded-lg px-4 text-xs font-semibold"
                >
                  <Plug className="h-3.5 w-3.5" aria-hidden="true" />
                  Connect Plugin
                </button>
              </div>
            </section>
          )}

          {/* Audio & Devices Dedicated Tab */}
          {activeTab === 'devices' ? (
            <div className="space-y-6">
              {/* Device Permissions & Live Meter */}
              <section className="rounded-xl border border-slate-200/90 p-4 dark:border-[#1e315f]">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Device Audio Permissions
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Status: <span className="font-semibold text-slate-700 dark:text-slate-200">{PERM_LABEL[permState]}</span> ·{' '}
                      {inputs.length} input(s) · {outputs.length} output(s)
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleRequestPerm()}
                      className="omni-btn-primary inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold"
                    >
                      <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                      {permState === 'granted' ? 'Refresh Audio Devices' : 'Request Audio Access'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleMic()}
                      className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold ${
                        isTestingMic
                          ? 'border-emerald-500/40 bg-emerald-50 text-emerald-700 dark:border-emerald-400/40 dark:bg-emerald-500/15 dark:text-emerald-200'
                          : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-[#243a70] dark:text-slate-200 dark:hover:bg-white/5'
                      }`}
                    >
                      {isTestingMic ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                      {isTestingMic ? 'Stop Test' : 'Test Microphone'}
                    </button>
                  </div>
                </div>

                {isTestingMic && (
                  <div className="mt-3">
                    <div className="mb-1 flex justify-between text-[11px] text-slate-500 dark:text-slate-400">
                      <span>Live microphone input</span>
                      <span className="font-mono tabular-nums">{Math.round(micLevel * 100)}%</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-[#1a2c57]">
                      <div
                        className="h-full rounded-full bg-emerald-500 transition-[width] duration-75 dark:bg-emerald-400"
                        style={{ width: `${Math.round(micLevel * 100)}%` }}
                      />
                    </div>
                  </div>
                )}

                {permError && (
                  <p className="mt-2.5 text-xs text-rose-600 dark:text-rose-300">{permError}</p>
                )}

                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block">
                    <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                      Input microphone
                    </span>
                    <select
                      value={soundPrefs.inputDeviceId}
                      onChange={(e) =>
                        onUpdateSoundPrefs({ ...soundPrefs, inputDeviceId: e.target.value })
                      }
                      className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none dark:border-[#243a70] dark:bg-[#0d1836] dark:text-slate-100"
                    >
                      <option value="default">System default microphone</option>
                      {inputs.map((d) => (
                        <option key={d.deviceId} value={d.deviceId}>
                          {d.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                      Output speaker {supportsOutputSinkSelection() ? '' : '(system default)'}
                    </span>
                    <select
                      value={soundPrefs.outputDeviceId}
                      onChange={(e) =>
                        onUpdateSoundPrefs({ ...soundPrefs, outputDeviceId: e.target.value })
                      }
                      className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none dark:border-[#243a70] dark:bg-[#0d1836] dark:text-slate-100"
                    >
                      <option value="default">System default speaker</option>
                      {outputs.map((d) => (
                        <option key={d.deviceId} value={d.deviceId}>
                          {d.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </section>

              {/* Musical Pack & Ambient Pad */}
              <section className="rounded-xl border border-slate-200/90 p-4 dark:border-[#1e315f]">
                <h3 className="mb-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Musical Packs &amp; Ambient Focus Bed
                </h3>
                <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
                  Tap any pack or note to audition the synthesized sound right away.
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                  {SOUND_PACKS.map((pack) => {
                    const selected = soundPrefs.pack === pack.id;
                    return (
                      <button
                        key={pack.id}
                        type="button"
                        onClick={() => {
                          onUpdateSoundPrefs({ ...soundPrefs, pack: pack.id, enabled: true });
                          void unlockAudioEngine().then(() => playNotePreview(3, pack.id));
                        }}
                        className={`rounded-xl border p-2.5 text-left transition-colors ${
                          selected
                            ? 'border-indigo-500 bg-indigo-50 text-indigo-950 dark:border-sky-400 dark:bg-sky-500/15 dark:text-sky-100'
                            : 'border-slate-200 hover:bg-slate-50 dark:border-[#1f3260] dark:text-slate-200 dark:hover:bg-white/5'
                        }`}
                      >
                        <div className="text-xs font-semibold">{pack.name}</div>
                        <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                          {pack.tagline}
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="mt-3 grid grid-cols-8 gap-1.5">
                  {PLAYFUL_SCALE_NOTES.map((note, idx) => (
                    <button
                      key={note.label}
                      type="button"
                      onClick={() => void unlockAudioEngine().then(() => playNotePreview(idx))}
                      className="flex h-11 flex-col items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-700 transition-transform hover:border-indigo-300 active:scale-95 dark:border-[#24396d] dark:bg-[#0d1938] dark:text-slate-200"
                    >
                      <span>{note.solfege}</span>
                      <span className="font-mono text-[9px] text-slate-400">{note.label}</span>
                    </button>
                  ))}
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 dark:border-[#1c2c57]">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Ambient bed:
                  </span>
                  {AMBIENT_PAD_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() =>
                        void unlockAudioEngine().then(() =>
                          onUpdateSoundPrefs({
                            ...soundPrefs,
                            enabled: preset.id !== 'off' ? true : soundPrefs.enabled,
                            ambientPreset: preset.id,
                          })
                        )
                      }
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium ${
                        soundPrefs.ambientPreset === preset.id
                          ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-sky-400 dark:bg-sky-500/20 dark:text-sky-200'
                          : 'border-slate-200 text-slate-600 dark:border-[#1f3260] dark:text-slate-300'
                      }`}
                    >
                      {preset.name}
                    </button>
                  ))}
                </div>
              </section>

              {/* Per-event Sound Toggles */}
              <section className="rounded-xl border border-slate-200/90 p-4 dark:border-[#1e315f]">
                <h3 className="mb-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Notification Sound Events
                </h3>
                <div className="divide-y divide-slate-100 dark:divide-[#1a2b56]">
                  {(Object.keys(SOUND_EVENT_META) as SoundEventId[]).map((ev) => {
                    const meta = SOUND_EVENT_META[ev];
                    const on = soundPrefs.events[ev];
                    return (
                      <div key={ev} className="flex items-center justify-between gap-3 py-2.5">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                            {meta.label}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {meta.description}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void unlockAudioEngine().then(() => playSoundEvent(ev, true))}
                            className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 dark:border-[#24396d] dark:text-slate-300 dark:hover:bg-white/5"
                          >
                            Play
                          </button>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={on}
                            aria-label={`Toggle ${meta.label} sound`}
                            onClick={() =>
                              onUpdateSoundPrefs({
                                ...soundPrefs,
                                events: { ...soundPrefs.events, [ev]: !on },
                              })
                            }
                            className={`relative h-6 w-11 rounded-full transition-colors ${
                              on ? 'bg-indigo-600 dark:bg-sky-500' : 'bg-slate-300 dark:bg-slate-700'
                            }`}
                          >
                            <span
                              className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                                on ? 'translate-x-5' : 'translate-x-0'
                              }`}
                            />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
          ) : filteredPlugins.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 px-6 py-12 text-center dark:border-[#223768]">
              <Plug className="mb-2 h-6 w-6 text-slate-400" aria-hidden="true" />
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                No plugins match this view
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Try another category or plug in your own custom webhook or API endpoint.
              </p>
              <button
                type="button"
                onClick={() => setShowCustomBuilder(true)}
                className="omni-btn-primary mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg px-4 text-xs font-semibold"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Plug In Custom
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-2">
              {filteredPlugins.map((plugin) => {
                const isExpanded = expandedId === plugin.id;
                const testState = testResults[plugin.id];
                const hasConfig = plugin.configSchema.length > 0;
                return (
                  <article
                    key={plugin.id}
                    data-testid={`plugin-card-${plugin.id}`}
                    className={`flex flex-col rounded-xl border p-4 transition-colors ${
                      plugin.enabled
                        ? 'border-indigo-200 bg-white dark:border-sky-400/30 dark:bg-[#0d1836]'
                        : 'border-slate-200/90 bg-slate-50/40 dark:border-[#1c2d59] dark:bg-[#0a132c]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-3">
                        <div
                          className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                            plugin.enabled
                              ? 'bg-indigo-50 text-indigo-600 dark:bg-sky-500/20 dark:text-sky-300'
                              : 'bg-slate-200/70 text-slate-500 dark:bg-[#16254d] dark:text-slate-400'
                          }`}
                        >
                          <PluginIcon iconKey={plugin.iconKey} />
                        </div>
                        <div className="min-w-0">
                          <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {plugin.name}
                          </h3>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {plugin.author} · {plugin.builtIn ? 'Built-in' : 'Custom'} ·{' '}
                            {plugin.category}
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={plugin.enabled}
                        aria-label={`Enable ${plugin.name}`}
                        data-testid={`plugin-toggle-${plugin.id}`}
                        onClick={() => handleTogglePlugin(plugin)}
                        className={`relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition-colors ${
                          plugin.enabled
                            ? 'bg-indigo-600 dark:bg-sky-500'
                            : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <span
                          className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                            plugin.enabled ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    <p className="mt-2.5 flex-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      {plugin.description}
                    </p>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 dark:border-[#1c2d59]">
                      <div className="flex items-center gap-1.5">
                        {(plugin.category === 'audio' ||
                          plugin.category === 'webhooks' ||
                          plugin.category === 'apis' ||
                          !plugin.builtIn) && (
                          <button
                            type="button"
                            disabled={testState?.loading}
                            onClick={() => void handleTestPlugin(plugin)}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-[11px] font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-[#24396d] dark:text-slate-200 dark:hover:bg-white/5"
                          >
                            {plugin.category === 'audio' ? 'Preview' : testState?.loading ? 'Testing…' : 'Test'}
                          </button>
                        )}
                        {hasConfig && (
                          <button
                            type="button"
                            onClick={() => setExpandedId(isExpanded ? null : plugin.id)}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-[11px] font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-[#24396d] dark:text-slate-200 dark:hover:bg-white/5"
                          >
                            Configure
                            {isExpanded ? (
                              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                          </button>
                        )}
                        {plugin.id === 'builtin_audio_device_bridge' && (
                          <button
                            type="button"
                            onClick={() => setActiveTab('devices')}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-[#24396d] dark:text-slate-200 dark:hover:bg-white/5"
                          >
                            Open Devices
                          </button>
                        )}
                      </div>

                      {!plugin.builtIn && (
                        <button
                          type="button"
                          onClick={() => handleDeletePlugin(plugin)}
                          aria-label={`Remove ${plugin.name}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15 dark:hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>

                    {testState?.message && (
                      <p
                        className={`mt-2 text-[11px] ${
                          testState.ok
                            ? 'text-emerald-600 dark:text-emerald-300'
                            : 'text-amber-600 dark:text-amber-300'
                        }`}
                      >
                        {testState.message}
                      </p>
                    )}

                    {isExpanded && hasConfig && (
                      <div className="mt-3 space-y-2.5 border-t border-dashed border-slate-200 pt-3 dark:border-[#223769]">
                        {plugin.configSchema.map((field) => {
                          const isVolatileHeader = field.key === 'headerValue';
                          const currentValue = isVolatileHeader
                            ? sessionHeaders[plugin.id] ?? ''
                            : plugin.config[field.key];
                          if (field.type === 'boolean') {
                            return (
                              <label
                                key={field.key}
                                className="flex items-center justify-between gap-2 text-xs text-slate-700 dark:text-slate-200"
                              >
                                <span>{field.label}</span>
                                <input
                                  type="checkbox"
                                  checked={Boolean(currentValue)}
                                  onChange={(e) =>
                                    handleUpdateConfig(plugin.id, field.key, e.target.checked)
                                  }
                                  className="h-4 w-4 rounded border-slate-300 accent-indigo-600"
                                />
                              </label>
                            );
                          }
                          if (field.type === 'select') {
                            return (
                              <label key={field.key} className="block">
                                <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                  {field.label}
                                </span>
                                <select
                                  value={String(currentValue ?? '')}
                                  onChange={(e) =>
                                    handleUpdateConfig(plugin.id, field.key, e.target.value)
                                  }
                                  className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-[#243a70] dark:bg-[#091229] dark:text-slate-100"
                                >
                                  {(field.options ?? []).map((opt) => (
                                    <option key={opt.value} value={opt.value}>
                                      {opt.label}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            );
                          }
                          if (field.type === 'textarea') {
                            return (
                              <label key={field.key} className="block">
                                <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                  {field.label}
                                </span>
                                <textarea
                                  rows={3}
                                  value={String(currentValue ?? '')}
                                  placeholder={field.placeholder}
                                  onChange={(e) =>
                                    handleUpdateConfig(plugin.id, field.key, e.target.value)
                                  }
                                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-[#243a70] dark:bg-[#091229] dark:text-slate-100"
                                />
                              </label>
                            );
                          }
                          return (
                            <label key={field.key} className="block">
                              <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                {field.label}
                              </span>
                              <input
                                type={field.type === 'url' ? 'url' : 'text'}
                                value={String(currentValue ?? '')}
                                placeholder={field.placeholder}
                                onChange={(e) => {
                                  if (isVolatileHeader) {
                                    setSessionHeaders((prev) => ({
                                      ...prev,
                                      [plugin.id]: e.target.value,
                                    }));
                                  } else {
                                    handleUpdateConfig(plugin.id, field.key, e.target.value);
                                  }
                                }}
                                className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-[#243a70] dark:bg-[#091229] dark:text-slate-100"
                              />
                              {field.description && (
                                <span className="mt-0.5 block text-[10px] text-slate-500 dark:text-slate-400">
                                  {field.description}
                                </span>
                              )}
                            </label>
                          );
                        })}
                        {savedNoticeId === plugin.id && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-300">
                            <Check className="h-3 w-3" aria-hidden="true" /> Saved automatically
                          </span>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
