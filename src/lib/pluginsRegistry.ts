/**
 * OMNI 2.0 Extensible Plugins Registry
 * Lets users browse, enable, configure, test, export/import, and plug in custom
 * webhooks, MCP/REST endpoints, audio experiences, or workflow macros safely.
 */

export type PluginCategory = 'audio' | 'webhooks' | 'apis' | 'productivity' | 'custom';

export type PluginTriggerEvent =
  | 'message_receive'
  | 'saved'
  | 'error'
  | 'astro_chime'
  | 'manual';

export interface PluginConfigField {
  key: string;
  label: string;
  type: 'text' | 'url' | 'select' | 'boolean' | 'textarea';
  placeholder?: string;
  description?: string;
  options?: Array<{ value: string; label: string }>;
}

export interface OmniPlugin {
  id: string;
  name: string;
  category: PluginCategory;
  description: string;
  author: string;
  builtIn: boolean;
  enabled: boolean;
  iconKey:
    | 'music'
    | 'waves'
    | 'keyboard'
    | 'mic'
    | 'webhook'
    | 'globe'
    | 'sparkles'
    | 'radio'
    | 'plug';
  endpointUrl?: string;
  headerName?: string;
  headerValueHint?: string;
  triggers?: PluginTriggerEvent[];
  configSchema: PluginConfigField[];
  config: Record<string, string | boolean>;
  createdAt: string;
  updatedAt: string;
}

export interface CustomPluginInput {
  name: string;
  category: PluginCategory;
  description: string;
  endpointUrl?: string;
  headerName?: string;
  triggers?: PluginTriggerEvent[];
}

export interface PluginValidationResult {
  valid: boolean;
  errors: string[];
  normalizedUrl?: string;
  normalizedHeaderName?: string;
}

export const PLUGIN_CATEGORIES: ReadonlyArray<{ id: 'all' | PluginCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'audio', label: 'Audio & Notes' },
  { id: 'webhooks', label: 'Webhooks' },
  { id: 'apis', label: 'APIs & MCP' },
  { id: 'productivity', label: 'Productivity' },
  { id: 'custom', label: 'Custom' },
];

export const PLUGIN_TRIGGER_LABELS: Record<PluginTriggerEvent, string> = {
  message_receive: 'AI reply received',
  saved: 'Creation saved',
  error: 'Error occurred',
  astro_chime: 'OMNI Astro chart calculated',
  manual: 'Manual test only',
};

const BLOCKED_HEADER_NAMES = new Set([
  'host',
  'cookie',
  'set-cookie',
  'origin',
  'referer',
  'connection',
  'content-length',
  'transfer-encoding',
  'proxy-authorization',
]);

