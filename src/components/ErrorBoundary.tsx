import React from 'react';
import { AlertTriangle, RotateCcw, RefreshCw } from 'lucide-react';
import { reportClientError } from '../lib/autonomousClient';
import { STATUS_TONE_STYLES } from '../lib/statusTone';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  variant?: 'fullscreen' | 'section' | 'modal';
  sectionName?: string;
  onReset?: () => void;
  onDismiss?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  refId: string | null;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, refId: null };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    const refId = `ui_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    return { hasError: true, refId };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    const component = this.props.sectionName || 'AppRoot';
    reportClientError({
      component: `ErrorBoundary:${component}`,
      summary: error?.message || 'Unexpected rendering error caught by boundary',
      diagnostic: errorInfo?.componentStack?.slice(0, 320),
      severity: this.props.variant === 'fullscreen' ? 'high' : 'medium',
      recoveryStatus: 'recovered',
      category: 'frontend',
    });
  }

  private handleReset = () => {
    this.setState({ hasError: false, refId: null });
    this.props.onReset?.();
  };

  private handleDismiss = () => {
    this.setState({ hasError: false, refId: null });
    this.props.onDismiss?.();
  };

  private handleReload = () => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const isFullscreen = this.props.variant === 'fullscreen';
    const isModal = this.props.variant === 'modal';
    const sectionLabel = this.props.sectionName || 'This section';

    if (isFullscreen) {
      return (
        <div className="omni-chat-canvas flex min-h-screen w-full items-center justify-center px-4 py-10 text-[#141b3a] dark:text-slate-100">
          <div className="omni-notice-enter w-full max-w-md rounded-2xl border border-[#dce3f2] bg-white p-7 shadow-[0_18px_40px_-20px_rgba(20,27,58,0.22)] dark:border-[#213362] dark:bg-[#0c1632]">
            <div className={`mb-4 flex h-11 w-11 items-center justify-center rounded-xl ${STATUS_TONE_STYLES.warning.iconTile}`}>
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </div>
            <h1 className="font-display text-lg font-bold tracking-tight text-[#141b3a] dark:text-white">
              Temporary display interruption
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[#52607a] dark:text-slate-300">
              We encountered a temporary issue while rendering the workspace. Your saved chats and
              notes remain intact. Please try again.
            </p>
            {this.state.refId && (
              <p className="mt-3 font-mono text-[11px] tabular-nums text-[#64738e] dark:text-slate-400">
                Reference: {this.state.refId}
              </p>
            )}
            <div className="mt-6 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={this.handleReset}
                className="omni-btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5]"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                Try again
              </button>
              <button
                type="button"
                onClick={this.handleReload}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#d4ddf2] bg-white px-4 py-2 text-sm font-semibold text-[#2b364f] transition-colors hover:border-[#b7c5e4] hover:bg-[#f4f6fc] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] dark:border-[#24396b] dark:bg-[#09132c] dark:text-slate-200 dark:hover:bg-[#15244d]"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                Reload page
              </button>
            </div>
          </div>
        </div>
      );
    }

    if (isModal) {
      return (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${sectionLabel} recovery notice`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0b1229]/50 p-4 backdrop-blur-[2px] dark:bg-black/70"
        >
          <div className="omni-notice-enter w-full max-w-md rounded-2xl border border-[#dce3f2] bg-white p-6 shadow-2xl dark:border-[#213362] dark:bg-[#0c1632]">
            <div className="flex items-center gap-2.5 text-sm font-semibold text-[#141b3a] dark:text-white">
              <span className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${STATUS_TONE_STYLES.warning.iconTile}`}>
                <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              </span>
              <span>{sectionLabel} hit a temporary issue</span>
            </div>
            <p className="mt-2.5 text-xs leading-relaxed text-[#52607a] dark:text-slate-300">
              We encountered a temporary issue. Your request has not been completed and your main
              workspace remains safe. Please try again.
            </p>
            {this.state.refId && (
              <p className="mt-2 font-mono text-[11px] tabular-nums text-[#64738e] dark:text-slate-400">
                Reference: {this.state.refId}
              </p>
            )}
            <div className="mt-5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={this.handleReset}
                className="omni-btn-primary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5]"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Try again
              </button>
              <button
                type="button"
                onClick={this.handleDismiss}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#d4ddf2] bg-white px-3.5 py-2 text-xs font-semibold text-[#2b364f] transition-colors hover:border-[#b7c5e4] hover:bg-[#f4f6fc] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] dark:border-[#24396b] dark:bg-[#09132c] dark:text-slate-200 dark:hover:bg-[#15244d]"
              >
                Return to workspace
              </button>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div
        role="alert"
        className={`omni-notice-enter flex w-full flex-col items-start justify-center rounded-2xl border p-4 ${STATUS_TONE_STYLES.warning.card}`}
      >
        <div className={`flex items-center gap-2.5 text-sm font-semibold ${STATUS_TONE_STYLES.warning.heading}`}>
          <span className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${STATUS_TONE_STYLES.warning.iconTile}`}>
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
          <span>{sectionLabel} hit a temporary issue</span>
        </div>
        <p className={`mt-1.5 pl-9 text-xs leading-relaxed ${STATUS_TONE_STYLES.warning.body}`}>
          We encountered a temporary issue in this panel. Other parts of the workspace remain usable.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-3 pl-9">
          <button
            type="button"
            onClick={this.handleReset}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 ${STATUS_TONE_STYLES.warning.secondaryButton}`}
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry panel
          </button>
          {this.state.refId && (
            <span className={`font-mono text-[11px] tabular-nums ${STATUS_TONE_STYLES.warning.refText}`}>
              Ref: {this.state.refId}
            </span>
          )}
        </div>
      </div>
    );
  }
}
