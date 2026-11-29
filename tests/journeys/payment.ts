import { expect, vi } from "vitest";
import { POST as checkout } from "@/app/api/billing/checkout/route";
import { GET as status } from "@/app/api/billing/status/route";
import { POST as webhook } from "@/app/api/billing/webhook/route";
import type { PaidPlan } from "@/lib/billing/plans";
import { json, type JourneySession } from "./session";

export async function buyPass(session: JourneySession, plan: PaidPlan) {
  const { req, env } = session;
  const expected = plan === "household_year" ? 39900 : 9900;
  const product = `fixture_${plan}`;
  const signingKey = crypto.getRandomValues(new Uint8Array(32));
  Object.assign(env, {
    DODO_ENV: "test_mode", DODO_PAYMENTS_API_KEY: "fixture", DODO_PRODUCT_HOUSEHOLD_YEAR: "fixture_household_year",
    DODO_PRODUCT_ONE_CASE: "fixture_one_case", DODO_FOUNDING_CODE: "FOUNDING100",
    DODO_WEBHOOK_KEY: btoa(String.fromCharCode(...signingKey)),
  });
  const previousFetch = globalThis.fetch;
  const dodo = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    expect(String(input)).toBe("https://test.dodopayments.com/checkouts");
    expect(JSON.parse(String(init?.body))).toMatchObject({
      billing_currency: "PLN", product_cart: [{ product_id: product, quantity: 1 }],
    });
    return Response.json({ session_id: `checkout_${plan}`, checkout_url: `https://checkout.example.test/${plan}` });
  });
  vi.stubGlobal("fetch", dodo);
  let purchase: { purchaseId: string; price: { amountGrosz: number; currency: string } };
  try {
    purchase = await json(await checkout(req("/api/billing/checkout", "POST", { plan })));
    expect(dodo).toHaveBeenCalledTimes(1);
  } finally {
    vi.stubGlobal("fetch", previousFetch);
  }
  expect(purchase.price).toMatchObject({ amountGrosz: expected, currency: "PLN" });
  const event = JSON.stringify({
    type: "payment.succeeded",
    data: { payment_id: `payment_${plan}`, total_amount: expected, currency: "PLN",
      metadata: { purchase_id: purchase.purchaseId } },
  });
  const id = `event_${plan}`;
  const timestamp = String(Math.floor(Date.now() / 1000));
  const key = await crypto.subtle.importKey("raw", signingKey, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${id}.${timestamp}.${event}`));
  const request = new Request(req("/api/billing/webhook", "POST"), {
    body: event, headers: {
      "webhook-id": id, "webhook-timestamp": timestamp,
      "webhook-signature": "v1," + btoa(String.fromCharCode(...new Uint8Array(sig))),
    },
  });
  expect(await json(await webhook(request))).toEqual({ received: true });
  expect(await json(await status(req("/api/billing/status")))).toMatchObject({ plan });
}
