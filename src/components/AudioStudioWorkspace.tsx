import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  AudioLines,
  Check,
  Copy,
  Download,
  FileAudio,
  Languages,
  Loader2,
  MessageSquare,
  Mic,
  MicOff,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  computeAudioLevel,
  float32ToPcm16Base64,
  LIVE_INPUT_SAMPLE_RATE,
  LIVE_OUTPUT_SAMPLE_RATE,
  pcm16Base64ToFloat32,
} from '../lib/audio';
import { LIVE_VOICE_OPTIONS, type LiveVoiceName } from '../lib/prompts';
import { TRANSLATION_LANGUAGES } from '../lib/studioHelpers';
import {
  fetchSqlSummary,
  getWsAuthToken,
  saveTranscriptToSql,
  saveTranslationToSql,
  transcribeAudioFile,
  type SavedTranscriptRow,
  type SavedTranslationRow,
} from '../lib/studioClient';

export type AudioStudioMode = 'translate' | 'transcribe-live' | 'transcribe-file';

interface AudioStudioWorkspaceProps {
  initialMode?: AudioStudioMode;
  isGuest?: boolean;
  onRequestSignIn?: () => void;
  onSendToChat: (promptText: string) => void;
  onNotify: (tone: 'info' | 'success' | 'error' | 'warning', message: string) => void;
}

