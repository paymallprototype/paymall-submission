import React, { useState } from 'react';
import { MobileShell } from '../components/layout/MobileShell';
import { PWAInstallButton } from '../components/layout/PWAInstallButton';
import { CachedImage } from '../components/templates/CachedImage';
import { usePayMall } from '../context/PayMallContext';
import { IMG } from '../data/seedData';

export const AccountsPage: React.FC = () => {
  const {
    mode,
    database,
    navigate,
    updateProfile,
    isOnline,
    simulatedOffline,
    setSimulatedOffline,
    syncQueue,
    syncStatus,
    cachedImageCount,
    syncNow,
    refreshImageCache,
    showToast,
    authStatus,
    authUser,
    meProfile,
    roleLabel,
    canAccessAdmin,
    signOut,
  } = usePayMall();

  const [showEditProfile, setShowEditProfile] = useState(false);
  const [nameInput, setNameInput] = useState(database.profile.name);
  const [phoneInput, setPhoneInput] = useState(database.profile.phone);
  const [emailInput, setEmailInput] = useState(database.profile.email);

  const [showAddAddress, setShowAddAddress] = useState(false);
  const [addrLabel, setAddrLabel] = useState('');
  const [addrText, setAddrText] = useState('');

  const isOnlineTheme = mode === 'online';

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    updateProfile({
      ...database.profile,
      name: nameInput.trim() || database.profile.name,
      phone: phoneInput.trim() || database.profile.phone,
      email: emailInput.trim() || database.profile.email,
    });
    setShowEditProfile(false);
  };

  const handleAddAddress = (e: React.FormEvent) => {
    e.preventDefault();
    if (!addrLabel.trim() || !addrText.trim()) return;
    const newAddr = {
      id: `addr-${Date.now()}`,
      label: addrLabel.trim(),
      fullAddress: addrText.trim(),
      isDefault: false,
    };
    updateProfile({
      ...database.profile,
      addresses: [...database.profile.addresses, newAddr],
    });
    setAddrLabel('');
    setAddrText('');
    setShowAddAddress(false);
  };

  return (
    <MobileShell>
      <header className="px-4 pt-4 pb-3 flex flex-col gap-1">
        <h1 className="font-headline text-display-lg-mobile text-light-secondary">Accounts</h1>
        <p className="font-body text-body-sm text-light-on-surface-variant">
          {canAccessAdmin
            ? 'Manage your payments, addresses, offline cache & admin catalog'
            : 'Manage your payments, addresses & offline cache'}
        </p>
      </header>

      <main className="px-4 flex flex-col gap-5">
        {/* Profile Card */}
        <section className="rounded-lg bg-light-surface-container-lowest border border-light-outline-variant p-4 shadow-sm flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span
                className={`w-14 h-14 rounded-full flex items-center justify-center shrink-0 ${
                  isOnlineTheme
                    ? 'bg-info-container text-on-info-container'
                    : 'bg-light-primary text-light-on-primary'
                }`}
              >
                <span className="material-symbols-outlined text-[30px]" aria-hidden="true">
                  person
                </span>
              </span>
              <div className="flex flex-col gap-0.5 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="font-title text-title-md text-light-secondary font-bold truncate">
                    {authStatus === 'authenticated'
                      ? meProfile?.customer?.name || authUser?.email || database.profile.name
                      : database.profile.name}
                  </h2>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-label text-[11px] shrink-0 ${
                      authStatus === 'authenticated'
                        ? isOnlineTheme
                          ? 'bg-info-container text-on-info-container'
                          : 'bg-light-primary text-light-on-primary'
                        : 'bg-light-surface-container text-light-on-surface-variant'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[12px]" aria-hidden="true">
                      {authStatus === 'authenticated' ? 'verified' : 'person_outline'}
                    </span>
                    {roleLabel}
                  </span>
                </div>
                <p className="font-body text-body-sm text-light-on-surface-variant truncate">
                  {authStatus === 'authenticated' && authUser?.email
                    ? authUser.email
                    : `${database.profile.phone} • ${database.profile.email}`}
                </p>
                {meProfile?.business?.store ? (
                  <p className="font-body text-body-sm text-success font-medium truncate">
                    Store: {meProfile.business.store.name} ({meProfile.business.store.status})
                  </p>
                ) : (
                  <p className="font-body text-body-sm text-light-on-surface-variant">
                    {authStatus === 'authenticated'
                      ? 'Supabase session active'
                      : `Guest catalog mode • Member since ${database.profile.memberSince}`}
                  </p>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setNameInput(database.profile.name);
              setPhoneInput(database.profile.phone);
              setEmailInput(authUser?.email || database.profile.email);
              setShowEditProfile(true);
            }}
            className="pt-2.5 border-t border-light-surface-container flex items-center justify-center gap-1.5 font-label text-label-md text-light-on-surface-variant hover:text-light-secondary"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              edit
            </span>
            <span>Tap to view &amp; edit profile</span>
          </button>
        </section>

        {/* Admin Panel Entry Card (Owners & Staff only) */}
        {canAccessAdmin ? (
          <section className="rounded-xl bg-light-secondary text-light-on-secondary p-4 shadow-sm flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="w-11 h-11 rounded-lg bg-discount-gold text-on-discount-gold flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[24px]" aria-hidden="true">
                  admin_panel_settings
                </span>
              </span>
              <div>
                <h2 className="font-headline text-title-md text-light-on-secondary">
                  Store &amp; Catalog Admin Panel
                </h2>
                <p className="font-body text-body-sm text-light-on-secondary/80">
                  Add or edit products, marts, categories &amp; offers dynamically
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => navigate('admin')}
              className="shrink-0 rounded-full bg-light-primary text-light-on-primary px-4 py-2 font-label text-label-md font-bold"
            >
              Open Admin
            </button>
          </section>
        ) : null}

        {/* Offline Cache & Sync Controls + PWA Install */}
        <section className="rounded-lg bg-light-surface-container-lowest border border-light-outline-variant p-4 shadow-sm flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-headline text-title-lg text-light-secondary">
                Offline Cache &amp; Sync
              </h2>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                {database.products.length} products, {database.marts.length} marts &amp;{' '}
                {cachedImageCount} cached images stored locally
              </p>
            </div>
            <span
              className={`rounded-full px-2.5 py-1 font-label text-label-sm font-bold ${
                isOnline
                  ? 'bg-light-primary text-light-on-primary'
                  : 'bg-discount-gold text-on-discount-gold'
              }`}
            >
              {isOnline ? 'Online' : 'Offline'}
            </span>
          </div>

          <div className="rounded-md bg-light-surface-container-low p-3 flex items-center justify-between text-body-sm">
            <span>Pending Sync Queue</span>
            <span className="font-mono font-bold text-light-secondary tabular-nums">
              {syncQueue.length} {syncQueue.length === 1 ? 'change' : 'changes'} ({syncStatus})
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => void refreshImageCache()}
              className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant py-2.5 px-3 font-label text-label-md text-light-secondary flex items-center justify-center gap-1.5 hover:bg-light-surface-container-low"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                cloud_download
              </span>
              <span>Cache Images</span>
            </button>
            <button
              type="button"
              onClick={() => void syncNow()}
              disabled={!isOnline}
              className="rounded-md bg-light-primary text-light-on-primary py-2.5 px-3 font-label text-label-md font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                sync
              </span>
              <span>Sync Now</span>
            </button>
          </div>

          <label className="flex items-center justify-between pt-2 border-t border-light-surface-container cursor-pointer">
            <span className="font-body text-body-sm text-light-on-surface-variant">
              Simulate Offline Connection (test queue &amp; local cache)
            </span>
            <input
              type="checkbox"
              checked={simulatedOffline}
              onChange={(e) => setSimulatedOffline(e.target.checked)}
              className="h-4 w-4 rounded accent-success"
            />
          </label>

          <PWAInstallButton variant="card" />
        </section>

        {/* Payments & Billing */}
        <section className="flex flex-col gap-2.5">
          <h2 className="font-headline text-title-lg text-light-secondary">Payments &amp; Billing</h2>
          <div className="grid grid-cols-3 gap-2.5 items-stretch">
            <div
              style={{
                background: 'linear-gradient(135deg, #A7F3D0 0%, #5EEAD4 55%, #2DD4BF 100%)',
              }}
              className="rounded-lg p-3 flex flex-col justify-between gap-2 text-light-on-primary shadow-sm"
            >
              <span className="w-8 h-8 rounded-md bg-light-surface-container-lowest flex items-center justify-center text-success">
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  qr_code_2
                </span>
              </span>
              <div>
                <div className="font-title text-title-md font-bold">UPI</div>
                <div className="font-body text-[11px] text-light-on-primary">GPay • PhonePe</div>
              </div>
              <button
                type="button"
                onClick={() => showToast('UPI ID verified: rahul@okaxis')}
                className="mt-1 w-full rounded-full bg-light-surface-container-lowest text-light-secondary py-1 font-label text-label-sm shadow-sm"
              >
                Manage
              </button>
            </div>

            <div
              style={{
                background: 'linear-gradient(135deg, #2563EB 0%, #1D4ED8 55%, #1E40AF 100%)',
              }}
              className="rounded-lg p-3 flex flex-col justify-between gap-2 text-light-on-secondary shadow-sm"
            >
              <span className="w-8 h-8 rounded-md bg-light-surface-container-lowest/20 flex items-center justify-center text-light-on-secondary">
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  credit_card
                </span>
              </span>
              <div>
                <div className="font-title text-title-md font-bold">Cards</div>
                <div className="font-body text-[11px]">Visa • Mastercard</div>
                <span className="mt-1 inline-block rounded-full bg-light-surface-container-lowest text-light-secondary px-2 py-0.5 font-label text-[10px] font-bold">
                  {database.profile.savedCardsCount} Saved
                </span>
              </div>
              <button
                type="button"
                onClick={() => showToast(`${database.profile.savedCardsCount} cards active`)}
                className="mt-1 w-full rounded-full bg-light-surface-container-lowest text-light-secondary py-1 font-label text-label-sm shadow-sm"
              >
                Manage
              </button>
            </div>

            <div
              style={{
                background: 'linear-gradient(135deg, #8B5CF6 0%, #7C3AED 55%, #5B21B6 100%)',
              }}
              className="rounded-lg p-3 flex flex-col justify-between gap-2 text-light-on-secondary shadow-sm"
            >
              <span className="w-8 h-8 rounded-md bg-light-surface-container-lowest/20 flex items-center justify-center text-light-on-secondary">
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  account_balance_wallet
                </span>
              </span>
              <div>
                <div className="font-title text-title-md font-bold">Wallets</div>
                <div className="font-body text-[11px]">PayMall Balance</div>
                <span className="mt-1 inline-block rounded-full bg-light-surface-container-lowest text-light-secondary px-2 py-0.5 font-label text-[10px] font-bold tabular-nums">
                  ₹{database.profile.walletBalance}
                </span>
              </div>
              <button
                type="button"
                onClick={() => showToast(`Wallet balance: ₹${database.profile.walletBalance}`)}
                className="mt-1 w-full rounded-full bg-light-surface-container-lowest text-light-secondary py-1 font-label text-label-sm shadow-sm"
              >
                Manage
              </button>
            </div>
          </div>
        </section>

        {/* Saved Addresses */}
        <section className="flex flex-col gap-2.5">
          <h2 className="font-headline text-title-lg text-light-secondary">Saved Addresses</h2>
          <div className="rounded-lg bg-light-surface-container-lowest border border-light-outline-variant p-4 shadow-sm flex flex-col gap-3">
            {database.profile.addresses.map((addr) => (
              <div
                key={addr.id}
                className="flex items-start justify-between gap-2 pb-2 border-b border-light-surface-container last:border-b-0 last:pb-0"
              >
                <div className="flex items-start gap-2.5">
                  <span
                    className={`material-symbols-outlined text-[20px] mt-0.5 ${
                      isOnlineTheme ? 'text-on-info-container' : 'text-success'
                    }`}
                    aria-hidden="true"
                  >
                    home
                  </span>
                  <div>
                    <div className="flex items-center gap-2 mb-0.5">
                      <span className="font-title text-title-md text-light-secondary font-bold">
                        {addr.label}
                      </span>
                      {addr.isDefault ? (
                        <span className="rounded-full bg-light-primary text-light-on-primary px-2 py-0.5 font-label text-[11px]">
                          Default
                        </span>
                      ) : null}
                    </div>
                    <p className="font-body text-body-sm text-light-on-surface-variant text-pretty">
                      {addr.fullAddress}
                    </p>
                  </div>
                </div>
              </div>
            ))}

            <button
              type="button"
              onClick={() => setShowAddAddress(true)}
              className={`pt-2.5 border-t border-light-surface-container flex items-center gap-2 font-label text-label-md ${
                isOnlineTheme ? 'text-on-info-container' : 'text-success'
              }`}
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                add_circle
              </span>
              <span>Add New Address</span>
            </button>
          </div>
        </section>

        {/* Mart Offers & Rewards */}
        <section className="rounded-lg bg-light-tertiary text-light-on-tertiary p-4 shadow-sm flex items-center justify-between gap-3">
          <div className="flex flex-col gap-1.5">
            <h2 className="font-headline text-title-lg font-bold">Mart Offers &amp; Rewards</h2>
            <p className="font-body text-body-sm">
              Exciting deals, cashback &amp; in-store offers just for you!
            </p>
            <button
              type="button"
              onClick={() => navigate('offers')}
              className="mt-1 w-fit rounded-full bg-light-secondary text-light-on-secondary px-4 py-1.5 font-label text-label-sm"
            >
              View Latest Offers
            </button>
          </div>
          <CachedImage
            src={IMG.giftBox}
            alt="Mart offers gift box"
            className="w-20 h-20 rounded-md object-cover shrink-0"
          />
        </section>

        {/* Logout / Sign In */}
        {authStatus === 'authenticated' ? (
          <button
            type="button"
            onClick={() => void signOut()}
            className="w-full rounded-md bg-light-error-container text-light-on-error-container py-3.5 px-4 flex items-center justify-center gap-2 font-label text-label-lg"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              logout
            </span>
            <span>Sign Out</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => navigate('splash')}
            className="w-full rounded-md bg-light-secondary text-light-on-secondary py-3.5 px-4 flex items-center justify-center gap-2 font-label text-label-lg"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              login
            </span>
            <span>Sign In / Create Account</span>
          </button>
        )}
      </main>

      {/* Edit Profile Modal */}
      {showEditProfile ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-profile-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <form
            onSubmit={handleSaveProfile}
            className="w-full max-w-sm rounded-xl bg-light-surface-container-lowest p-5 shadow-xl border border-light-outline-variant flex flex-col gap-3"
          >
            <h3 id="edit-profile-title" className="font-headline text-title-lg text-light-secondary">
              Edit Profile
            </h3>
            <label className="flex flex-col gap-1 text-label-md">
              <span>Full Name</span>
              <input
                type="text"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                className="rounded-md border border-light-outline-variant px-3 py-2 text-body-md"
                required
              />
            </label>
            <label className="flex flex-col gap-1 text-label-md">
              <span>Phone</span>
              <input
                type="tel"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                className="rounded-md border border-light-outline-variant px-3 py-2 text-body-md"
                required
              />
            </label>
            <label className="flex flex-col gap-1 text-label-md">
              <span>Email</span>
              <input
                type="email"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                className="rounded-md border border-light-outline-variant px-3 py-2 text-body-md"
                required
              />
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowEditProfile(false)}
                className="rounded-full px-4 py-2 font-label text-label-md text-light-on-surface-variant"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-full bg-light-secondary text-light-on-secondary px-5 py-2 font-label text-label-md"
              >
                Save
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* Add Address Modal */}
      {showAddAddress ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-address-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <form
            onSubmit={handleAddAddress}
            className="w-full max-w-sm rounded-xl bg-light-surface-container-lowest p-5 shadow-xl border border-light-outline-variant flex flex-col gap-3"
          >
            <h3 id="add-address-title" className="font-headline text-title-lg text-light-secondary">
              Add Delivery Address
            </h3>
            <label className="flex flex-col gap-1 text-label-md">
              <span>Label (e.g. Home, Parents)</span>
              <input
                type="text"
                value={addrLabel}
                onChange={(e) => setAddrLabel(e.target.value)}
                className="rounded-md border border-light-outline-variant px-3 py-2 text-body-md"
                required
              />
            </label>
            <label className="flex flex-col gap-1 text-label-md">
              <span>Full Address</span>
              <textarea
                value={addrText}
                onChange={(e) => setAddrText(e.target.value)}
                rows={3}
                className="rounded-md border border-light-outline-variant px-3 py-2 text-body-md"
                required
              />
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowAddAddress(false)}
                className="rounded-full px-4 py-2 font-label text-label-md text-light-on-surface-variant"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-full bg-light-secondary text-light-on-secondary px-5 py-2 font-label text-label-md"
              >
                Save Address
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </MobileShell>
  );
};
