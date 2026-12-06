import React from 'react';
import { usePayMall } from '../../context/PayMallContext';

export const OfflineIndicator: React.FC = () => {
  const { isOnline, syncQueue, syncStatus, syncNow } = usePayMall();

  if (isOnline && syncQueue.length === 0 && syncStatus !== 'syncing') {
    return null;
  }

  const isOffline = !isOnline;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`mx-4 mt-2 rounded-lg px-3 py-2 flex items-center justify-between gap-2 text-xs font-medium shadow-sm border ${
        isOffline
          ? 'bg-discount-gold text-on-discount-gold border-light-outline-variant'
          : 'bg-light-primary text-light-on-primary border-success/20'
      }`}
    >
      <div className="flex items-center gap-2 min-w-0">
        <span
          className={`w-2 h-2 rounded-full shrink-0 ${
            isOffline ? 'bg-light-secondary animate-pulse' : 'bg-success animate-pulse'
          }`}
          aria-hidden="true"
        />
        <span className="truncate">
          {isOffline
            ? syncQueue.length > 0
              ? `Offline Mode — Cached catalog active • ${syncQueue.length} pending sync`
              : 'Offline Mode — Viewing cached inventory & images'
            : syncStatus === 'syncing'
              ? `Syncing ${syncQueue.length} changes to database...`
              : `${syncQueue.length} offline changes ready to sync`}
        </span>
      </div>
      {isOnline && syncQueue.length > 0 ? (
        <button
          type="button"
          onClick={() => void syncNow()}
          className="shrink-0 rounded-full bg-light-secondary text-light-on-secondary px-2.5 py-0.5 font-label text-[11px] font-bold"
        >
          Sync
        </button>
      ) : null}
    </div>
  );
};
