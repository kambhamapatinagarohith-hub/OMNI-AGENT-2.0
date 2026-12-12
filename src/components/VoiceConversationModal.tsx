import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  AudioLines,
  Mic,
  MicOff,
  PhoneOff,
  Send,
  Volume2,
  Wrench,
  X,
} from 'lucide-react';
import {
  LIVE_INPUT_SAMPLE_RATE,
  LIVE_OUTPUT_SAMPLE_RATE,
  computeAudioLevel,
  float32ToPcm16Base64,
  pcm16Base64ToFloat32,
} from '../lib/audio';
import { getInMemorySessionToken } from '../lib/autonomousClient';
import { type NoteItem } from '../lib/notes';
import { resolveUnifiedAgentHeaderStatus } from '../lib/conversationExperience';
import {
  LIVE_VOICE_OPTIONS,
  type ChatbotRoleId,
  type LiveVoiceName,
} from '../lib/prompts';
import { classifyErrorHeading, STATUS_TONE_STYLES } from '../lib/statusTone';
import type { ToolCallRecord } from '../types/chat';
import { UnifiedStatusBadge } from './UnifiedStatusBadge';

export interface VoiceTranscriptTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  toolCalls?: ToolCallRecord[];
}

interface VoiceConversationModalProps {
  isOpen: boolean;
  roleId: ChatbotRoleId;
  notes: NoteItem[];
  onClose: () => void;
  onNotesUpdated: (notes: NoteItem[]) => void;
  onSaveTranscript: (turns: VoiceTranscriptTurn[]) => void;
}

type VoiceStatus = 'idle' | 'connecting' | 'listening' | 'speaking' | 'error';

