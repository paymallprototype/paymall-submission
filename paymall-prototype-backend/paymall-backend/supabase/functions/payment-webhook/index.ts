// Gateways call this by themselves, so it has no login. It trusts a message only if its signature is right.
//   POST /payment-webhook/mock    header x-mock-signature = HMAC-SHA256 (hex) of the raw body with MOCK_WEBHOOK_SECRET
// In production this function must be deployed with JWT checking turned OFF (gateways cannot send a Supabase login).
import { serveFunction, HttpError, json } from "../_shared/http.ts";
import { adminClient } from "../_shared/auth.ts";
import { parseEvent, processPaymentEvent, hmacHex, mockSecret, sameText } from "../_shared/payments.ts";

serveFunction("payment-webhook", async (req, route) => {
  const [gateway] = route.segs;
  if (req.method !== "POST" || gateway !== "mock") throw new HttpError("Not found", 404);

  const raw = await req.text();
  const given = (req.headers.get("x-mock-signature") ?? "").toLowerCase();
  const expected = await hmacHex(mockSecret(), raw);
  if (!given || !sameText(given, expected)) throw new HttpError("Invalid signature", 401);

  let body: unknown;
  try { body = JSON.parse(raw); } catch { throw new HttpError("Body must be JSON"); }
  const evt = parseEvent(body);
  if (evt.gateway !== "mock") throw new HttpError("Wrong gateway for this address");
  const result = await processPaymentEvent(adminClient(), evt);
  return json({ received: true, result });
});
