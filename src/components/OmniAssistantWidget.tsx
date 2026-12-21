import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  AlertCircle,
  ArrowUp,
  ArrowUpRight,
  Loader2,
  RotateCcw,
  X,
} from 'lucide-react';
import { MarkdownRenderer } from './MarkdownRenderer';
import { OmniAgentLogo } from './OmniAgentLogo';
import {
  OMNI_ASSISTANT_CONTEXT_META,
  type OmniAssistantContextId,
  type OmniAssistantHistoryTurn,
} from '../lib/omniAssistant';

interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
}

export interface OmniAssistantWidgetProps {
  context: OmniAssistantContextId;
  isGuest?: boolean;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  /** Shows a sleek floating launcher when there is no workspace header (e.g. Launch / Auth screen). */
  showFloatingButton?: boolean;
}

const STORAGE_KEY = 'omni_ai_assistant_history_v2';
const LEGACY_STORAGE_KEY = 'omni_tech_assistant_history_v1';
const MAX_STORED_MESSAGES = 40;

function loadStoredMessages(): AssistantMessage[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw =
      window.localStorage.getItem(STORAGE_KEY) ??
      window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (m): m is AssistantMessage =>
          Boolean(m) &&
          typeof m === 'object' &&
          typeof (m as AssistantMessage).id === 'string' &&
          ((m as AssistantMessage).role === 'user' || (m as AssistantMessage).role === 'assistant') &&
          typeof (m as AssistantMessage).text === 'string' &&
          Boolean((m as AssistantMessage).text.trim()),
      )
      .slice(-MAX_STORED_MESSAGES);
  } catch {
    return [];
  }
}

