export const DEFAULT_UPI_VPA = 'paymall@upi';
export const DEFAULT_UPI_PAYEE_NAME = 'PayMall';

export function formatUpiAmount(amount: number): string {
  const safe = Number.isFinite(amount) && amount > 0 ? amount : 0;
  return safe.toFixed(2);
}

export function buildUpiPaymentUri(
  amount: number,
  options: { pa?: string; pn?: string; cu?: string } = {}
): string {
  const pa = options.pa ?? DEFAULT_UPI_VPA;
  const pn = options.pn ?? DEFAULT_UPI_PAYEE_NAME;
  const cu = options.cu ?? 'INR';
  const am = formatUpiAmount(amount);
  return `upi://pay?pa=${pa}&pn=${encodeURIComponent(pn)}&am=${am}&cu=${cu}`;
}

export function buildQrServerUrl(upiUri: string, size = 220): string {
  const clampedSize = Math.max(120, Math.min(512, Math.round(size)));
  return `https://api.qrserver.com/v1/create-qr-code/?size=${clampedSize}x${clampedSize}&margin=8&data=${encodeURIComponent(upiUri)}`;
}

export function generateTransactionRefId(nowMs = Date.now(), randomSuffix?: string): string {
  const timePart = Math.max(0, Math.floor(nowMs)).toString(36).toUpperCase();
  const randPart =
    randomSuffix && randomSuffix.trim()
      ? randomSuffix.trim().toUpperCase()
      : Math.random().toString(36).slice(2, 8).toUpperCase().padEnd(6, '0');
  return `TXN_${timePart}_${randPart}`;
}
