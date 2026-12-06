import React, { useState } from 'react';
import { usePWAInstall } from '../../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'compact' | 'card';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'compact' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={
          variant === 'card'
            ? 'w-full rounded-md bg-success text-on-success py-3 px-4 font-label text-label-lg flex items-center justify-center gap-2 shadow-sm hover:opacity-95 transition-opacity'
            : 'inline-flex items-center gap-1.5 rounded-full bg-light-primary text-light-on-primary border border-success/20 px-3 py-1.5 font-label text-label-sm font-bold shadow-sm hover:opacity-95 transition-opacity'
        }
      >
        <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
          install_mobile
        </span>
        <span>Install App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={
            variant === 'card'
              ? 'w-full rounded-md bg-light-secondary text-light-on-secondary py-3 px-4 font-label text-label-lg flex items-center justify-center gap-2 shadow-sm'
              : 'inline-flex items-center gap-1.5 rounded-full bg-light-surface-container-lowest border border-light-outline-variant px-3 py-1.5 font-label text-label-sm font-semibold text-light-secondary shadow-sm'
          }
        >
          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
            ios_share
          </span>
          <span>Install on iOS</span>
        </button>

        {showIOSGuide && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          >
            <div className="w-full max-w-sm rounded-xl bg-light-surface-container-lowest p-5 shadow-xl border border-light-outline-variant">
              <h3 id="ios-install-title" className="font-headline text-title-lg text-light-secondary">
                Install PayMall on iPhone / iPad
              </h3>
              <p className="mt-2 font-body text-body-md text-light-on-surface-variant">
                1. Tap the <strong>Share</strong> button in the Safari toolbar.
                <br />
                2. Scroll down and tap <strong>Add to Home Screen</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 w-full rounded-full bg-light-secondary text-light-on-secondary py-2.5 font-label text-label-lg"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