export function AudioStudioWorkspace({
  initialMode = 'translate',
  isGuest = false,
  onRequestSignIn,
  onSendToChat,
  onNotify,
}: AudioStudioWorkspaceProps) {
  const [mode, setMode] = useState<AudioStudioMode>(initialMode);
  const [targetLanguage, setTargetLanguage] = useState<string>('es');
  const [voiceName, setVoiceName] = useState<LiveVoiceName>('Zephyr');
  const [transcribeLanguage, setTranscribeLanguage] = useState<string>('auto');

  // Live session state
  const [isStreaming, setIsStreaming] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Transcripts
  const [sourceTranscript, setSourceTranscript] = useState('');
  const [translatedTranscript, setTranslatedTranscript] = useState('');
  const [liveFinalTranscript, setLiveFinalTranscript] = useState('');
  const [liveInterimTranscript, setLiveInterimTranscript] = useState('');

  // File transcription
  const [isTranscribingFile, setIsTranscribingFile] = useState(false);
  const [fileTranscript, setFileTranscript] = useState('');
  const [selectedFileName, setSelectedFileName] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // History
  const [savedTranscripts, setSavedTranscripts] = useState<SavedTranscriptRow[]>([]);
  const [savedTranslations, setSavedTranslations] = useState<SavedTranslationRow[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const nextPlayTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadHistory = useCallback(async () => {
    try {
      const summary = await fetchSqlSummary();
      if (summary) {
        setSavedTranscripts(summary.transcripts ?? []);
        setSavedTranslations(summary.translations ?? []);
      }
    } catch {
      // Quietly omit history when user isn't signed in with Firebase
    }
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const stopAllAudio = useCallback(() => {
    try {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'stop' }));
      }
      wsRef.current?.close();
    } catch {
      // ignore close errors
    }
    wsRef.current = null;

    try {
      processorRef.current?.disconnect();
    } catch {
      // ignore
    }
    processorRef.current = null;

    if (micStreamRef.current) {
      for (const track of micStreamRef.current.getTracks()) {
        track.stop();
      }
      micStreamRef.current = null;
    }

    if (inputCtxRef.current) {
      void inputCtxRef.current.close().catch(() => undefined);
      inputCtxRef.current = null;
    }

    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // ignore
      }
    }
    activeSourcesRef.current.clear();
    nextPlayTimeRef.current = 0;

    if (outputCtxRef.current) {
      void outputCtxRef.current.close().catch(() => undefined);
      outputCtxRef.current = null;
    }

    setIsStreaming(false);
    setIsConnecting(false);
    setAudioLevel(0);
  }, []);

  useEffect(() => {
    return () => {
      stopAllAudio();
    };
  }, [stopAllAudio]);

  const enqueuePcmAudio = useCallback((base64Pcm: string) => {
    try {
      if (!outputCtxRef.current) {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        outputCtxRef.current = new AudioCtx({ sampleRate: LIVE_OUTPUT_SAMPLE_RATE });
      }
      const ctx = outputCtxRef.current;
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }
      const floats = pcm16Base64ToFloat32(base64Pcm);
      if (floats.length === 0) return;

      const buffer = ctx.createBuffer(1, floats.length, LIVE_OUTPUT_SAMPLE_RATE);
      buffer.copyToChannel(floats as unknown as Float32Array<ArrayBuffer>, 0);

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);

      const now = ctx.currentTime;
      const startAt = Math.max(now + 0.02, nextPlayTimeRef.current);
      nextPlayTimeRef.current = startAt + buffer.duration;

      activeSourcesRef.current.add(source);
      source.onended = () => {
        activeSourcesRef.current.delete(source);
      };
      source.start(startAt);
    } catch {
      // Ignore playback scheduling errors during teardown
    }
  }, []);

  const clearPlaybackQueue = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // ignore
      }
    }
    activeSourcesRef.current.clear();
    nextPlayTimeRef.current = 0;
  }, []);

  const startLiveSession = async (sessionKind: 'translate' | 'transcribe-live') => {
    stopAllAudio();
    setErrorMsg(null);
    setIsConnecting(true);

    try {
      const token = await getWsAuthToken();
      if (!token) {
        throw new Error('Please sign in to start a live audio session.');
      }

      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error(
          'Microphone capture is not available in this browser context. Try opening in a secure tab or use the Audio File tab.',
        );
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          sampleRate: LIVE_INPUT_SAMPLE_RATE,
        },
      });
      micStreamRef.current = stream;

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url =
        sessionKind === 'translate'
          ? `${protocol}//${window.location.host}/ws/live-translate?targetLanguage=${encodeURIComponent(targetLanguage)}&voiceName=${encodeURIComponent(voiceName)}`
          : `${protocol}//${window.location.host}/ws/live-transcribe?language=${encodeURIComponent(transcribeLanguage)}`;

      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(JSON.stringify({ type: 'auth', token }));
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as {
            type?: string;
            text?: string;
            data?: string;
            message?: string;
          };

          if (msg.type === 'ready') {
            setIsConnecting(false);
            setIsStreaming(true);

            const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
            const inputCtx = new AudioCtx({ sampleRate: LIVE_INPUT_SAMPLE_RATE });
            inputCtxRef.current = inputCtx;
            const source = inputCtx.createMediaStreamSource(stream);
            const processor = inputCtx.createScriptProcessor(4096, 1, 1);
            processorRef.current = processor;

            processor.onaudioprocess = (e) => {
              if (ws.readyState !== WebSocket.OPEN) return;
              const samples = e.inputBuffer.getChannelData(0);
              setAudioLevel(computeAudioLevel(samples));
              const pcmBase64 = float32ToPcm16Base64(
                samples,
                inputCtx.sampleRate,
                LIVE_INPUT_SAMPLE_RATE,
              );
              ws.send(JSON.stringify({ type: 'audio', data: pcmBase64 }));
            };

            source.connect(processor);
            processor.connect(inputCtx.destination);
          } else if (msg.type === 'source_transcript' && msg.text) {
            setSourceTranscript((prev) => `${prev}${prev ? ' ' : ''}${msg.text!.trim()}`);
          } else if (msg.type === 'translated_transcript' && msg.text) {
            setTranslatedTranscript((prev) => `${prev}${prev ? ' ' : ''}${msg.text!.trim()}`);
          } else if (msg.type === 'audio' && msg.data) {
            enqueuePcmAudio(msg.data);
          } else if (msg.type === 'interrupted') {
            clearPlaybackQueue();
          } else if (msg.type === 'interim_transcript') {
            setLiveInterimTranscript(msg.text ?? '');
          } else if (msg.type === 'final_transcript' && msg.text) {
            setLiveInterimTranscript('');
            setLiveFinalTranscript((prev) => `${prev}${prev ? ' ' : ''}${msg.text!.trim()}`);
          } else if (msg.type === 'error') {
            setErrorMsg(msg.message || 'Live audio error occurred.');
            stopAllAudio();
          } else if (msg.type === 'closed') {
            stopAllAudio();
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onerror = () => {
        setErrorMsg('Unable to connect to the live audio bridge.');
        stopAllAudio();
      };

      ws.onclose = () => {
        setIsStreaming(false);
        setIsConnecting(false);
      };
    } catch (err) {
      const errName = err && typeof err === 'object' && 'name' in err ? String(err.name) : '';
      let msg = err instanceof Error ? err.message : 'Unable to start microphone stream.';
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        msg =
          'Microphone permission was denied by your browser or preview frame. Allow microphone access and retry, or use the Audio File tab.';
      } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        msg = 'No microphone was detected on this device. Connect a microphone or use the Audio File tab.';
      }
      setErrorMsg(msg);
      stopAllAudio();
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setSelectedFileName(file.name);
    setFileTranscript('');
    setErrorMsg(null);
    setIsTranscribingFile(true);
    try {
      const result = await transcribeAudioFile(
        file,
        transcribeLanguage === 'auto' ? undefined : transcribeLanguage,
      );
      setFileTranscript(result.text);
      onNotify('success', `Transcribed ${file.name}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Audio transcription failed.';
      setErrorMsg(msg);
      onNotify('error', msg);
    } finally {
      setIsTranscribingFile(false);
    }
  };

  const handleCopy = async (id: string, text: string) => {
    if (!text.trim()) return;
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1600);
  };

  const handleDownloadTxt = (name: string, content: string) => {
    if (!content.trim()) return;
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveTranslation = async () => {
    if (!sourceTranscript.trim() && !translatedTranscript.trim()) return;
    if (isGuest && onRequestSignIn) {
      onRequestSignIn();
      return;
    }
    setIsSaving(true);
    try {
      const saved = await saveTranslationToSql({
        targetLanguage,
        voiceName,
        sourceText: sourceTranscript,
        translatedText: translatedTranscript,
      });
      if (saved) {
        setSavedTranslations((prev) => [saved, ...prev]);
        onNotify('success', 'Translation saved to your account.');
      } else {
        onNotify('info', 'Sign in with Google to save translations to your account.');
      }
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not save translation.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveTranscript = async (kind: 'live' | 'file') => {
    const text = kind === 'live' ? liveFinalTranscript : fileTranscript;
    if (!text.trim()) return;
    if (isGuest && onRequestSignIn) {
      onRequestSignIn();
      return;
    }
    setIsSaving(true);
    try {
      const saved = await saveTranscriptToSql({
        title:
          kind === 'file' && selectedFileName
            ? selectedFileName
            : `Live Transcript · ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
        mode: kind,
        sourceName: kind === 'file' ? selectedFileName : 'Microphone',
        language: transcribeLanguage === 'auto' ? undefined : transcribeLanguage,
        text,
      });
      if (saved) {
        setSavedTranscripts((prev) => [saved, ...prev]);
        onNotify('success', 'Transcript saved to your account.');
      } else {
        onNotify('info', 'Sign in with Google to save transcripts to your account.');
      }
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not save transcript.');
    } finally {
      setIsSaving(false);
    }
  };

  const selectedLangObj =
    TRANSLATION_LANGUAGES.find((l) => l.code === targetLanguage) ?? TRANSLATION_LANGUAGES[0];

  return (
    <div
      data-testid="audio-studio-workspace"
      className="flex h-full flex-1 flex-col overflow-y-auto px-4 py-5 sm:px-6 lg:px-10"
    >
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
        {/* Studio Header */}
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#3b5bdb] dark:text-sky-300">
              Audio &amp; Live Studio
            </p>
            <h2 className="mt-1 font-display text-xl font-bold tracking-tight text-[#141b3a] sm:text-2xl dark:text-white">
              Real-Time Translation &amp; Transcription
            </h2>
            <p className="mt-1 text-xs text-[#52607a] sm:text-sm dark:text-slate-300">
              Translate spoken audio live, stream microphone transcripts, or upload audio files and send results straight into AI Chat.
            </p>
            {isGuest && (
              <div
                data-testid="audio-guest-notice"
                className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#475569] dark:text-slate-300"
              >
                <span>Live mode &amp; file uploads are open in guest preview.</span>
                {onRequestSignIn && (
                  <button
                    type="button"
                    onClick={onRequestSignIn}
                    className="font-semibold text-[#1d4ed8] underline-offset-2 hover:underline dark:text-sky-300"
                  >
                    Sign in to save history
                  </button>
                )}
              </div>
            )}
          </div>

          <div
            role="tablist"
            aria-label="Audio studio mode"
            className="grid grid-cols-3 gap-1 rounded-xl border border-slate-200/80 bg-white/85 p-1 backdrop-blur-md sm:inline-flex shrink-0 dark:border-sky-400/18 dark:bg-[#0b1633]/85"
          >
            {(
              [
                { id: 'translate', label: 'Translate', icon: Languages },
                { id: 'transcribe-live', label: 'Live Mic', icon: Mic },
                { id: 'transcribe-file', label: 'Audio File', icon: FileAudio },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = mode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    stopAllAudio();
                    setErrorMsg(null);
                    setMode(tab.id);
                  }}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-all whitespace-nowrap ${
                    active
                      ? 'omni-btn-primary text-white shadow-2xs'
                      : 'text-[#475569] hover:bg-slate-100 hover:text-[#141b3a] dark:text-slate-300 dark:hover:bg-[#15244d] dark:hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="rounded-xl border border-rose-300/80 bg-rose-50/90 px-4 py-2.5 text-xs font-medium text-rose-800 dark:border-rose-500/40 dark:bg-rose-950/40 dark:text-rose-200"
          >
            {errorMsg}
          </div>
        )}

        {/* Mode 1: Live Speech-to-Speech Translation */}
        {mode === 'translate' && (
          <div className="omni-glass-card flex flex-col gap-5 rounded-2xl p-5 sm:p-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="flex flex-wrap items-end gap-3">
                <label className="flex flex-col gap-1 text-[11px] font-semibold uppercase tracking-wider text-[#52607a] dark:text-slate-400">
                  Target Language
                  <select
                    aria-label="Target translation language"
                    value={targetLanguage}
                    disabled={isStreaming || isConnecting}
                    onChange={(e) => setTargetLanguage(e.target.value)}
                    className="h-9 min-w-[160px] rounded-xl border border-[#cfd8ec] bg-white px-3 text-xs font-medium normal-case tracking-normal text-[#141b3a] focus:border-[#4f46e5] focus:outline-none disabled:opacity-60 dark:border-[#24396b] dark:bg-[#0c1631] dark:text-slate-100"
                  >
                    {TRANSLATION_LANGUAGES.map((lang) => (
                      <option key={lang.code} value={lang.code}>
                        {lang.label} · {lang.nativeLabel}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1 text-[11px] font-semibold uppercase tracking-wider text-[#52607a] dark:text-slate-400">
                  Voice Output
                  <select
                    aria-label="Translation output voice"
                    value={voiceName}
                    disabled={isStreaming || isConnecting}
                    onChange={(e) => setVoiceName(e.target.value as LiveVoiceName)}
                    className="h-9 min-w-[148px] rounded-xl border border-[#cfd8ec] bg-white px-3 text-xs font-medium normal-case tracking-normal text-[#141b3a] focus:border-[#4f46e5] focus:outline-none disabled:opacity-60 dark:border-[#24396b] dark:bg-[#0c1631] dark:text-slate-100"
                  >
                    {LIVE_VOICE_OPTIONS.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label} · {v.tone}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="flex items-center gap-2.5">
                {isStreaming && (
                  <div className="flex h-9 items-center gap-1 rounded-xl border border-emerald-200/80 bg-emerald-50/90 px-3 dark:border-emerald-500/30 dark:bg-emerald-950/40">
                    {[0.35, 0.7, 1, 0.65, 0.4].map((weight, idx) => (
                      <span
                        key={idx}
                        className="w-1 rounded-full bg-emerald-600 transition-all duration-75 dark:bg-emerald-300"
                        style={{
                          height: `${Math.max(5, Math.min(22, 6 + audioLevel * 18 * weight))}px`,
                        }}
                      />
                    ))}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() =>
                    isStreaming || isConnecting ? stopAllAudio() : void startLiveSession('translate')
                  }
                  className={`inline-flex h-10 items-center gap-2 rounded-xl px-4 text-xs font-semibold transition-all ${
                    isStreaming
                      ? 'bg-rose-600 text-white hover:bg-rose-700'
                      : 'omni-btn-primary text-white'
                  }`}
                >
                  {isConnecting ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : isStreaming ? (
                    <MicOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <AudioLines className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>
                    {isConnecting
                      ? 'Connecting…'
                      : isStreaming
                        ? 'Stop Translation'
                        : 'Start Live Translation'}
                  </span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="flex min-h-[190px] flex-col rounded-xl border border-[#dce3f2] bg-white/80 p-4 dark:border-[#223462] dark:bg-[#081229]/80">
                <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#64738e] dark:text-slate-400">
                  Original Speech
                </span>
                <p className="mt-2.5 flex-1 whitespace-pre-wrap text-sm leading-relaxed text-[#141b3a] dark:text-slate-100">
                  {sourceTranscript || 'Speak into your microphone to see live source captions here.'}
                </p>
              </div>

              <div className="flex min-h-[190px] flex-col rounded-xl border border-[#bfdbfe] bg-[#eff6ff]/70 p-4 dark:border-sky-400/25 dark:bg-[#0f234c]/70">
                <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#1d4ed8] dark:text-sky-300">
                  Translated · {selectedLangObj.label}
                </span>
                <p className="mt-2.5 flex-1 whitespace-pre-wrap text-sm leading-relaxed text-[#0f172a] dark:text-white">
                  {translatedTranscript || `Real-time ${selectedLangObj.label} audio and text translation will appear here.`}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 pt-3 dark:border-sky-400/12">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!sourceTranscript && !translatedTranscript}
                  onClick={() => {
                    setSourceTranscript('');
                    setTranslatedTranscript('');
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-[#52607a] hover:bg-slate-100 disabled:opacity-40 dark:text-slate-300 dark:hover:bg-[#15244d]"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Clear</span>
                </button>
                <button
                  type="button"
                  disabled={!translatedTranscript}
                  onClick={() => void handleCopy('translated', translatedTranscript)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-[#52607a] hover:bg-slate-100 disabled:opacity-40 dark:text-slate-300 dark:hover:bg-[#15244d]"
                >
                  {copiedId === 'translated' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>Copy</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isSaving || (!sourceTranscript && !translatedTranscript)}
                  onClick={() => void handleSaveTranslation()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#cfd8ec] bg-white px-3 text-xs font-semibold text-[#1e295b] hover:bg-[#f1f5ff] disabled:opacity-45 dark:border-[#24396b] dark:bg-[#0d1836] dark:text-slate-100 dark:hover:bg-[#162752]"
                >
                  <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Save</span>
                </button>
                <button
                  type="button"
                  disabled={!translatedTranscript && !sourceTranscript}
                  onClick={() =>
                    onSendToChat(
                      `Here is a live translation session (to ${selectedLangObj.label}):\n\nOriginal:\n${sourceTranscript}\n\nTranslated:\n${translatedTranscript}\n\nPlease refine this translation for clarity and natural tone.`,
                    )
                  }
                  className="omni-btn-primary inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-white disabled:opacity-45"
                >
                  <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Send to AI Chat</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Mode 2: Live Mic Transcription */}
        {mode === 'transcribe-live' && (
          <div className="omni-glass-card flex flex-col gap-5 rounded-2xl p-5 sm:p-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <label className="flex flex-col gap-1 text-[11px] font-semibold uppercase tracking-wider text-[#52607a] dark:text-slate-400">
                Spoken Language
                <select
                  aria-label="Transcription language"
                  value={transcribeLanguage}
                  disabled={isStreaming || isConnecting}
                  onChange={(e) => setTranscribeLanguage(e.target.value)}
                  className="h-9 min-w-[160px] rounded-xl border border-[#cfd8ec] bg-white px-3 text-xs font-medium normal-case tracking-normal text-[#141b3a] focus:border-[#4f46e5] focus:outline-none disabled:opacity-60 dark:border-[#24396b] dark:bg-[#0c1631] dark:text-slate-100"
                >
                  <option value="auto">Auto-detect</option>
                  {TRANSLATION_LANGUAGES.map((lang) => (
                    <option key={lang.code} value={lang.code}>
                      {lang.label}
                    </option>
                  ))}
                </select>
              </label>

              <button
                type="button"
                onClick={() =>
                  isStreaming || isConnecting
                    ? stopAllAudio()
                    : void startLiveSession('transcribe-live')
                }
                className={`inline-flex h-10 items-center gap-2 rounded-xl px-4 text-xs font-semibold transition-all ${
                  isStreaming
                    ? 'bg-rose-600 text-white hover:bg-rose-700'
                    : 'omni-btn-primary text-white'
                }`}
              >
                {isConnecting ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : isStreaming ? (
                  <MicOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Mic className="h-4 w-4" aria-hidden="true" />
                )}
                <span>
                  {isConnecting
                    ? 'Connecting…'
                    : isStreaming
                      ? 'Stop Recording'
                      : 'Start Live Transcription'}
                </span>
              </button>
            </div>

            <div className="min-h-[220px] rounded-xl border border-[#dce3f2] bg-white/85 p-4 dark:border-[#223462] dark:bg-[#081229]/85">
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-[#141b3a] dark:text-slate-100">
                {liveFinalTranscript}
                {liveInterimTranscript && (
                  <span className="italic text-[#64738e] dark:text-slate-400">
                    {liveFinalTranscript ? ' ' : ''}
                    {liveInterimTranscript}
                  </span>
                )}
                {!liveFinalTranscript && !liveInterimTranscript && (
                  <span className="text-[#64738e] dark:text-slate-400">
                    Click Start Live Transcription and speak naturally to capture live text.
                  </span>
                )}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 pt-3 dark:border-sky-400/12">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!liveFinalTranscript}
                  onClick={() => {
                    setLiveFinalTranscript('');
                    setLiveInterimTranscript('');
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-[#52607a] hover:bg-slate-100 disabled:opacity-40 dark:text-slate-300 dark:hover:bg-[#15244d]"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Clear</span>
                </button>
                <button
                  type="button"
                  disabled={!liveFinalTranscript}
                  onClick={() => void handleCopy('live-tx', liveFinalTranscript)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-[#52607a] hover:bg-slate-100 disabled:opacity-40 dark:text-slate-300 dark:hover:bg-[#15244d]"
                >
                  {copiedId === 'live-tx' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>Copy</span>
                </button>
                <button
                  type="button"
                  disabled={!liveFinalTranscript}
                  onClick={() => handleDownloadTxt('omni-live-transcript.txt', liveFinalTranscript)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-[#52607a] hover:bg-slate-100 disabled:opacity-40 dark:text-slate-300 dark:hover:bg-[#15244d]"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Download</span>
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isSaving || !liveFinalTranscript}
                  onClick={() => void handleSaveTranscript('live')}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#cfd8ec] bg-white px-3 text-xs font-semibold text-[#1e295b] hover:bg-[#f1f5ff] disabled:opacity-45 dark:border-[#24396b] dark:bg-[#0d1836] dark:text-slate-100 dark:hover:bg-[#162752]"
                >
                  <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Save</span>
                </button>
                <button
                  type="button"
                  disabled={!liveFinalTranscript}
                  onClick={() =>
                    onSendToChat(
                      `Please summarize the key points and action items from this live transcript:\n\n${liveFinalTranscript}`,
                    )
                  }
                  className="omni-btn-primary inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-white disabled:opacity-45"
                >
                  <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Send to AI Chat</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Mode 3: Upload Audio File Transcription */}
        {mode === 'transcribe-file' && (
          <div className="omni-glass-card flex flex-col gap-5 rounded-2xl p-5 sm:p-6">
            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac,.webm,.aac"
              onChange={(e) => void handleFileChange(e)}
              className="hidden"
            />
            <button
              type="button"
              disabled={isTranscribingFile}
              onClick={() => fileInputRef.current?.click()}
              className="flex min-h-[140px] w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[#c5d1ec] bg-white/65 px-4 py-6 text-center transition-colors hover:border-[#4f46e5] hover:bg-[#eef2ff]/60 disabled:opacity-60 dark:border-[#284078] dark:bg-[#0a1632]/70 dark:hover:border-sky-400"
            >
              {isTranscribingFile ? (
                <Loader2 className="h-7 w-7 animate-spin text-[#4f46e5] dark:text-sky-300" aria-hidden="true" />
              ) : (
                <Upload className="h-7 w-7 text-[#4f46e5] dark:text-sky-300" aria-hidden="true" />
              )}
              <span className="text-sm font-semibold text-[#141b3a] dark:text-white">
                {isTranscribingFile
                  ? `Transcribing ${selectedFileName || 'audio'}…`
                  : 'Upload Audio to Transcribe'}
              </span>
              <span className="text-xs text-[#64738e] dark:text-slate-400">
                Supports MP3, WAV, M4A, OGG, FLAC, WEBM, and AAC (up to 18 MB)
              </span>
            </button>

            {fileTranscript && (
              <>
                <div className="rounded-xl border border-[#dce3f2] bg-white/85 p-4 dark:border-[#223462] dark:bg-[#081229]/85">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64738e] dark:text-slate-400">
                      Transcript · {selectedFileName}
                    </span>
                  </div>
                  <p className="whitespace-pre-wrap text-sm leading-relaxed text-[#141b3a] dark:text-slate-100">
                    {fileTranscript}
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 pt-3 dark:border-sky-400/12">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopy('file-tx', fileTranscript)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-[#52607a] hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-[#15244d]"
                    >
                      {copiedId === 'file-tx' ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>Copy</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleDownloadTxt(
                          `${selectedFileName.replace(/\.[^.]+$/, '') || 'audio'}-transcript.txt`,
                          fileTranscript,
                        )
                      }
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-[#52607a] hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-[#15244d]"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Download</span>
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => void handleSaveTranscript('file')}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#cfd8ec] bg-white px-3 text-xs font-semibold text-[#1e295b] hover:bg-[#f1f5ff] disabled:opacity-45 dark:border-[#24396b] dark:bg-[#0d1836] dark:text-slate-100 dark:hover:bg-[#162752]"
                    >
                      <Save className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Save</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onSendToChat(
                          `Analyze this audio transcript (${selectedFileName}) and list key insights, decisions, and follow-up actions:\n\n${fileTranscript}`,
                        )
                      }
                      className="omni-btn-primary inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-white"
                    >
                      <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Send to AI Chat</span>
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* Saved History (Transcripts & Translations) */}
        {(savedTranscripts.length > 0 || savedTranslations.length > 0) && (
          <section className="space-y-2.5 pb-4" aria-label="Saved audio history">
            <h3 className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#64738e] dark:text-slate-400">
              Recent Saved Audio
            </h3>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {savedTranslations.slice(0, 4).map((row) => (
                <div
                  key={`tr-${row.id}`}
                  className="omni-glass-card rounded-xl p-3.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-[#1d4ed8] dark:text-sky-300">
                    <span>Translation · {row.targetLanguage.toUpperCase()} ({row.voiceName})</span>
                    <button
                      type="button"
                      onClick={() => onSendToChat(`Refine this translation:\n${row.translatedText}`)}
                      className="text-[#475569] hover:text-[#141b3a] dark:text-slate-300 dark:hover:text-white"
                    >
                      Open in Chat
                    </button>
                  </div>
                  <p className="mt-1.5 line-clamp-2 text-[#1e293b] dark:text-slate-100">
                    {row.translatedText}
                  </p>
                </div>
              ))}
              {savedTranscripts.slice(0, 4).map((row) => (
                <div
                  key={`tx-${row.id}`}
                  className="omni-glass-card rounded-xl p-3.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-[#3730a3] dark:text-indigo-300">
                    <span className="truncate">{row.title}</span>
                    <button
                      type="button"
                      onClick={() => onSendToChat(`Summarize this transcript:\n${row.text}`)}
                      className="shrink-0 text-[#475569] hover:text-[#141b3a] dark:text-slate-300 dark:hover:text-white"
                    >
                      Open in Chat
                    </button>
                  </div>
                  <p className="mt-1.5 line-clamp-2 text-[#1e293b] dark:text-slate-100">
                    {row.text}
                  </p>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
