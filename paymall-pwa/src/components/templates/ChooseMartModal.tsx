import React from 'react';
import { usePayMall } from '../../context/PayMallContext';
import { CachedImage } from './CachedImage';

export const ChooseMartModal: React.FC = () => {
  const {
    pendingScanMartSelection,
    database,
    confirmMartForScan,
    dismissMartSelectorForScan,
  } = usePayMall();

  if (!pendingScanMartSelection) return null;

  const instoreMarts = database.marts.filter(
    (m) => m.mode === 'instore' || m.mode === 'both'
  );
  const martsToShow = instoreMarts.length > 0 ? instoreMarts : database.marts;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="choose-mart-scan-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 p-4"
    >
      <div className="w-full max-w-sm rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-5 shadow-xl flex flex-col gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-full bg-light-primary text-light-on-primary flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
              storefront
            </span>
          </div>
          <div className="min-w-0">
            <h3
              id="choose-mart-scan-title"
              className="font-headline text-title-lg text-light-secondary"
            >
              Choose a mart first
            </h3>
            <p className="font-body text-body-sm text-light-on-surface-variant mt-1 leading-relaxed">
              Please select a store before opening the barcode scanner so scanned items match
              that store&apos;s catalog and prices.
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-2 max-h-60 overflow-y-auto">
          {martsToShow.map((mart) => (
            <button
              key={mart.id}
              type="button"
              onClick={() => confirmMartForScan(mart.id)}
              className="w-full text-left rounded-lg border border-light-outline-variant bg-light-surface-container-low hover:border-light-secondary p-2.5 flex items-center gap-3 transition-colors"
            >
              <CachedImage
                src={mart.image}
                alt={mart.name}
                className="w-11 h-11 rounded-md object-cover shrink-0 border border-light-outline-variant"
              />
              <div className="min-w-0 flex-1">
                <div className="font-title text-title-md text-light-secondary truncate">
                  {mart.name}
                </div>
                <div className="font-body text-body-sm text-light-on-surface-variant truncate">
                  {mart.locationLabel}
                </div>
              </div>
              <span
                className="material-symbols-outlined text-[20px] text-success shrink-0"
                aria-hidden="true"
              >
                qr_code_scanner
              </span>
            </button>
          ))}
        </div>

        <div className="flex justify-end pt-1">
          <button
            type="button"
            onClick={dismissMartSelectorForScan}
            className="rounded-full border border-light-outline-variant px-4 py-2 font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low"
          >
            Choose on Home
          </button>
        </div>
      </div>
    </div>
  );
};