export function buildDefaultBuiltInPlugins(): OmniPlugin[] {
  const now = '2026-12-24T00:00:00.000Z';
  return [
    {
      id: 'builtin_sound_chimes',
      name: 'Musical Sound Chimes',
      category: 'audio',
      description:
        'Plays warm synthesized marimba, Rhodes, harp, or celesta notes for replies, saved creations, and notifications.',
      author: 'OMNI Core',
      builtIn: true,
      enabled: true,
      iconKey: 'music',
      configSchema: [
        {
          key: 'celebrateSaves',
          label: 'Play rising arpeggio when creations save',
          type: 'boolean',
        },
      ],
      config: { celebrateSaves: true },
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'builtin_ambient_pad',
      name: 'Focus Ambient Soundscape',
      category: 'audio',
      description:
        'Generates a gentle, calming harmonic Web Audio pad directly in your browser — zero streaming or external files.',
      author: 'OMNI Core',
      builtIn: true,
      enabled: false,
      iconKey: 'waves',
      configSchema: [
        {
          key: 'preset',
          label: 'Soundscape mood',
          type: 'select',
          options: [
            { value: 'dawn', label: 'Warm Dawn (Cmaj7)' },
            { value: 'cosmic', label: 'Astral Fifths (OMNI Astro)' },
            { value: 'forest', label: 'Calm Meadow (Fmaj9)' },
            { value: 'crystal', label: 'Crystal Study (Bright Fifth)' },
          ],
        },
      ],
      config: { preset: 'dawn' },
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'builtin_keyboard_notes',
      name: 'Playful Typing Soundboard',
      category: 'audio',
      description:
        'Turns keystrokes inside the message composer into soft, harmonious pentatonic music notes as you write.',
      author: 'OMNI Core',
      builtIn: true,
      enabled: false,
      iconKey: 'keyboard',
      configSchema: [],
      config: {},
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'builtin_audio_device_bridge',
      name: 'Hardware Audio Device Bridge',
      category: 'audio',
      description:
        'Integrates your real microphones, headsets, and speakers with live browser permission status and input level meter.',
      author: 'OMNI Core',
      builtIn: true,
      enabled: true,
      iconKey: 'mic',
      configSchema: [],
      config: {},
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'builtin_chime_halo',
      name: 'Visual Note Halo',
      category: 'productivity',
      description:
        'Animates a subtle, tasteful glow ring on the header Sound button whenever a musical notification plays.',
      author: 'OMNI Core',
      builtIn: true,
      enabled: true,
      iconKey: 'sparkles',
      configSchema: [],
      config: {},
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'builtin_custom_webhook',
      name: 'Event Webhook Connector',
      category: 'webhooks',
      description:
        'Forward chat completion, asset save, or OMNI Astro events to Slack, Discord, Zapier, Make, or your own HTTPS server.',
      author: 'OMNI Core',
      builtIn: true,
      enabled: false,
      iconKey: 'webhook',
      triggers: ['saved', 'message_receive'],
      configSchema: [
        {
          key: 'webhookUrl',
          label: 'HTTPS Webhook URL',
          type: 'url',
          placeholder: 'https://hooks.example.com/omni-events',
          description: 'Must use HTTPS (or http://localhost for local testing).',
        },
        {
          key: 'eventName',
          label: 'Trigger event',
          type: 'select',
          options: [
            { value: 'saved', label: 'When a creation is saved' },
            { value: 'message_receive', label: 'When an AI reply finishes' },
            { value: 'astro_chime', label: 'When an Astro chart calculates' },
            { value: 'error', label: 'When an error occurs' },
          ],
        },
      ],
      config: { webhookUrl: '', eventName: 'saved' },
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'builtin_mcp_rest_bridge',
      name: 'MCP & REST API Bridge',
      category: 'apis',
      description:
        'Plug any external REST health check or HTTP MCP server endpoint directly into OMNI 2.0 and test connectivity live.',
      author: 'OMNI Core',
      builtIn: true,
      enabled: false,
      iconKey: 'globe',
      configSchema: [
        {
          key: 'baseUrl',
          label: 'Endpoint URL',
          type: 'url',
          placeholder: 'https://api.yourdomain.com/health',
          description: 'Direct browser fetch requires the remote server to allow CORS.',
        },
        {
          key: 'notes',
          label: 'Integration notes',
          type: 'textarea',
          placeholder: 'Describe what this external API provides…',
        },
      ],
      config: { baseUrl: '', notes: '' },
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'builtin_quick_macros',
      name: 'Quick Prompt Macros',
      category: 'productivity',
      description:
        'Keep your favorite reusable instructions and custom commands handy across chats and studios.',
      author: 'OMNI Core',
      builtIn: true,
      enabled: false,
      iconKey: 'radio',
      configSchema: [
        {
          key: 'macros',
          label: 'Macros (one per line: Label | Prompt)',
          type: 'textarea',
          placeholder: 'Executive Brief | Summarize this in 5 crisp bullets with risks & owners.',
        },
      ],
      config: {
        macros:
          'Executive Brief | Summarize the key takeaways in 5 concise bullet points with next actions.\nDeep Audit | Inspect assumptions, edge cases, and missing risks clearly.',
      },
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export function validatePluginEndpointUrl(raw: string): {
  valid: boolean;
  reason?: string;
  normalized?: string;
} {
  const trimmed = raw.trim();
  if (!trimmed) return { valid: true, normalized: '' };
  if (trimmed.length > 1024) {
    return { valid: false, reason: 'Endpoint URL must be 1024 characters or fewer.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: 'Enter a valid absolute URL starting with https://' };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, reason: 'Do not embed usernames or passwords inside the URL.' };
  }
  const hostname = parsed.hostname.toLowerCase();
  const isLocal = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
  if (parsed.protocol === 'https:') {
    if (hostname === '169.254.169.254' || hostname.endsWith('.internal')) {
      return { valid: false, reason: 'Internal cloud metadata endpoints are not allowed.' };
    }
    return { valid: true, normalized: parsed.toString() };
  }
  if (parsed.protocol === 'http:' && isLocal) {
    return { valid: true, normalized: parsed.toString() };
  }
  return {
    valid: false,
    reason: 'Use HTTPS for external endpoints (HTTP is only permitted for localhost).',
  };
}

export function validateCustomPluginInput(input: CustomPluginInput): PluginValidationResult {
  const errors: string[] = [];
  const name = (input.name ?? '').trim();
  if (name.length < 2) {
    errors.push('Plugin name must be at least 2 characters.');
  } else if (name.length > 60) {
    errors.push('Plugin name must be 60 characters or fewer.');
  }

  const description = (input.description ?? '').trim();
  if (description.length > 280) {
    errors.push('Description must be 280 characters or fewer.');
  }

  let normalizedUrl: string | undefined;
  if (input.endpointUrl && input.endpointUrl.trim().length > 0) {
    const check = validatePluginEndpointUrl(input.endpointUrl);
    if (!check.valid) {
      errors.push(check.reason || 'Invalid endpoint URL.');
    } else {
      normalizedUrl = check.normalized;
    }
  }

  let normalizedHeaderName: string | undefined;
  if (input.headerName && input.headerName.trim().length > 0) {
    const header = input.headerName.trim();
    if (!/^[a-zA-Z0-9-]+$/.test(header) || header.length > 64) {
      errors.push('Header name may only contain letters, numbers, and hyphens.');
    } else if (BLOCKED_HEADER_NAMES.has(header.toLowerCase())) {
      errors.push(`Header "${header}" is restricted by browser security rules.`);
    } else {
      normalizedHeaderName = header;
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    normalizedUrl,
    normalizedHeaderName,
  };
}

export function createCustomPlugin(input: CustomPluginInput): {
  plugin?: OmniPlugin;
  errors?: string[];
} {
  const validation = validateCustomPluginInput(input);
  if (!validation.valid) {
    return { errors: validation.errors };
  }
  const now = new Date().toISOString();
  const id = `custom_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const triggers: PluginTriggerEvent[] =
    Array.isArray(input.triggers) && input.triggers.length > 0
      ? input.triggers
      : ['manual'];

  const configSchema: PluginConfigField[] = [
    {
      key: 'endpointUrl',
      label: 'Endpoint / Webhook URL',
      type: 'url',
      placeholder: 'https://your-service.example.com/hook',
    },
    ...(validation.normalizedHeaderName
      ? [
          {
            key: 'headerValue',
            label: `${validation.normalizedHeaderName} (session only)`,
            type: 'text' as const,
            placeholder: 'Optional value sent only in your browser',
          },
        ]
      : []),
  ];

  const plugin: OmniPlugin = {
    id,
    name: input.name.trim(),
    category: input.category || 'custom',
    description: input.description.trim() || 'Custom user-connected plugin.',
    author: 'You',
    builtIn: false,
    enabled: true,
    iconKey: 'plug',
    endpointUrl: validation.normalizedUrl,
    headerName: validation.normalizedHeaderName,
    triggers,
    configSchema,
    config: {
      endpointUrl: validation.normalizedUrl ?? '',
    },
    createdAt: now,
    updatedAt: now,
  };

  return { plugin };
}

export function mergeStoredPlugins(storedRaw: unknown): OmniPlugin[] {
  const defaults = buildDefaultBuiltInPlugins();
  if (!Array.isArray(storedRaw)) return defaults;

  const byId = new Map<string, OmniPlugin>();
  for (const p of defaults) byId.set(p.id, p);

  for (const item of storedRaw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<OmniPlugin>;
    if (typeof rec.id !== 'string' || !rec.id) continue;

    if (byId.has(rec.id)) {
      const base = byId.get(rec.id)!;
      byId.set(rec.id, {
        ...base,
        enabled: typeof rec.enabled === 'boolean' ? rec.enabled : base.enabled,
        config:
          rec.config && typeof rec.config === 'object'
            ? { ...base.config, ...(rec.config as Record<string, string | boolean>) }
            : base.config,
        updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : base.updatedAt,
      });
    } else if (
      rec.builtIn === false &&
      typeof rec.name === 'string' &&
      rec.name.trim().length >= 2
    ) {
      const urlCheck =
        typeof rec.endpointUrl === 'string' && rec.endpointUrl.trim().length > 0
          ? validatePluginEndpointUrl(rec.endpointUrl)
          : { valid: true, normalized: undefined };

      byId.set(rec.id, {
        id: rec.id,
        name: rec.name.trim().slice(0, 60),
        category:
          rec.category && ['audio', 'webhooks', 'apis', 'productivity', 'custom'].includes(rec.category)
            ? rec.category
            : 'custom',
        description:
          typeof rec.description === 'string' ? rec.description.slice(0, 280) : 'Custom plugin.',
        author: 'You',
        builtIn: false,
        enabled: typeof rec.enabled === 'boolean' ? rec.enabled : true,
        iconKey: 'plug',
        endpointUrl: urlCheck.valid ? urlCheck.normalized : undefined,
        headerName:
          typeof rec.headerName === 'string' && /^[a-zA-Z0-9-]+$/.test(rec.headerName)
            ? rec.headerName
            : undefined,
        triggers: Array.isArray(rec.triggers)
          ? rec.triggers.filter((t): t is PluginTriggerEvent =>
              ['message_receive', 'saved', 'error', 'astro_chime', 'manual'].includes(String(t))
            )
          : ['manual'],
        configSchema: Array.isArray(rec.configSchema) ? rec.configSchema : [],
        config:
          rec.config && typeof rec.config === 'object'
            ? (rec.config as Record<string, string | boolean>)
            : {},
        createdAt: typeof rec.createdAt === 'string' ? rec.createdAt : new Date().toISOString(),
        updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : new Date().toISOString(),
      });
    }
  }

  return Array.from(byId.values());
}

export function getPluginStats(plugins: OmniPlugin[]): {
  total: number;
  enabled: number;
  custom: number;
} {
  return {
    total: plugins.length,
    enabled: plugins.filter((p) => p.enabled).length,
    custom: plugins.filter((p) => !p.builtIn).length,
  };
}

export function getPluginsStorageKey(scope = 'default'): string {
  const clean = scope.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'default';
  return `omni2.plugins.v1.${clean}`;
}

export function loadPlugins(scope = 'default'): OmniPlugin[] {
  if (typeof window === 'undefined' || !window.localStorage) {
    return buildDefaultBuiltInPlugins();
  }
  try {
    const raw = window.localStorage.getItem(getPluginsStorageKey(scope));
    if (!raw) return buildDefaultBuiltInPlugins();
    return mergeStoredPlugins(JSON.parse(raw));
  } catch {
    return buildDefaultBuiltInPlugins();
  }
}

export function savePlugins(plugins: OmniPlugin[], scope = 'default'): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    // Never persist volatile headerValue tokens into localStorage
    const sanitized = plugins.map((p) => {
      const nextConfig = { ...p.config };
      delete nextConfig.headerValue;
      return { ...p, config: nextConfig };
    });
    window.localStorage.setItem(getPluginsStorageKey(scope), JSON.stringify(sanitized));
  } catch {
    // ignore storage quota errors
  }
}

export function exportPluginsBundle(plugins: OmniPlugin[]): string {
  const portable = plugins.map((p) => {
    const cleanConfig = { ...p.config };
    delete cleanConfig.headerValue;
    return { ...p, config: cleanConfig };
  });
  return JSON.stringify(
    {
      format: 'omni2-plugins-bundle',
      version: 1,
      exportedAt: new Date().toISOString(),
      plugins: portable,
    },
    null,
    2
  );
}

export function importPluginsBundle(
  jsonText: string,
  existing: OmniPlugin[]
): { plugins?: OmniPlugin[]; importedCount?: number; error?: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return { error: 'Invalid JSON file. Please select a valid OMNI plugins bundle.' };
  }
  const bundleObj = parsed as { format?: string; plugins?: unknown };
  const list = Array.isArray(parsed)
    ? parsed
    : bundleObj && Array.isArray(bundleObj.plugins)
      ? bundleObj.plugins
      : null;

  if (!list) {
    return { error: 'Bundle must contain a "plugins" array.' };
  }
  const merged = mergeStoredPlugins([...existing, ...list]);
  return { plugins: merged, importedCount: list.length };
}

export function isPluginEnabled(plugins: OmniPlugin[], id: string): boolean {
  return plugins.some((p) => p.id === id && p.enabled);
}

export function resolvePluginEndpoint(plugin: OmniPlugin): string | null {
  const fromConfig =
    typeof plugin.config.webhookUrl === 'string' && plugin.config.webhookUrl.trim()
      ? plugin.config.webhookUrl.trim()
      : typeof plugin.config.baseUrl === 'string' && plugin.config.baseUrl.trim()
        ? plugin.config.baseUrl.trim()
        : typeof plugin.config.endpointUrl === 'string' && plugin.config.endpointUrl.trim()
          ? plugin.config.endpointUrl.trim()
          : '';
  const candidate = fromConfig || plugin.endpointUrl || '';
  if (!candidate) return null;
  const check = validatePluginEndpointUrl(candidate);
  return check.valid && check.normalized ? check.normalized : null;
}

export async function testPluginConnection(
  plugin: OmniPlugin,
  sessionHeaderValue?: string
): Promise<{ ok: boolean; status?: number; message: string; latencyMs: number }> {
  const endpoint = resolvePluginEndpoint(plugin);
  if (!endpoint) {
    return {
      ok: false,
      message: 'Add a valid HTTPS endpoint URL before testing this plugin.',
      latencyMs: 0,
    };
  }
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (plugin.headerName && sessionHeaderValue?.trim()) {
      headers[plugin.headerName] = sessionHeaderValue.trim();
    }
    const response = await fetch(endpoint, {
      method: plugin.category === 'apis' ? 'GET' : 'POST',
      headers,
      body:
        plugin.category === 'apis'
          ? undefined
          : JSON.stringify({
              source: 'OMNI 2.0',
              event: 'plugin.test',
              pluginId: plugin.id,
              pluginName: plugin.name,
              timestamp: new Date().toISOString(),
            }),
      signal: controller.signal,
    });
    const latencyMs = Date.now() - started;
    if (response.ok) {
      return {
        ok: true,
        status: response.status,
        message: `Connected cleanly (HTTP ${response.status} in ${latencyMs} ms).`,
        latencyMs,
      };
    }
    return {
      ok: false,
      status: response.status,
      message: `Endpoint responded with HTTP ${response.status}. Verify the route and auth headers.`,
      latencyMs,
    };
  } catch (err) {
    const latencyMs = Date.now() - started;
    const msg =
      err instanceof Error && err.name === 'AbortError'
        ? 'Connection timed out after 5 seconds.'
        : 'Could not reach the endpoint directly from the browser (network or CORS restriction).';
    return { ok: false, message: msg, latencyMs };
  } finally {
    clearTimeout(timer);
  }
}

export async function dispatchPluginEvent(
  event: PluginTriggerEvent,
  summary: string,
  plugins: OmniPlugin[]
): Promise<void> {
  if (typeof window === 'undefined' || event === 'manual') return;
  const targets = plugins.filter((p) => {
    if (!p.enabled) return false;
    if (p.id === 'builtin_custom_webhook') {
      return p.config.eventName === event;
    }
    return !p.builtIn && Array.isArray(p.triggers) && p.triggers.includes(event);
  });

  for (const plugin of targets) {
    const url = resolvePluginEndpoint(plugin);
    if (!url) continue;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
      await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: 'OMNI 2.0',
          event,
          plugin: plugin.name,
          summary: summary.slice(0, 240),
          timestamp: new Date().toISOString(),
        }),
        signal: controller.signal,
      });
    } catch {
      // Non-blocking — never disrupt primary chat/app flow for an optional plugin webhook.
    } finally {
      clearTimeout(timer);
    }
  }
}
