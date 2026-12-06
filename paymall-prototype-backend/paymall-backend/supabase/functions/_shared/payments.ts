// Payment events from a gateway (real webhook or the local mock) are handled in ONE place.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { HttpError, dbError } from "./http.ts";

export type PaymentEvent = {
  gateway: string;
  type: "payment.succeeded" | "payment.failed";
  transaction_id: string;      // our own transaction id, sent to the gateway when the payment started
  gateway_payment_id?: string; // the gateway's id for the payment
  amount?: number;             // rupees
  method?: string;
  reason?: string;
};

export const mockSecret = () => Deno.env.get("MOCK_WEBHOOK_SECRET") ?? "local-mock-secret";

export async function hmacHex(secret: string, body: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(body)));
  return [...sig].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export function parseEvent(raw: unknown): PaymentEvent {
  const e = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  if (e.type !== "payment.succeeded" && e.type !== "payment.failed") throw new HttpError("Unknown event type");
  if (typeof e.gateway !== "string" || typeof e.transaction_id !== "string") throw new HttpError("gateway and transaction_id are required");
  if (e.type === "payment.succeeded" && typeof e.amount !== "number") throw new HttpError("amount is required for a successful payment");
  return {
    gateway: e.gateway, type: e.type, transaction_id: e.transaction_id,
    gateway_payment_id: typeof e.gateway_payment_id === "string" ? e.gateway_payment_id : undefined,
    amount: typeof e.amount === "number" ? e.amount : undefined,
    method: typeof e.method === "string" ? e.method : undefined,
    reason: typeof e.reason === "string" ? e.reason : undefined,
  };
}

export async function processPaymentEvent(admin: SupabaseClient, evt: PaymentEvent) {
  if (evt.type === "payment.succeeded") {
    const { data, error } = await admin.rpc("mark_order_paid", {
      p_transaction_id: evt.transaction_id, p_gateway: evt.gateway, p_gateway_payment_id: evt.gateway_payment_id ?? null,
      p_method: evt.method ?? null, p_amount: evt.amount,
    });
    if (error) throw dbError(error);
    return data;
  }
  const { data, error } = await admin.rpc("mark_payment_failed", {
    p_transaction_id: evt.transaction_id, p_gateway: evt.gateway, p_reason: evt.reason ?? null,
  });
  if (error) throw dbError(error);
  return data;
}
