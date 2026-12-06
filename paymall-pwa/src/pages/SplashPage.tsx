import React, { useState } from 'react';
import { CachedImage } from '../components/templates/CachedImage';
import { usePayMall } from '../context/PayMallContext';
import { IMG } from '../data/seedData';

type AuthMode = 'signin' | 'signup';

export const SplashPage: React.FC = () => {
  const {
    navigate,
    isSupabaseReady,
    authLoading,
    authError,
    clearAuthError,
    signInWithEmail,
    signUpWithEmail,
  } = usePayMall();

  const [authMode, setAuthMode] = useState<AuthMode>('signin');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [localMessage, setLocalMessage] = useState<string | null>(null);
  const [confirmationSent, setConfirmationSent] = useState(false);

  const switchMode = (nextMode: AuthMode) => {
    setAuthMode(nextMode);
    setLocalMessage(null);
    setConfirmationSent(false);
    clearAuthError();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalMessage(null);
    setConfirmationSent(false);
    clearAuthError();

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setLocalMessage('Enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setLocalMessage('Password must be at least 6 characters.');
      return;
    }

    if (authMode === 'signin') {
      await signInWithEmail(trimmedEmail, password);
    } else {
      const res = await signUpWithEmail(trimmedEmail, password, fullName);
      if (res.ok && res.needsEmailConfirmation) {
        setConfirmationSent(true);
        setAuthMode('signin');
        setPassword('');
      }
    }
  };

  const activeError = localMessage || authError;

  return (
    <div className="min-h-screen w-full bg-light-secondary">
      <div className="relative min-h-screen max-w-[430px] mx-auto bg-gradient-to-b from-[#EFFCF8] via-[#E2F6EC] to-[#065F46] flex flex-col justify-between overflow-hidden">
        {/* Top Brand Header */}
        <header className="relative z-10 px-5 pt-5 pb-2 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-success text-on-success flex items-center justify-center shadow-sm">
              <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                eco
              </span>
            </div>
            <div>
              <h1 className="font-display text-headline-md text-light-secondary tracking-tight leading-none">
                PayMall
              </h1>
              <p className="font-body text-[11px] text-success font-semibold mt-0.5">
                Fresh Grocery Market
              </p>
            </div>
          </div>
          <span className="discount-tag-clip inline-flex items-center bg-discount-gold text-on-discount-gold pl-3 pr-2.5 py-1 rounded-r-sm font-label text-label-sm font-bold uppercase shadow-sm">
            Q-LESS SHOPPING
          </span>
        </header>

        {/* Framed 4:3 Storefront Hero */}
        <div className="relative z-10 px-5 py-2 my-auto">
          <div className="aspect-[16/10] w-full rounded-2xl overflow-hidden border border-white/80 shadow-lg bg-light-surface-container-low">
            <CachedImage
              src={IMG.splashHero}
              alt="Fresh Harvest organic grocery storefront with fresh produce crates"
              className="w-full h-full object-cover object-center"
            />
          </div>
        </div>

        {/* Bottom Emerald Action Sheet */}
        <section
          style={{
            background: 'linear-gradient(180deg, #065F46 0%, #064E3B 100%)',
          }}
          className="relative z-10 rounded-t-3xl px-5 pt-5 pb-6 flex flex-col gap-3 text-light-on-secondary shadow-2xl"
        >
          <div className="flex flex-col gap-0.5">
            <h2 className="font-display text-[22px] leading-tight text-light-on-secondary tracking-tight">
              Freshness, Scanned &amp; Delivered.
            </h2>
            <p className="font-body text-body-sm text-light-on-secondary/90 text-pretty">
              Sign in with your PayMall email to sync stores, orders, or open your Admin dashboard.
            </p>
          </div>

          {/* Sign In / Create Account Mode Tabs */}
          <div
            role="tablist"
            aria-label="Authentication mode"
            className="grid grid-cols-2 p-1 rounded-full bg-black/20 border border-white/15"
          >
            <button
              type="button"
              role="tab"
              aria-selected={authMode === 'signin'}
              onClick={() => switchMode('signin')}
              className={`py-2 rounded-full font-label text-label-md font-semibold transition-colors ${
                authMode === 'signin'
                  ? 'bg-light-primary text-light-on-primary shadow-sm'
                  : 'text-light-on-secondary/85 hover:text-white'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={authMode === 'signup'}
              onClick={() => switchMode('signup')}
              className={`py-2 rounded-full font-label text-label-md font-semibold transition-colors ${
                authMode === 'signup'
                  ? 'bg-light-primary text-light-on-primary shadow-sm'
                  : 'text-light-on-secondary/85 hover:text-white'
              }`}
            >
              Create Account
            </button>
          </div>

          {!isSupabaseReady ? (
            <div
              role="status"
              className="rounded-xl bg-discount-gold/20 border border-discount-gold/45 px-3.5 py-2.5 text-[12px] leading-snug text-discount-gold flex items-start gap-2"
            >
              <span className="material-symbols-outlined text-[17px] shrink-0 mt-0.5" aria-hidden="true">
                info
              </span>
              <span>
                Add <code className="font-mono font-semibold">VITE_SUPABASE_URL</code> and{' '}
                <code className="font-mono font-semibold">VITE_SUPABASE_ANON_KEY</code> to connect
                live Auth, or browse the offline catalog as a guest below.
              </span>
            </div>
          ) : null}

          {confirmationSent ? (
            <div
              role="status"
              className="rounded-xl bg-light-primary text-light-on-primary px-3.5 py-2.5 text-[12px] font-medium flex items-start gap-2"
            >
              <span className="material-symbols-outlined text-[18px] shrink-0 mt-0.5" aria-hidden="true">
                mark_email_read
              </span>
              <span>
                Account created! Check your inbox to confirm your email, then sign in here.
              </span>
            </div>
          ) : null}

          {activeError ? (
            <div
              role="alert"
              className="rounded-xl bg-light-error-container text-light-on-error-container px-3.5 py-2.5 text-[12px] font-medium flex items-start gap-2"
            >
              <span className="material-symbols-outlined text-[18px] shrink-0 mt-0.5" aria-hidden="true">
                error
              </span>
              <span>{activeError}</span>
            </div>
          ) : null}

          <form onSubmit={handleSubmit} className="flex flex-col gap-2.5" noValidate>
            {authMode === 'signup' ? (
              <label className="flex flex-col gap-1">
                <span className="sr-only">Full Name</span>
                <input
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Full name (optional)"
                  autoComplete="name"
                  className="w-full rounded-xl bg-white text-light-secondary placeholder:text-light-on-surface-variant px-3.5 py-2.5 text-body-md border border-white/60 focus:outline-none focus:ring-2 focus:ring-discount-gold"
                />
              </label>
            ) : null}

            <label className="flex flex-col gap-1">
              <span className="sr-only">Email address</span>
              <input
                type="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (localMessage) setLocalMessage(null);
                  if (authError) clearAuthError();
                }}
                placeholder="Email address"
                autoComplete="email"
                required
                className="w-full rounded-xl bg-white text-light-secondary placeholder:text-light-on-surface-variant px-3.5 py-2.5 text-body-md border border-white/60 focus:outline-none focus:ring-2 focus:ring-discount-gold"
              />
            </label>

            <div className="relative">
              <label className="block">
                <span className="sr-only">Password</span>
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (localMessage) setLocalMessage(null);
                    if (authError) clearAuthError();
                  }}
                  placeholder={authMode === 'signup' ? 'Create password (min 6 chars)' : 'Password'}
                  autoComplete={authMode === 'signin' ? 'current-password' : 'new-password'}
                  minLength={6}
                  required
                  className="w-full rounded-xl bg-white text-light-secondary placeholder:text-light-on-surface-variant pl-3.5 pr-11 py-2.5 text-body-md border border-white/60 focus:outline-none focus:ring-2 focus:ring-discount-gold"
                />
              </label>
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container-low"
              >
                <span className="material-symbols-outlined text-[19px]" aria-hidden="true">
                  {showPassword ? 'visibility_off' : 'visibility'}
                </span>
              </button>
            </div>

            <button
              type="submit"
              disabled={authLoading}
              className="mt-0.5 w-full rounded-full bg-light-primary text-light-on-primary py-3 px-6 font-label text-label-lg font-bold flex items-center justify-center gap-2 shadow-md hover:opacity-95 transition-opacity disabled:opacity-60"
            >
              {authLoading ? (
                <>
                  <span
                    className="w-4 h-4 rounded-full border-2 border-light-on-primary/30 border-t-light-on-primary animate-spin"
                    aria-hidden="true"
                  />
                  <span>{authMode === 'signin' ? 'Signing in...' : 'Creating account...'}</span>
                </>
              ) : (
                <>
                  <span className="material-symbols-outlined text-[19px]" aria-hidden="true">
                    {authMode === 'signin' ? 'login' : 'person_add'}
                  </span>
                  <span>{authMode === 'signin' ? 'Sign In' : 'Create Account'}</span>
                </>
              )}
            </button>
          </form>

          <button
            type="button"
            onClick={() => navigate('home')}
            className="text-center font-label text-label-md text-light-on-secondary underline underline-offset-4 pt-0.5 hover:opacity-90"
          >
            Continue to PayMall Storefront
          </button>
        </section>
      </div>
    </div>
  );
};
