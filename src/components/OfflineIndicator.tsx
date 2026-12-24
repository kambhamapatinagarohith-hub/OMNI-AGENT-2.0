import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="offline-mode-banner"
      className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 z-[110] flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 items-center gap-2.5 rounded-xl border border-amber-400/50 bg-amber-600/95 px-3.5 py-2.5 text-xs font-medium text-white shadow-xl backdrop-blur-md transition-all"
    >
      <WifiOff className="h-4 w-4 shrink-0 animate-pulse" aria-hidden="true" />
      <span className="leading-snug">
        Offline mode — Cached interface is ready. Internet connectivity is required for AI execution and sync.
      </span>
    </div>
  );
};
