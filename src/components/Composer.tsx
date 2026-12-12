import { useRef, type FormEvent, type KeyboardEvent } from 'react';
import { ArrowUp, AudioLines, Bot, Loader2, MessageSquare, Square } from 'lucide-react';

export type ExecutionMode = 'chat' | 'autonomous';

interface ComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onCancel?: () => void;
  onStartVoice: () => void;
  isLoading: boolean;
  isCompactLandscape?: boolean;
  executionMode: ExecutionMode;
  onChangeExecutionMode: (mode: ExecutionMode) => void;
}

export function Composer({
  value,
  onChange,
  onSubmit,
  onCancel,
  onStartVoice,
  isLoading,
  isCompactLandscape = false,
  executionMode,
  onChangeExecutionMode,
}: ComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!isLoading && value.trim()) {
      onSubmit();
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!isLoading && value.trim()) {
        onSubmit();
      }
    }
  };

  return (
    <div
      className={`omni-surface-composer border-t ${
        isCompactLandscape ? 'px-3 py-1.5 sm:px-5 sm:py-2' : 'px-4 py-3 sm:px-8 sm:py-4'
      }`}
    >
      <div className="mx-auto max-w-3xl">
        {/* Primary Operating Mode Switch: Chat / Automation */}
        <div
          className={`flex items-center justify-between gap-2 text-xs ${
            isCompactLandscape ? 'mb-1.5' : 'mb-2.5'
          }`}
        >
          <div
            role="group"
            aria-label="Operating mode"
            className="grid h-9 w-full grid-cols-2 items-center gap-0.5 rounded-xl border border-[#cfd8ec] bg-white/95 p-0.5 shadow-[0_1px_3px_rgba(20,27,58,0.05)] sm:inline-flex sm:h-8 sm:w-auto shrink-0 dark:border-[#233768] dark:bg-[#0c1631]"
          >
            <button
              type="button"
              disabled={isLoading}
              aria-pressed={executionMode === 'chat'}
              onClick={() => onChangeExecutionMode('chat')}
              className={`inline-flex h-full items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-all duration-150 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#4f46e5] ${
                executionMode === 'chat'
                  ? 'omni-btn-primary text-white'
                  : 'text-[#52607a] hover:bg-[#eef2ff] hover:text-[#141b3a] dark:text-slate-300 dark:hover:bg-[#15244d] dark:hover:text-white'
              }`}
            >
              <MessageSquare className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Chat</span>
            </button>
            <button
              type="button"
              disabled={isLoading}
              aria-pressed={executionMode === 'autonomous'}
              onClick={() => onChangeExecutionMode('autonomous')}
              className={`inline-flex h-full items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-all duration-150 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#4f46e5] ${
                executionMode === 'autonomous'
                  ? 'omni-btn-primary text-white'
                  : 'text-[#52607a] hover:bg-[#eef2ff] hover:text-[#141b3a] dark:text-slate-300 dark:hover:bg-[#15244d] dark:hover:text-white'
              }`}
            >
              <Bot className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Automation</span>
            </button>
          </div>
        </div>

        <form
          onSubmit={handleFormSubmit}
          className={`omni-composer-frame flex items-end gap-2 rounded-2xl border ${
            isCompactLandscape ? 'p-1.5' : 'p-2'
          }`}
        >
          <textarea
            ref={textareaRef}
            rows={isCompactLandscape ? 1 : 2}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={isLoading}
            aria-label={
              executionMode === 'autonomous'
                ? 'Enter automation objective'
                : 'Message OmniAgent'
            }
            placeholder={
              executionMode === 'autonomous'
                ? 'Describe your goal to run an end-to-end automated workflow (analyze documents, plan steps, generate deliverables)...'
                : 'Ask OmniAgent anything — write, research, calculate, analyze, code, or plan...'
            }
            className={`flex-1 resize-none bg-transparent px-2.5 text-[#141b3a] placeholder:text-[#7c89a3] focus:outline-none disabled:opacity-60 dark:text-slate-100 dark:placeholder:text-slate-400 ${
              isCompactLandscape
                ? 'max-h-24 min-h-[34px] py-1 text-sm leading-snug'
                : 'max-h-40 min-h-[44px] py-1.5 text-[15px] leading-relaxed'
            }`}
          />
          <button
            type="button"
            disabled={isLoading}
            onClick={onStartVoice}
            aria-label="Start voice conversation"
            title="Start voice conversation"
            className={`inline-flex items-center gap-1.5 rounded-xl border border-[#cfd8ec] bg-[#f2f5fc] px-2.5 text-xs font-medium text-[#1e295b] transition-all duration-150 hover:border-[#6366f1]/55 hover:bg-[#e7edfb] hover:text-[#141b3a] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] shrink-0 dark:border-[#24396b] dark:bg-[#111f42] dark:text-slate-100 dark:hover:border-indigo-400/60 dark:hover:bg-[#182c5c] dark:hover:text-indigo-100 ${
              isCompactLandscape ? 'h-8' : 'h-10 sm:px-3.5'
            }`}
          >
            <AudioLines className="h-4 w-4 text-[#3730a3] dark:text-indigo-300" aria-hidden="true" />
            <span className="hidden sm:inline">Voice</span>
          </button>
          {isLoading && onCancel ? (
            <button
              type="button"
              onClick={onCancel}
              aria-label="Stop response"
              title="Stop generating"
              data-testid="stop-generation-btn"
              className={`inline-flex shrink-0 items-center justify-center rounded-xl border border-[#cfd8ec] bg-[#eef2ff] text-[#3730a3] transition-all duration-150 hover:border-[#6366f1]/60 hover:bg-[#e0e7ff] active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] dark:border-indigo-500/40 dark:bg-indigo-950/60 dark:text-indigo-200 dark:hover:bg-indigo-900/70 ${
                isCompactLandscape ? 'h-8 w-8' : 'h-10 w-10'
              }`}
            >
              <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={isLoading || !value.trim()}
              aria-label={
                executionMode === 'autonomous' ? 'Run automation' : 'Send message'
              }
              className={`omni-btn-primary inline-flex shrink-0 items-center justify-center rounded-xl active:scale-[0.96] disabled:cursor-not-allowed disabled:bg-none disabled:bg-[#e4e9f5] disabled:text-[#6b7894] disabled:shadow-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] dark:disabled:bg-none dark:disabled:bg-[#192852] dark:disabled:text-slate-300 ${
                isCompactLandscape ? 'h-8 w-8' : 'h-10 w-10'
              }`}
            >
              {isLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <ArrowUp className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          )}
        </form>
        {!isCompactLandscape && (
          <p className="mt-2 text-center text-[11px] font-medium text-[#52607a] dark:text-slate-400">
            {executionMode === 'autonomous'
              ? 'Automation Mode · Plans, executes, and verifies your objective automatically'
              : 'Enter to send · Shift+Enter for new line'}
          </p>
        )}
      </div>
    </div>
  );
}
