// Returning money through the payment gateway. Counter payments (cash, UPI QR, card machine) are returned by hand.
import { HttpError } from "./http.ts";

export type PaidTransaction = { transaction_id: string; gateway: string; amount: number; method: string | null };

/** Asks the gateway to return the money. Returns "manual" when the store has to hand the money back itself. */
export async function refundThroughGateway(t: PaidTransaction): Promise<"done" | "manual"> {
  if (t.gateway === "counter") return "manual";
  if (t.gateway === "mock") return "done";           // test mode: nothing to call
  throw new HttpError(`Refunds through ${t.gateway} are not set up yet. Refund it in the gateway's dashboard, then mark it refunded.`, 501);
}
