import React, { useEffect, useRef, useState } from 'react';
import { usePayMall } from '../../context/PayMallContext';
import { PaymentStartResponse } from '../../lib/checkoutApi';
import { Order } from '../../types/grocery';
import {
  buildQrServerUrl,
  buildUpiPaymentUri,
  DEFAULT_UPI_VPA,
  formatUpiAmount,
  generateTransactionRefId,
} from '../../utils/upiPayment';

export interface SandboxPaymentSession {
  kind: 'sandbox';
  amount: number;
  martName: string;
  paymentMethod: string;
  itemCount: number;
  unitCount: number;
}

export interface LivePaymentSession {
  kind: 'live';
  order: Order;
  payment: PaymentStartResponse;
}

export type PaymentModalSession = SandboxPaymentSession | LivePaymentSession;

interface PaymentModalProps {
  session: PaymentModalSession | null;
  onUpdateSession: (next: PaymentModalSession | null) => void;
  onConfirmSandbox?: (transactionId: string) => Promise<void> | void;
  onCancelSandbox?: () => void;
  onPaidSuccess: (orderId: string) => void;
  onPayLater: (orderId: string) => void;
}

export const PaymentModal: React.FC<PaymentModalProps> = ({
  session,
  onUpdateSession,
  onConfirmSandbox,
  onCancelSandbox,
  onPaidSuccess,
  onPayLater,
}) => {
  const {
    completeLiveMockPayment,
    checkLivePaymentStatus,
    startLiveOrderPayment,
    cancelLiveOrder,
    showToast,
  } = usePayMall();

  const [isVerifying, setIsVerifying] = useState(false);
  const [busyAction, setBusyAction] = useState<'failed' | 'status' | 'cancel' | 'retry' | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [qrLoaded, setQrLoaded] = useState(false);
  const [qrError, setQrError] = useState(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const amount = session
    ? session.kind === 'sandbox'
      ? session.amount
      : Number(session.payment.amount)
    : 0;
  const formattedAmount = formatUpiAmount(amount);
  const upiUri = buildUpiPaymentUri(amount);
  const qrImageUrl = buildQrServerUrl(upiUri, 220);

  useEffect(() => {
    setQrLoaded(false);
    setQrError(false);
    setModalError(null);
    setIsVerifying(false);
    setBusyAction(null);
  }, [qrImageUrl, session]);

  if (!session) return null;

  const isSandbox = session.kind === 'sandbox';
  const liveOrder = session.kind === 'live' ? session.order : null;
  const livePayment = session.kind === 'live' ? session.payment : null;
  const isLiveMock = livePayment?.gateway === 'mock';
  const expiresTime = livePayment?.expires_at
    ? new Date(livePayment.expires_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : null;

  const handleSimulateSuccess = async () => {
    if (isVerifying || busyAction !== null) return;
    setModalError(null);
    setIsVerifying(true);

    try {
      await new Promise((resolve) => window.setTimeout(resolve, 1000));
      if (!mountedRef.current) return;

      const txnRef = generateTransactionRefId();

      if (isSandbox) {
        await onConfirmSandbox?.(txnRef);
        return;
      }

      if (liveOrder && livePayment) {
        if (isLiveMock) {
          const res = await completeLiveMockPayment(
            livePayment.transaction_id,
            liveOrder.id,
            'success',
            livePayment.amount
          );
          if (!mountedRef.current) return;
          if (!res.ok) {
            setModalError(res.error || 'Could not process payment.');
            return;
          }
          onPaidSuccess(liveOrder.id);
        } else {
          const res = await checkLivePaymentStatus(liveOrder.id);
          if (!mountedRef.current) return;
          if (!res.ok || !res.data) {
            setModalError(res.error || 'Could not verify payment status.');
            return;
          }
          if (res.data.order.status === 'paid' || res.data.order.status === 'completed') {
            onPaidSuccess(liveOrder.id);
          } else {
            setModalError(`Order is currently ${res.data.order.status}.`);
          }
        }
      }
    } finally {
      if (mountedRef.current) {
        setIsVerifying(false);
      }
    }
  };

  const handleLiveMockDecline = async () => {
    if (!liveOrder || !livePayment || isVerifying || busyAction !== null) return;
    setBusyAction('failed');
    setModalError(null);
    try {
      const res = await completeLiveMockPayment(
        livePayment.transaction_id,
        liveOrder.id,
        'failed',
        livePayment.amount
      );
      if (!res.ok) {
        setModalError(res.error || 'Could not process payment.');
        return;
      }
      setModalError('Payment was declined in test mode. Retry or cancel order.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRetryStart = async () => {
    if (!liveOrder || isVerifying || busyAction !== null) return;
    setBusyAction('retry');
    setModalError(null);
    try {
      const res = await startLiveOrderPayment(liveOrder.id);
      if (!res.ok || !res.data) {
        setModalError(res.error || 'Could not start a new payment attempt.');
        return;
      }
      onUpdateSession({ kind: 'live', order: liveOrder, payment: res.data });
      showToast('New payment attempt initiated');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCheckStatus = async () => {
    if (!liveOrder || isVerifying || busyAction !== null) return;
    setBusyAction('status');
    setModalError(null);
    try {
      const res = await checkLivePaymentStatus(liveOrder.id);
      if (!res.ok || !res.data) {
        setModalError(res.error || 'Could not refresh status.');
        return;
      }
      const st = res.data.order.status;
      if (st === 'paid' || st === 'completed') {
        showToast('Payment confirmed!');
        onPaidSuccess(liveOrder.id);
      } else if (st === 'cancelled') {
        setModalError('Order was cancelled.');
      } else {
        showToast(`Order status: ${st}`);
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleCancel = async () => {
    if (isVerifying || busyAction !== null) return;
    if (isSandbox) {
      onCancelSandbox?.();
      return;
    }
    if (!liveOrder) return;
    setBusyAction('cancel');
    setModalError(null);
    try {
      const res = await cancelLiveOrder(liveOrder.id, 'Cancelled at payment screen');
      if (!res.ok) {
        setModalError(res.error || 'Could not cancel order.');
        return;
      }
      onPayLater(liveOrder.id);
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="payment-modal-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-4 backdrop-blur-[2px]"
    >
      <div className="w-full max-w-sm rounded-2xl bg-light-surface-container-lowest p-5 shadow-2xl border border-light-outline-variant flex flex-col gap-3.5 max-h-[92vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-start justify-between gap-2">
          <div>
            <span className="inline-flex items-center gap-1 rounded-full bg-light-primary text-light-on-primary px-2.5 py-0.5 font-label text-[11px] font-bold uppercase tracking-wide">
              <span className="material-symbols-outlined text-[13px]" aria-hidden="true">
                qr_code_2
              </span>
              {isSandbox ? 'Dynamic UPI Checkout' : 'Live UPI & Sandbox'}
            </span>
            <h2
              id="payment-modal-title"
              className="font-headline text-headline-md text-light-secondary mt-1.5 leading-tight"
            >
              Scan &amp; Pay via UPI
            </h2>
            <p className="font-body text-body-sm text-light-on-surface-variant">
              {isSandbox
                ? `${session.martName} • ${session.unitCount} ${session.unitCount === 1 ? 'item' : 'items'}`
                : `${liveOrder?.martName} • Order #${liveOrder?.orderCode}`}
            </p>
          </div>
          <button
            type="button"
            disabled={isVerifying || busyAction !== null}
            onClick={() => void handleCancel()}
            aria-label="Close payment modal"
            className="w-8 h-8 rounded-full bg-light-surface-container-low flex items-center justify-center text-light-secondary hover:bg-light-surface-container disabled:opacity-50 shrink-0"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              close
            </span>
          </button>
        </div>

        {/* Exact INR Cart Total */}
        <div className="rounded-xl bg-light-surface-container-low border border-light-outline-variant px-4 py-3 flex items-center justify-between tabular-nums">
          <div>
            <div className="font-label text-label-sm text-light-on-surface-variant">
              Exact Cart Total
            </div>
            <div className="font-display text-display-lg-mobile text-light-secondary font-bold leading-tight">
              ₹{formattedAmount}
            </div>
          </div>
          <div className="text-right">
            <span className="inline-flex items-center gap-1 rounded-full bg-light-surface-container-lowest border border-light-outline-variant px-2.5 py-1 font-mono text-[11px] font-semibold text-light-secondary">
              {DEFAULT_UPI_VPA}
            </span>
            {expiresTime ? (
              <div className="font-body text-[11px] text-light-on-surface-variant mt-1">
                Expires {expiresTime}
              </div>
            ) : (
              <div className="font-body text-[11px] text-success font-medium mt-1">
                INR • Zero-Signup
              </div>
            )}
          </div>
        </div>

        {/* Dynamic Scannable UPI QR Code */}
        <div className="rounded-xl bg-white border border-light-outline-variant p-4 flex flex-col items-center text-center gap-2.5 shadow-inner">
          <div className="relative w-[200px] h-[200px] rounded-lg border border-light-outline-variant/60 bg-white flex items-center justify-center overflow-hidden p-1.5">
            {!qrLoaded && !qrError ? (
              <div
                aria-hidden="true"
                className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-light-surface-container-low/70"
              >
                <span className="w-7 h-7 rounded-full border-2 border-success/30 border-t-success animate-spin" />
                <span className="font-label text-[11px] text-light-on-surface-variant">
                  Generating QR...
                </span>
              </div>
            ) : null}

            {qrError ? (
              <div className="flex flex-col items-center justify-center gap-1.5 p-3 text-center">
                <span
                  className="material-symbols-outlined text-[40px] text-light-on-surface-variant"
                  aria-hidden="true"
                >
                  qr_code_2
                </span>
                <p className="font-label text-label-sm text-light-secondary font-semibold">
                  QR preview unavailable offline
                </p>
                <p className="font-mono text-[10px] text-light-on-surface-variant break-all">
                  {upiUri}
                </p>
              </div>
            ) : (
              <img
                src={qrImageUrl}
                alt={`UPI QR code to pay ₹${formattedAmount} to PayMall`}
                width={200}
                height={200}
                onLoad={() => setQrLoaded(true)}
                onError={() => {
                  setQrLoaded(false);
                  setQrError(true);
                }}
                className="w-full h-full object-contain"
              />
            )}
          </div>

          <p className="font-body text-[12px] text-light-on-surface-variant">
            Scan with GPay, PhonePe, Paytm, or BHIM UPI
          </p>

          {/* Mobile-only Direct UPI Deep Link Button */}
          <a
            href={upiUri}
            className="md:hidden w-full rounded-full bg-light-secondary text-light-on-secondary py-2.5 px-4 font-label text-label-md font-bold flex items-center justify-center gap-2 shadow-sm hover:opacity-95 transition-opacity"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              open_in_new
            </span>
            <span>Pay via UPI App</span>
          </a>
        </div>

        {modalError ? (
          <div
            role="alert"
            className="rounded-lg bg-light-error-container text-light-on-error-container px-3 py-2 text-body-sm"
          >
            {modalError}
          </div>
        ) : null}

        {/* Primary Demo Action & Cancel */}
        <div className="flex flex-col gap-2">
          <button
            type="button"
            disabled={isVerifying || busyAction !== null}
            onClick={() => void handleSimulateSuccess()}
            className="w-full rounded-full bg-[#16A34A] hover:bg-[#15803D] text-white py-3.5 px-4 font-label text-label-lg font-bold shadow-md transition-colors disabled:opacity-80 flex items-center justify-center gap-2"
          >
            {isVerifying ? (
              <>
                <span
                  className="w-4 h-4 rounded-full border-2 border-white/35 border-t-white animate-spin"
                  aria-hidden="true"
                />
                <span>Verifying Payment...</span>
              </>
            ) : (
              <>
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  check_circle
                </span>
                <span>Simulate Payment Success (Hackathon Demo)</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={isVerifying || busyAction !== null}
            onClick={() => void handleCancel()}
            className="w-full rounded-full bg-light-surface-container-low hover:bg-light-surface-container border border-light-outline-variant text-light-secondary py-2.5 px-4 font-label text-label-md font-semibold transition-colors disabled:opacity-50"
          >
            {busyAction === 'cancel' ? 'Cancelling...' : 'Cancel'}
          </button>

          {!isSandbox ? (
            <div className="grid grid-cols-3 gap-1.5 pt-1">
              <button
                type="button"
                disabled={isVerifying || busyAction !== null}
                onClick={() => void handleCheckStatus()}
                className="rounded-full bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface-variant py-1.5 px-2 font-label text-[11px] font-medium disabled:opacity-50"
              >
                {busyAction === 'status' ? 'Checking...' : 'Check Status'}
              </button>
              {isLiveMock ? (
                <>
                  <button
                    type="button"
                    disabled={isVerifying || busyAction !== null}
                    onClick={() => void handleLiveMockDecline()}
                    className="rounded-full bg-light-error-container text-light-on-error-container py-1.5 px-2 font-label text-[11px] font-medium disabled:opacity-50"
                  >
                    {busyAction === 'failed' ? 'Declining...' : 'Decline'}
                  </button>
                  <button
                    type="button"
                    disabled={isVerifying || busyAction !== null}
                    onClick={() => void handleRetryStart()}
                    className="rounded-full bg-light-surface-container-lowest border border-light-outline-variant text-light-secondary py-1.5 px-2 font-label text-[11px] font-medium disabled:opacity-50"
                  >
                    {busyAction === 'retry' ? 'Starting...' : 'Retry'}
                  </button>
                </>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
};
