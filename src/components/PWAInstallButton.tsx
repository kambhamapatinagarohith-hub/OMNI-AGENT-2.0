import React, { useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'header' | 'sidebar';
  className?: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'header',
  className = '',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [installing, setInstalling] = useState(false);

  // Never display when already launched as an installed standalone PWA
  if (isInstalled) {
    return null;
  }

  // Only show when browser offers native install prompt OR user is on iOS/iPadOS Safari
  if (!isInstallable && !isIOS) {
    return null;
  }

  const handleInstallClick = async () => {
    if (isIOS && !isInstallable) {
      setShowIOSGuide(true);
      return;
    }
    setInstalling(true);
    try {
      await install();
    } finally {
      setInstalling(false);
    }
  };

  const baseClasses =
    variant === 'sidebar'
      ? 'flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#2563eb]/30 bg-gradient-to-r from-[#eff5ff] to-white px-3 py-2 text-[11.5px] font-semibold text-[#1d4ed8] transition hover:border-[#2563eb] hover:bg-[#e7f0ff] dark:border-sky-400/35 dark:from-[#0f224f] dark:to-[#0a1533] dark:text-sky-200 dark:hover:border-sky-300'
      : 'inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg border border-[#2563eb]/30 bg-[#eff5ff] px-2.5 py-1.5 text-[11px] font-semibold text-[#1d4ed8] transition hover:border-[#2563eb] hover:bg-[#e0ecff] dark:border-sky-400/35 dark:bg-[#0f224f] dark:text-sky-200 dark:hover:border-sky-300';

  return (
    <>
      <button
        type="button"
        data-testid={`pwa-install-btn-${variant}`}
        disabled={installing}
        onClick={() => void handleInstallClick()}
        aria-label={isIOS && !isInstallable ? 'Install OMNI 2.0 on iPhone or iPad' : 'Install OMNI 2.0 app'}
        className={`${baseClasses} disabled:opacity-60 ${className}`}
      >
        {isIOS && !isInstallable ? (
          <Smartphone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        )}
        <span className="whitespace-nowrap">
          {installing ? 'Installing…' : isIOS && !isInstallable ? 'Add to Home' : 'Install App'}
        </span>
      </button>

      {showIOSGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="omni-ios-install-title"
          className="fixed inset-0 z-[120] flex items-end justify-center bg-slate-950/55 p-4 backdrop-blur-xs sm:items-center"
          onClick={() => setShowIOSGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-[#dce4f3] bg-white p-5 shadow-2xl dark:border-[#1e315d] dark:bg-[#0b1633]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="omni-ios-install-title"
                  className="text-base font-bold text-[#141b3a] dark:text-white"
                >
                  Install OMNI 2.0
                </h2>
                <p className="mt-0.5 text-xs text-[#52607a] dark:text-slate-300">
                  Add OMNI 2.0 to your Home Screen for full-screen standalone access.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                aria-label="Close install instructions"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#52607a] hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-[#13224a]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <ol className="mt-4 space-y-2.5 text-xs leading-relaxed text-[#334155] dark:text-slate-200">
              <li className="flex items-start gap-2.5">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#2563eb] text-[10px] font-bold text-white">
                  1
                </span>
                <span>
                  Tap the <Share className="mx-0.5 inline h-3.5 w-3.5 align-text-bottom text-[#2563eb] dark:text-sky-300" aria-hidden="true" />{' '}
                  <strong>Share</strong> button in Safari’s toolbar.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#2563eb] text-[10px] font-bold text-white">
                  2
                </span>
                <span>
                  Scroll down and tap <strong>Add to Home Screen</strong>.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#2563eb] text-[10px] font-bold text-white">
                  3
                </span>
                <span>
                  Tap <strong>Add</strong> to launch OMNI 2.0 like a native app.
                </span>
              </li>
            </ol>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-5 flex min-h-[44px] w-full items-center justify-center rounded-xl bg-[#2563eb] px-4 text-xs font-semibold text-white transition hover:bg-[#1d4ed8]"
            >
              Got It
            </button>
          </div>
        </div>
      )}
    </>
  );
};
