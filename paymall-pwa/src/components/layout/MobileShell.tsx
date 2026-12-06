import React from 'react';
import { AppRoute, usePayMall } from '../../context/PayMallContext';
import { OfflineIndicator } from './OfflineIndicator';

interface MobileShellProps {
  children: React.ReactNode;
  hideBottomNav?: boolean;
  darkSurface?: boolean;
  stickyBar?: React.ReactNode;
}

export const MobileShell: React.FC<MobileShellProps> = ({
  children,
  hideBottomNav = false,
  darkSurface = false,
  stickyBar,
}) => {
  const { route, navigate, mode, billSummary, toast } = usePayMall();

  const isOnlineTheme = mode === 'online';
  const surfaceClass = darkSurface
    ? 'bg-light-secondary text-light-on-secondary'
    : isOnlineTheme
      ? 'bg-info-container text-light-on-surface'
      : 'bg-light-surface text-light-on-surface';

  const activeNavColor = isOnlineTheme ? 'text-on-info-container' : 'text-success';

  const navItemClass = (active: boolean) =>
    `flex flex-col items-center justify-center gap-0.5 transition-colors ${
      active
        ? `${activeNavColor} font-bold`
        : 'text-light-on-surface-variant hover:text-light-secondary'
    }`;

  const isHomeActive = route === 'home' || route === 'mart' || route === 'product';
  const isOrdersActive = route === 'orders' || route === 'order-details';
  const isCenterActive = isOnlineTheme ? route === 'offers' : route === 'scan';
  const isCartActive = route === 'cart';
  const isAccountsActive = route === 'accounts';

  const centerTarget: AppRoute = isOnlineTheme ? 'offers' : 'scan';
  const centerLabel = isOnlineTheme ? 'Offers' : 'Scan';
  const centerIcon = isOnlineTheme ? 'local_offer' : 'qr_code_scanner';

  return (
    <div className={`min-h-screen w-full ${darkSurface ? 'bg-light-secondary' : isOnlineTheme ? 'bg-info-container/60' : 'bg-light-surface-container/60'}`}>
      <div
        data-route={route}
        data-mode={mode}
        className={`relative min-h-screen max-w-[430px] mx-auto flex flex-col shadow-sm ${surfaceClass} ${
          hideBottomNav ? '' : stickyBar ? 'pb-40' : 'pb-24'
        }`}
      >
        <OfflineIndicator />

        {children}

        {toast ? (
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-24 left-1/2 -translate-x-1/2 z-50 max-w-[390px] w-[calc(100%-2rem)] pointer-events-none rounded-full bg-light-secondary text-light-on-secondary px-4 py-2.5 shadow-lg flex items-center justify-center gap-2 font-label text-label-md text-center"
          >
            <span className="material-symbols-outlined text-[18px] text-discount-gold" aria-hidden="true">
              check_circle
            </span>
            <span>{toast}</span>
          </div>
        ) : null}

        {stickyBar ? (
          <div className="fixed bottom-[64px] left-0 right-0 max-w-[430px] mx-auto bg-light-surface-container-lowest border-t border-light-outline-variant px-4 py-3 z-40 shadow-md">
            {stickyBar}
          </div>
        ) : null}

        {!hideBottomNav ? (
          <nav
            aria-label="Main navigation"
            className="fixed bottom-0 left-0 right-0 max-w-[430px] mx-auto bg-light-surface-container-lowest border-t border-light-outline-variant px-2 py-2 z-40"
          >
            <div className="grid grid-cols-5 items-center">
              <button
                type="button"
                onClick={() => navigate('home')}
                className={navItemClass(isHomeActive)}
                aria-label="Home"
              >
                <span
                  className="material-symbols-outlined text-[24px]"
                  style={isHomeActive ? { fontVariationSettings: "'FILL' 1" } : undefined}
                  aria-hidden="true"
                >
                  home
                </span>
                <span className="font-label text-label-sm">Home</span>
              </button>

              <button
                type="button"
                onClick={() => navigate('orders')}
                className={navItemClass(isOrdersActive)}
                aria-label="Orders"
              >
                <span
                  className="material-symbols-outlined text-[24px]"
                  style={isOrdersActive ? { fontVariationSettings: "'FILL' 1" } : undefined}
                  aria-hidden="true"
                >
                  receipt_long
                </span>
                <span className="font-label text-label-sm">Orders</span>
              </button>

              <button
                type="button"
                onClick={() => navigate(centerTarget)}
                aria-label={centerLabel}
                className="flex flex-col items-center justify-center -mt-6"
              >
                <span
                  className={`w-14 h-14 rounded-full border-4 border-light-surface-container-lowest shadow-md flex items-center justify-center transition-colors ${
                    isCenterActive
                      ? isOnlineTheme
                        ? 'bg-on-info-container text-on-info'
                        : 'bg-light-secondary text-light-on-secondary'
                      : isOnlineTheme
                        ? 'bg-info-container text-on-info-container'
                        : 'bg-light-primary text-light-on-primary'
                  }`}
                >
                  <span className="material-symbols-outlined text-[28px]" aria-hidden="true">
                    {centerIcon}
                  </span>
                </span>
                <span
                  className={`font-label text-label-sm mt-0.5 ${
                    isCenterActive
                      ? `${activeNavColor} font-bold`
                      : 'text-light-on-surface-variant'
                  }`}
                >
                  {centerLabel}
                </span>
              </button>

              <button
                type="button"
                onClick={() => navigate('cart')}
                className={`relative ${navItemClass(isCartActive)}`}
                aria-label={`Cart (${billSummary.unitCount} items)`}
              >
                <span
                  className="material-symbols-outlined text-[24px]"
                  style={isCartActive ? { fontVariationSettings: "'FILL' 1" } : undefined}
                  aria-hidden="true"
                >
                  shopping_cart
                </span>
                {billSummary.unitCount > 0 ? (
                  <span className="absolute -top-0.5 right-3 min-w-[16px] h-4 px-1 rounded-full bg-discount-gold text-on-discount-gold font-label text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {billSummary.unitCount}
                  </span>
                ) : null}
                <span className="font-label text-label-sm">Cart</span>
              </button>

              <button
                type="button"
                onClick={() => navigate('accounts')}
                className={navItemClass(isAccountsActive)}
                aria-label="Accounts"
              >
                <span
                  className="material-symbols-outlined text-[24px]"
                  style={isAccountsActive ? { fontVariationSettings: "'FILL' 1" } : undefined}
                  aria-hidden="true"
                >
                  person
                </span>
                <span className="font-label text-label-sm">Accounts</span>
              </button>
            </div>
          </nav>
        ) : null}
      </div>
    </div>
  );
};