export function VoiceConversationModal({
  isOpen,
  roleId,
  notes,
  onClose,
  onNotesUpdated,
  onSaveTranscript,
}: VoiceConversationModalProps) {
  const [voiceName, setVoiceName] = useState<LiveVoiceName>('Zephyr');
  const [status, setStatus] = useState<VoiceStatus>('idle');
  const [isMuted, setIsMuted] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [turns, setTurns] = useState<VoiceTranscriptTurn[]>([]);
  const [micLevel, setMicLevel] = useState(0);
  const [speakerLevel, setSpeakerLevel] = useState(0);
  const [textNudge, setTextNudge] = useState('');

  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const nextStartTimeRef = useRef<number>(0);
  const isMutedRef = useRef<boolean>(false);
  const turnsRef = useRef<VoiceTranscriptTurn[]>([]);
  const pendingToolsRef = useRef<ToolCallRecord[]>([]);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);
  const savedOnExitRef = useRef<boolean>(false);
  const statusRef = useRef<VoiceStatus>('idle');



  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  useEffect(() => {
    turnsRef.current = turns;
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [turns]);

  const stopPlaybackQueue = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // Ignore already stopped sources
      }
    }
    activeSourcesRef.current.clear();
    nextStartTimeRef.current = 0;
    setSpeakerLevel(0);
  }, []);

  const cleanupSession = useCallback(() => {
    stopPlaybackQueue();

    if (processorRef.current) {
      processorRef.current.onaudioprocess = null;
      try {
        processorRef.current.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      processorRef.current = null;
    }

    if (sourceRef.current) {
      try {
        sourceRef.current.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      sourceRef.current = null;
    }

    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }

    if (inputCtxRef.current) {
      inputCtxRef.current.close().catch(() => {});
      inputCtxRef.current = null;
    }

    if (outputCtxRef.current) {
      outputCtxRef.current.close().catch(() => {});
      outputCtxRef.current = null;
    }

    if (wsRef.current) {
      const ws = wsRef.current;
      wsRef.current = null;
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close();
      }
    }

    setMicLevel(0);
    setSpeakerLevel(0);
  }, [stopPlaybackQueue]);

  useEffect(() => {
    if (!isOpen) {
      cleanupSession();
      setStatus('idle');
      setErrorMessage(null);
      setIsMuted(false);
      setTurns([]);
      pendingToolsRef.current = [];
      savedOnExitRef.current = false;
    }
  }, [isOpen, cleanupSession]);

  useEffect(() => {
    return () => {
      cleanupSession();
    };
  }, [cleanupSession]);

  const appendTranscriptChunk = useCallback(
    (speaker: 'user' | 'assistant', chunk: string) => {
      const trimmed = chunk;
      if (!trimmed) return;
      setTurns((prev) => {
        const last = prev[prev.length - 1];
        if (last && last.role === speaker) {
          const needsSpace =
            last.text.length > 0 &&
            !/[\s]$/.test(last.text) &&
            !/^[\s.,!?;:']/.test(trimmed);
          const mergedText = `${last.text}${needsSpace ? ' ' : ''}${trimmed}`;
          const nextToolCalls =
            speaker === 'assistant' && pendingToolsRef.current.length > 0
              ? [...(last.toolCalls ?? []), ...pendingToolsRef.current]
              : last.toolCalls;
          if (speaker === 'assistant' && pendingToolsRef.current.length > 0) {
            pendingToolsRef.current = [];
          }
          return [
            ...prev.slice(0, -1),
            { ...last, text: mergedText, toolCalls: nextToolCalls },
          ];
        }

        const attachedTools =
          speaker === 'assistant' && pendingToolsRef.current.length > 0
            ? [...pendingToolsRef.current]
            : undefined;
        if (speaker === 'assistant' && pendingToolsRef.current.length > 0) {
          pendingToolsRef.current = [];
        }

        return [
          ...prev,
          {
            id: `voice_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            role: speaker,
            text: trimmed.trimStart(),
            toolCalls: attachedTools,
          },
        ];
      });
    },
    []
  );

  const playPcmChunk = useCallback((base64Audio: string) => {
    const ctx = outputCtxRef.current;
    if (!ctx) return;

    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const samples = pcm16Base64ToFloat32(base64Audio);
    if (samples.length === 0) return;

    setSpeakerLevel(computeAudioLevel(samples));
    setStatus('speaking');

    const audioBuffer = ctx.createBuffer(1, samples.length, LIVE_OUTPUT_SAMPLE_RATE);
    audioBuffer.copyToChannel(new Float32Array(samples), 0);

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(ctx.destination);

    const startTime = Math.max(ctx.currentTime, nextStartTimeRef.current);
    source.start(startTime);
    nextStartTimeRef.current = startTime + audioBuffer.duration;
    activeSourcesRef.current.add(source);

    source.onended = () => {
      activeSourcesRef.current.delete(source);
      if (activeSourcesRef.current.size === 0) {
        setSpeakerLevel(0);
        setStatus((curr) => (curr === 'speaking' ? 'listening' : curr));
      }
    };
  }, []);

  const startVoiceSession = async () => {
    if (status === 'connecting' || status === 'listening' || status === 'speaking') {
      return;
    }

    cleanupSession();
    setErrorMessage(null);
    setStatus('connecting');
    setIsMuted(false);
    savedOnExitRef.current = false;

    try {
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        throw new Error('Microphone capture is not supported in this browser.');
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;

      const inputCtx = new AudioContext({ sampleRate: LIVE_INPUT_SAMPLE_RATE });
      const outputCtx = new AudioContext({ sampleRate: LIVE_OUTPUT_SAMPLE_RATE });
      inputCtxRef.current = inputCtx;
      outputCtxRef.current = outputCtx;

      if (inputCtx.state === 'suspended') {
        await inputCtx.resume();
      }
      if (outputCtx.state === 'suspended') {
        await outputCtx.resume();
      }

      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/live?roleId=${encodeURIComponent(
        roleId
      )}&voiceName=${encodeURIComponent(voiceName)}&timeZone=${encodeURIComponent(
        timeZone
      )}`;

      const sessionToken = getInMemorySessionToken();
      if (!sessionToken) {
        cleanupSession();
        setErrorMessage('Your session has expired. Please sign in again to start a voice session.');
        setStatus('error');
        return;
      }

      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(JSON.stringify({ type: 'auth', token: sessionToken }));
        ws.send(JSON.stringify({ type: 'notes_sync', notes }));
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string) as {
            type?: string;
            data?: string;
            text?: string;
            message?: string;
            toolCall?: ToolCallRecord;
            notes?: NoteItem[];
          };

          switch (msg.type) {
            case 'ready':
              setStatus('listening');
              break;
            case 'audio':
              if (msg.data) {
                playPcmChunk(msg.data);
              }
              break;
            case 'input_transcript':
              if (msg.text) {
                appendTranscriptChunk('user', msg.text);
              }
              break;
            case 'output_transcript':
              if (msg.text) {
                appendTranscriptChunk('assistant', msg.text);
              }
              break;
            case 'interrupted':
              stopPlaybackQueue();
              setStatus('listening');
              break;
            case 'turn_complete':
              if (activeSourcesRef.current.size === 0) {
                setStatus((curr) => (curr === 'speaking' ? 'listening' : curr));
              }
              break;
            case 'tool_call':
              if (msg.toolCall) {
                pendingToolsRef.current = [...pendingToolsRef.current, msg.toolCall];
              }
              break;
            case 'notes_updated':
              if (Array.isArray(msg.notes)) {
                onNotesUpdated(msg.notes);
              }
              break;
            case 'error':
              setErrorMessage(msg.message || 'Voice connection encountered an error.');
              setStatus('error');
              cleanupSession();
              break;
            case 'closed':
              setStatus((curr) => (curr === 'error' ? 'error' : 'idle'));
              cleanupSession();
              break;
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onerror = () => {
        setErrorMessage('Could not establish a real-time voice WebSocket connection.');
        setStatus('error');
        cleanupSession();
      };

      ws.onclose = () => {
        if (statusRef.current === 'connecting') {
          setErrorMessage('Voice session closed before connecting.');
          setStatus('error');
          return;
        }
        setStatus((curr) => (curr === 'error' ? 'error' : 'idle'));
      };

      const source = inputCtx.createMediaStreamSource(stream);
      const processor = inputCtx.createScriptProcessor(4096, 1, 1);
      sourceRef.current = source;
      processorRef.current = processor;

      source.connect(processor);
      processor.connect(inputCtx.destination);

      processor.onaudioprocess = (e) => {
        if (isMutedRef.current) {
          setMicLevel(0);
          return;
        }
        const channel = e.inputBuffer.getChannelData(0);
        setMicLevel(computeAudioLevel(channel));
        const activeWs = wsRef.current;
        if (activeWs && activeWs.readyState === WebSocket.OPEN) {
          const base64Pcm = float32ToPcm16Base64(
            channel,
            inputCtx.sampleRate,
            LIVE_INPUT_SAMPLE_RATE
          );
          activeWs.send(JSON.stringify({ type: 'audio', data: base64Pcm }));
        }
      };
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to access microphone for voice conversation.';
      setErrorMessage(
        msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('denied')
          ? 'Microphone permission was denied. Allow microphone access in your browser to use Voice Conversations.'
          : msg
      );
      setStatus('error');
      cleanupSession();
    }
  };

  const handleEndAndClose = useCallback(() => {
    cleanupSession();
    setStatus('idle');
    if (!savedOnExitRef.current && turnsRef.current.length > 0) {
      savedOnExitRef.current = true;
      onSaveTranscript(turnsRef.current);
    }
    onClose();
  }, [cleanupSession, onSaveTranscript, onClose]);

  const handleSendTextNudge = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = textNudge.trim();
    if (!trimmed) return;
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify({ type: 'text', text: trimmed }));
    appendTranscriptChunk('user', trimmed);
    setTextNudge('');
  };

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleEndAndClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, handleEndAndClose]);

  if (!isOpen) return null;

  const isSessionLive =
    status === 'connecting' || status === 'listening' || status === 'speaking';
  const activeBarLevel = status === 'speaking' ? speakerLevel : micLevel;
  const barHeights = [0.45, 0.75, 1, 0.75, 0.45].map((weight) =>
    isSessionLive ? Math.max(18, Math.min(100, Math.round(18 + activeBarLevel * weight * 82))) : 18
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Voice Conversation"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0b1229]/50 p-2 backdrop-blur-[2px] sm:p-4 dark:bg-black/75"
    >
      <div className="omni-notice-enter flex max-h-[calc(100%-0.5rem)] sm:max-h-[88dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[#d5def0] bg-white shadow-2xl dark:border-[#213362] dark:bg-[#09122a]">
        {/* Unified Minimal Header */}
        <div className="omni-surface-header flex shrink-0 items-center justify-between gap-2 border-b px-4 py-3 sm:px-5 sm:py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <AudioLines className="h-4 w-4 shrink-0 text-[#3730a3] dark:text-indigo-300" aria-hidden="true" />
              <h2 className="truncate font-display text-sm font-semibold text-[#141b3a] dark:text-slate-100">
                Voice
              </h2>
            </div>
            <span
              aria-hidden="true"
              className="h-4 w-px shrink-0 bg-[#cdd7ec] dark:bg-[#233768]"
            />
            <UnifiedStatusBadge
              status={resolveUnifiedAgentHeaderStatus({
                surface: 'voice',
                voiceStatus: status,
              })}
            />
          </div>
          <button
            type="button"
            onClick={handleEndAndClose}
            aria-label="Close voice conversation"
            className="rounded-lg border border-[#d5def0] bg-white/95 p-1.5 text-[#52607a] transition-colors hover:border-[#6366f1]/50 hover:bg-[#f2f5ff] hover:text-[#141b3a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] dark:border-[#24396b] dark:bg-[#0d1836] dark:text-slate-300 dark:hover:border-indigo-400/60 dark:hover:bg-[#15244d] dark:hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Voice Controls & Live Visualizer */}
        <div className="shrink-0 border-b border-[#dce3f2] bg-[#f4f6fc]/85 px-4 py-2.5 sm:px-5 sm:py-4 dark:border-[#1d2d57] dark:bg-[#0c1631]">
          <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
            <div className="flex items-center gap-3">
              <div
                className={`flex h-12 w-12 items-center justify-center gap-1 rounded-full border ${
                  status === 'speaking'
                    ? 'border-[#c3d0f8] bg-[#eef2ff] text-[#3730a3] dark:border-indigo-400/45 dark:bg-indigo-500/20 dark:text-indigo-200'
                    : status === 'listening'
                      ? 'border-[#a7f3d0] bg-[#ecfdf5] text-[#047857] dark:border-emerald-400/45 dark:bg-emerald-500/20 dark:text-emerald-300'
                      : status === 'error'
                        ? 'border-[#fecdd3] bg-[#fff1f2] text-[#be123c] dark:border-rose-400/45 dark:bg-rose-500/20 dark:text-rose-300'
                        : 'border-[#d4ddf2] bg-white text-[#52607a] dark:border-[#24396b] dark:bg-[#081128] dark:text-slate-400'
                }`}
                aria-hidden="true"
              >
                {barHeights.map((pct, idx) => (
                  <span
                    key={idx}
                    className="w-1 rounded-full bg-current transition-all duration-75"
                    style={{ height: `${Math.max(4, Math.round((pct / 100) * 24))}px` }}
                  />
                ))}
              </div>
              <div>
                <div className="text-sm font-semibold text-[#141b3a] dark:text-slate-100">
                  {status === 'idle' && 'Ready to talk'}
                  {status === 'connecting' && 'Connecting to Gemini Live...'}
                  {status === 'listening' &&
                    (isMuted ? 'Microphone muted' : 'Listening — speak anytime')}
                  {status === 'speaking' && 'OmniAgent is speaking'}
                  {status === 'error' && 'Connection issue'}
                </div>
                <div className="text-xs text-[#52607a] dark:text-slate-400">
                  {isSessionLive
                    ? `Voice: ${voiceName} · 16kHz mic / 24kHz audio`
                    : 'Choose a voice and start a live conversation'}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <label htmlFor="live-voice-select" className="text-xs text-[#52607a] dark:text-slate-400">
                Voice
              </label>
              <select
                id="live-voice-select"
                aria-label="Live voice"
                disabled={isSessionLive}
                value={voiceName}
                onChange={(e) => setVoiceName(e.target.value as LiveVoiceName)}
                className="rounded-lg border border-[#cfd8ec] bg-white px-2.5 py-1.5 text-xs font-medium text-[#141b3a] focus:border-[#4f46e5] focus:outline-none disabled:opacity-60 dark:border-[#24396b] dark:bg-[#081128] dark:text-slate-100 dark:focus:border-indigo-400"
              >
                {LIVE_VOICE_OPTIONS.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label} · {v.tone}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {errorMessage && (
            <div
              role="alert"
              className={`omni-notice-enter mt-3 flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs ${STATUS_TONE_STYLES.error.card}`}
            >
              <span
                className={`mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${STATUS_TONE_STYLES.error.iconTile}`}
                aria-hidden="true"
              >
                <AlertCircle className="h-3.5 w-3.5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className={`font-semibold ${STATUS_TONE_STYLES.error.heading}`}>
                  {classifyErrorHeading(errorMessage).heading}
                </div>
                <p className={`mt-0.5 leading-relaxed ${STATUS_TONE_STYLES.error.body}`}>
                  {errorMessage}
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Live Transcript Feed */}
        <div className="omni-chat-canvas min-h-[96px] sm:min-h-[160px] flex-1 overflow-y-auto px-4 py-3 sm:px-5 sm:py-4 space-y-3">
          {turns.length === 0 ? (
            <div className="flex h-full min-h-[80px] sm:min-h-[140px] flex-col items-center justify-center text-center">
              <Volume2 className="h-6 w-6 text-[#9aa8c4] dark:text-slate-600" aria-hidden="true" />
              <p className="mt-2 text-xs font-medium text-[#2b364f] dark:text-slate-300">
                Real-time speech &amp; live captions appear here
              </p>
              <p className="mt-1 max-w-sm text-[11px] leading-relaxed text-[#52607a] dark:text-slate-400">
                You can interrupt mid-sentence, ask for calculations or dates, or save notes by voice.
              </p>
            </div>
          ) : (
            turns.map((turn) => (
              <div
                key={turn.id}
                className={`omni-msg-enter flex flex-col ${
                  turn.role === 'user' ? 'items-end' : 'items-start'
                }`}
              >
                <span className="mb-1 text-[10px] font-medium text-[#52607a] dark:text-slate-400">
                  {turn.role === 'user' ? 'You' : 'OmniAgent'}
                </span>
                {turn.toolCalls && turn.toolCalls.length > 0 && (
                  <div className="mb-1 flex flex-wrap gap-1.5">
                    {turn.toolCalls.map((tc) => (
                      <span
                        key={tc.id}
                        className="inline-flex items-center gap-1 rounded-md border border-[#d5def0] bg-[#eef2ff] px-2 py-0.5 font-mono text-[10px] text-[#3730a3] dark:border-[#24396b] dark:bg-[#13214a] dark:text-indigo-200"
                      >
                        <Wrench className="h-2.5 w-2.5" aria-hidden="true" />
                        {tc.name}
                      </span>
                    ))}
                  </div>
                )}
                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed ${
                    turn.role === 'user'
                      ? 'omni-user-bubble rounded-br-md text-white'
                      : 'omni-ai-card text-[#141b3a] dark:text-slate-100'
                  }`}
                >
                  {turn.text}
                </div>
              </div>
            ))
          )}
          <div ref={transcriptEndRef} />
        </div>

        {/* Footer Actions */}
        <div className="border-t border-[#dce3f2] bg-[#f4f6fc]/80 px-5 py-3.5 space-y-2.5 dark:border-[#1d2d57] dark:bg-[#081127]">
          {isSessionLive && (
            <form onSubmit={handleSendTextNudge} className="flex items-center gap-2">
              <input
                type="text"
                value={textNudge}
                onChange={(e) => setTextNudge(e.target.value)}
                aria-label="Send text prompt to live voice session"
                placeholder="Type a quick follow-up or paste text..."
                className="flex-1 rounded-xl border border-[#cfd8ec] bg-white px-3 py-1.5 text-xs text-[#141b3a] placeholder:text-[#7c89a3] focus:border-[#4f46e5] focus:outline-none dark:border-[#24396b] dark:bg-[#0c1631] dark:text-slate-100 dark:focus:border-indigo-400"
              />
              <button
                type="submit"
                disabled={!textNudge.trim()}
                aria-label="Send text to live session"
                className="inline-flex items-center justify-center rounded-xl border border-[#cfd8ec] bg-white p-1.5 text-[#2b364f] transition-colors hover:border-[#6366f1]/50 hover:bg-[#eef2ff] disabled:opacity-40 dark:border-[#24396b] dark:bg-[#0c1631] dark:text-slate-200 dark:hover:bg-[#15244d]"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </form>
          )}

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {!isSessionLive ? (
                <button
                  type="button"
                  onClick={() => void startVoiceSession()}
                  className="omni-btn-primary inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5]"
                >
                  <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{status === 'error' ? 'Reconnect Voice' : 'Start Voice Chat'}</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setIsMuted((prev) => !prev)}
                    aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                      isMuted
                        ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {isMuted ? (
                      <>
                        <MicOff className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Unmute</span>
                      </>
                    ) : (
                      <>
                        <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Mute</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      cleanupSession();
                      setStatus('idle');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-red-700"
                  >
                    <PhoneOff className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>End Session</span>
                  </button>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={handleEndAndClose}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100"
            >
              {turns.length > 0 ? 'Save & Close' : 'Close'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
