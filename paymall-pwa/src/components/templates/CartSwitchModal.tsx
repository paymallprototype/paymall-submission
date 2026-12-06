import React from 'react';
import { usePayMall } from '../../context/PayMallContext';

export const CartSwitchModal: React.FC = () => {
  const { pendingCartConflict, confirmCartSwitch, cancelCartSwitch } = usePayMall();

  if (!pendingCartConflict) return null;

  const modeLabel = pendingCartConflict.mode === 'instore' ? 'In-Store' : 'Online / Takeaway';
  const itemWord = pendingCartConflict.existingItemCount === 1 ? 'item' : 'items';
  const isMartSwitch = pendingCartConflict.kind === 'switch_mart' || !pendingCartConflict.product;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="cart-switch-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 p-4"
    >
      <div className="w-full max-w-sm rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-5 shadow-xl flex flex-col gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-full bg-light-error-container text-light-on-error-container flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
              remove_shopping_cart
            </span>
          </div>
          <div className="min-w-0">
            <h3 id="cart-switch-title" className="font-headline text-title-lg text-light-secondary">
              {isMartSwitch ? 'Switch mart & clear cart?' : 'Replace active cart?'}
            </h3>
            <p className="font-body text-body-sm text-light-on-surface-variant mt-1 leading-relaxed">
              You already have{' '}
              <strong className="text-light-secondary">
                {pendingCartConflict.existingItemCount} {itemWord}
              </strong>{' '}
              from{' '}
              <strong className="text-light-secondary">
                {pendingCartConflict.existingMartName}
              </strong>{' '}
              in your {modeLabel} cart.{' '}
              {isMartSwitch ? (
                <>
                  Switching to{' '}
                  <strong className="text-light-secondary">
                    {pendingCartConflict.newMartName}
                  </strong>{' '}
                  will remove the previous cart items.
                </>
              ) : (
                <>
                  Proceeding to add{' '}
                  <strong className="text-light-secondary">
                    {pendingCartConflict.product?.name}
                  </strong>{' '}
                  from{' '}
                  <strong className="text-light-secondary">
                    {pendingCartConflict.newMartName}
                  </strong>{' '}
                  will remove the previous cart items.
                </>
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={cancelCartSwitch}
            className="rounded-full border border-light-outline-variant px-4 py-2.5 font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low"
          >
            Keep Existing Cart
          </button>
          <button
            type="button"
            onClick={confirmCartSwitch}
            className="rounded-full bg-light-secondary text-light-on-secondary px-5 py-2.5 font-label text-label-md font-bold shadow-sm hover:opacity-95"
          >
            {isMartSwitch ? 'Clear Cart & Switch' : 'Replace Cart & Add'}
          </button>
        </div>
      </div>
    </div>
  );
};