export function OmniAssistantWidget({
  context,
  isGuest = false,
  isOpen,
  onOpenChange,
  showFloatingButton = false,
}: OmniAssistantWidgetProps) {
  const [messages, setMessages] = useState<AssistantMessage[]>(() => loadStoredMessages());
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const contextMeta = OMNI_ASSISTANT_CONTEXT_META[context];

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(messages.slice(-MAX_STORED_MESSAGES)));
    } catch {
      // Ignore storage quota errors
    }
  }, [messages]);

  useEffect(() => {
    if (!isOpen) return;
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, isLoading, isOpen]);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 96)}px`;
  }, [input, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const focusTimer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 60);
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        onOpenChange(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, onOpenChange]);

  const sendMessage = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text || isLoading) return;

      setErrorMsg(null);
      setInput('');

      const userMsg: AssistantMessage = {
        id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'user',
        text,
        createdAt: new Date().toISOString(),
      };
      const priorHistory: OmniAssistantHistoryTurn[] = messages.slice(-14).map((m) => ({
        role: m.role,
        text: m.text,
      }));

      setMessages((prev) => [...prev, userMsg].slice(-MAX_STORED_MESSAGES));
      setIsLoading(true);

      try {
        // Automatic routing — picks the optimal model and assistant behavior with zero manual setup.
        const res = await fetch('/api/assistant/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: text,
            history: priorHistory,
            context,
            roleId: 'guide',
            mode: 'auto',
            isGuest,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as { text?: string; error?: string };
        if (!res.ok || !data.text) {
          throw new Error(data.error || 'Unable to reach OMNI AI right now.');
        }

        const assistantMsg: AssistantMessage = {
          id: `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role: 'assistant',
          text: data.text,
          createdAt: new Date().toISOString(),
        };
        setMessages((prev) => [...prev, assistantMsg].slice(-MAX_STORED_MESSAGES));
      } catch (err) {
        const friendly =
          err instanceof Error ? err.message : 'Unable to reach OMNI AI right now.';
        setErrorMsg(friendly);
      } finally {
        setIsLoading(false);
      }
    },
    [context, isGuest, isLoading, messages],
  );

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendMessage(input);
    }
  };

  const handleClearThread = () => {
    setMessages([]);
    setErrorMsg(null);
    try {
      window.localStorage.removeItem(STORAGE_KEY);
      window.localStorage.removeItem(LEGACY_STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  return (
    <>
      {showFloatingButton && !isOpen && (
        <button
          type="button"
          data-testid="omni-assistant-fab"
          onClick={() => onOpenChange(true)}
          aria-label="Open OMNI AI"
          title="OMNI AI"
          className="group fixed right-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-40 inline-flex h-12 w-12 items-center justify-center gap-2 rounded-full border border-white/20 bg-gradient-to-br from-[#0f172a] via-[#1e295b] to-[#2563eb] text-white shadow-[0_12px_30px_-8px_rgba(37,99,235,0.52),0_2px_8px_rgba(15,23,42,0.28)] backdrop-blur-md transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_16px_36px_-8px_rgba(37,99,235,0.62),0_4px_12px_rgba(15,23,42,0.3)] active:scale-[0.95] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] sm:right-5 sm:bottom-5 sm:h-11 sm:w-auto sm:pl-2 sm:pr-4 dark:border-sky-300/25"
        >
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/15 p-1 transition-transform duration-200 group-hover:scale-105">
            <OmniAgentLogo className="h-full w-full" />
          </span>
          <span className="hidden font-display text-[12.5px] font-semibold tracking-[-0.01em] whitespace-nowrap sm:inline">
            OMNI AI
          </span>
        </button>
      )}

      {isOpen && (
        <aside
          role="dialog"
          aria-modal="false"
          aria-label="OMNI AI"
          data-testid="omni-assistant-panel"
          className="omni-notice-enter fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-50 flex max-h-[68dvh] flex-col overflow-hidden rounded-[20px] border border-slate-200/80 bg-white/95 shadow-[0_24px_60px_-18px_rgba(15,23,42,0.3),0_2px_10px_rgba(15,23,42,0.06)] backdrop-blur-xl saturate-150 sm:inset-x-auto sm:right-5 sm:bottom-5 sm:h-[468px] sm:max-h-[calc(100dvh-5.5rem)] sm:w-[356px] dark:border-white/12 dark:bg-[#081024]/95 dark:shadow-[0_24px_64px_-16px_rgba(0,0,0,0.78)]"
        >
          {/* Compact Frosted Header */}
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200/70 px-3.5 py-2.5 dark:border-white/10">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/20 bg-gradient-to-br from-[#0f172a] via-[#1e295b] to-[#2563eb] p-1 shadow-xs">
                <OmniAgentLogo className="h-full w-full" />
              </span>
              <div className="min-w-0 leading-tight">
                <h2 className="truncate font-display text-[13px] font-semibold tracking-[-0.015em] text-slate-900 dark:text-white">
                  OMNI AI
                </h2>
                <p className="truncate text-[10.5px] font-medium text-slate-500 dark:text-slate-400">
                  {contextMeta.label}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-0.5">
              {(messages.length > 0 || errorMsg) && (
                <button
                  type="button"
                  data-testid="omni-assistant-clear"
                  onClick={handleClearThread}
                  aria-label="New chat"
                  title="New chat"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-900/[0.06] hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                data-testid="omni-assistant-close"
                onClick={() => onOpenChange(false)}
                aria-label="Close OMNI AI"
                title="Close"
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-900/[0.06] hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Scrollable Conversation Thread */}
          <div className="flex-1 space-y-2.5 overflow-y-auto px-3.5 py-3">
            {messages.length === 0 ? (
              <div className="flex h-full flex-col justify-between gap-3">
                <div className="space-y-1 pt-0.5">
                  <p className="font-display text-[14px] font-semibold tracking-[-0.02em] text-slate-900 dark:text-white">
                    How can I help?
                  </p>
                  <p className="text-[12px] leading-[1.5] text-slate-500 dark:text-slate-400">
                    {contextMeta.greeting}
                  </p>
                </div>
                <div className="divide-y divide-slate-200/70 overflow-hidden rounded-xl border border-slate-200/75 bg-slate-50/70 dark:divide-white/8 dark:border-white/10 dark:bg-white/[0.03]">
                  {contextMeta.starters.map((starter) => (
                    <button
                      key={starter}
                      type="button"
                      onClick={() => void sendMessage(starter)}
                      className="group flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[12px] font-medium leading-[1.4] text-slate-700 transition-colors hover:bg-white hover:text-slate-950 focus-visible:bg-white focus-visible:outline-none dark:text-slate-200 dark:hover:bg-white/[0.06] dark:hover:text-white"
                    >
                      <span className="min-w-0 flex-1">{starter}</span>
                      <ArrowUpRight
                        className="h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#2563eb] dark:group-hover:text-sky-300"
                        aria-hidden="true"
                      />
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  {msg.role === 'user' ? (
                    <div className="max-w-[84%] rounded-2xl rounded-br-sm bg-gradient-to-br from-[#1e295b] to-[#2563eb] px-3 py-2 text-[12.5px] leading-[1.5] text-white shadow-xs">
                      {msg.text}
                    </div>
                  ) : (
                    <div className="max-w-[92%] rounded-2xl rounded-bl-sm border border-slate-200/75 bg-slate-50/90 px-3 py-2 text-[12.5px] leading-[1.55] text-slate-800 dark:border-white/10 dark:bg-white/[0.045] dark:text-slate-100">
                      <MarkdownRenderer content={msg.text} compact />
                    </div>
                  )}
                </div>
              ))
            )}

            {isLoading && (
              <div className="flex justify-start">
                <div className="inline-flex items-center gap-2 rounded-2xl rounded-bl-sm border border-slate-200/75 bg-slate-50/90 px-3 py-1.5 text-[12px] font-medium text-slate-500 dark:border-white/10 dark:bg-white/[0.045] dark:text-slate-300">
                  <Loader2 className="h-3 w-3 animate-spin text-[#2563eb] dark:text-sky-400" />
                  <span>Thinking…</span>
                </div>
              </div>
            )}

            {errorMsg && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-rose-200/80 bg-rose-50/90 px-2.5 py-2 text-[11.5px] leading-snug text-rose-800 dark:border-rose-500/35 dark:bg-rose-950/40 dark:text-rose-200"
              >
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div ref={threadEndRef} />
          </div>

          {/* Sleek Auto-Sizing Input Bar */}
          <div className="shrink-0 border-t border-slate-200/60 px-3 pb-2.5 pt-2 dark:border-white/8">
            <div className="flex items-end gap-1.5 rounded-xl border border-slate-200/90 bg-slate-50/90 p-1 transition-colors focus-within:border-[#2563eb]/60 focus-within:bg-white dark:border-white/12 dark:bg-white/[0.05] dark:focus-within:border-sky-400/50 dark:focus-within:bg-white/[0.07]">
              <textarea
                ref={inputRef}
                data-testid="omni-assistant-input"
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Ask OMNI AI anything…"
                className="max-h-20 min-h-[30px] flex-1 resize-none bg-transparent px-2 py-1 text-[12.5px] leading-[1.45] text-slate-900 placeholder-slate-400 focus:outline-none dark:text-slate-100 dark:placeholder-slate-500"
              />
              <button
                type="button"
                data-testid="omni-assistant-send"
                onClick={() => void sendMessage(input)}
                disabled={!input.trim() || isLoading}
                aria-label="Send message"
                className="inline-flex h-7.5 w-7.5 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white transition-all hover:bg-[#2563eb] active:scale-[0.94] disabled:bg-slate-200 disabled:text-slate-400 dark:bg-white dark:text-slate-950 dark:hover:bg-sky-300 dark:disabled:bg-white/12 dark:disabled:text-slate-500"
              >
                <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </aside>
      )}
    </>
  );
}
