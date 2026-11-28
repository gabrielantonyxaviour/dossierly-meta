import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/account/delete/route";
import { processWebhook } from "@/lib/billing/webhook";
import * as environment from "@/lib/server/env";
import { freshLocalEnv } from "@/lib/server/local";
import { createAccountUser, requireUser, sessionCookie } from "@/lib/server/session";

const id = "u_payment_delete";
const now = 1_800_000_000_000;
let env: environment.Env;
let cookie: string;
const request = () => new Request("http://localhost:3000/api/account/delete", {
  method: "POST", headers: { cookie, origin: "http://localhost:3000", "content-type": "application/json" },
  body: JSON.stringify({ confirm: "DELETE" }),
});
const purchase = (status: string, age = 0, userId = id) => env.DB.prepare(`INSERT INTO purchases
  (id,user_id,plan,base_grosz,amount_grosz,status,reserved_until,dodo_session_id,created_at)
  VALUES ('pur_review',?,'one_case',9900,9900,?,?,'cks_review',?)`)
  .bind(userId, status, now + 60_000, now - age).run();

beforeEach(async () => {
  env = freshLocalEnv();
  vi.spyOn(environment, "getEnv").mockReturnValue(env);
  vi.spyOn(Date, "now").mockReturnValue(now);
  await createAccountUser(env, id, "device");
  cookie = (await sessionCookie(id, env)).split(";")[0];
});
afterEach(() => vi.restoreAllMocks());

describe("account deletion review: payment guard", () => {
  it.each([0, 29 * 60_000, 30 * 60_000])("blocks an unsettled checkout aged %s ms without erasing data", async age => {
    await purchase("pending", age);
    const response = await POST(request());
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: "A payment is still being processed. Try again in a few minutes.", code: "payment_pending",
    });
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(await requireUser(request())).toMatchObject({ accountId: id });
    expect(await env.DB.prepare("SELECT * FROM account_deletions").first()).toBeNull();
    expect(await env.DB.prepare("SELECT status FROM purchases").first()).toEqual({ status: "pending" });
  });

  it.each(["succeeded", "failed", "expired", "refunded"])("allows deletion after a %s checkout", async status => {
    await purchase(status);
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, hadPaidPlan: false });
  });

  it("allows old pending payments and another account's recent checkout", async () => {
    await purchase("pending", 30 * 60_000 + 1);
    await env.DB.prepare(`INSERT INTO purchases
      (id,user_id,plan,base_grosz,amount_grosz,status,reserved_until,created_at)
      VALUES ('other','u_other','one_case',9900,9900,'pending',?,?)`).bind(now + 60_000, now).run();
    expect((await POST(request())).status).toBe(200);
  });

  it.each(["one_case", "household_year"])("allows an active %s plan and reports it in the response", async plan => {
    await env.DB.prepare(`INSERT INTO entitlements
      (id,user_id,purchase_id,plan,people_limit,starts_at,expires_at) VALUES ('ent',?,'paid',?,4,?,?)`)
      .bind(id, plan, now - 1000, now + 60_000).run();
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, hadPaidPlan: true });
    expect(await env.DB.prepare("SELECT id FROM users WHERE id=?").bind(id).first()).toBeNull();
  });

  it("reports an active legacy paid pass", async () => {
    await env.DB.prepare("UPDATE users SET plan_kind='case_pass',plan_expires_at=? WHERE id=?")
      .bind(now + 60_000, id).run();
    expect(await (await POST(request())).json()).toEqual({ ok: true, hadPaidPlan: true });
  });
});

describe("account deletion review: late Dodo events", () => {
  it.each(["pending", "expired", "failed", "succeeded"])(
    "records a late %s purchase payment without restoring a user or granting access", async status => {
      await purchase(status, 31 * 60_000);
      expect((await POST(request())).status).toBe(200);
      const event = { type: "payment.succeeded", data: {
        payment_id: "pay_late", checkout_session_id: "cks_review", total_amount: 9900, currency: "PLN",
      } };
      expect(await processWebhook(env, "evt_late", event, now)).toEqual({ status: 200, outcome: "after_deletion" });
      expect(await processWebhook(env, "evt_late", event, now)).toEqual({ status: 200, outcome: "duplicate" });
      expect(await processWebhook(env, "evt_redelivery", event, now)).toEqual({
        status: 200, outcome: "after_deletion",
      });
      expect(await env.DB.prepare("SELECT status,dodo_payment_id,amount_grosz FROM purchases").first())
        .toEqual({ status: "succeeded", dodo_payment_id: "pay_late", amount_grosz: 9900 });
      expect(await env.DB.prepare("SELECT outcome FROM webhook_events WHERE id='evt_late'").first())
        .toEqual({ outcome: "after_deletion" });
      expect(await env.DB.prepare("SELECT payment_id,user_id,amount,currency,granted FROM payments").first())
        .toEqual({ payment_id: "pay_late", user_id: id, amount: 9900, currency: "PLN", granted: 0 });
      for (const table of ["users", "entitlements", "referral_codes"]) {
        expect((await env.DB.prepare(`SELECT * FROM ${table}`).all()).results, table).toEqual([]);
      }
      expect((await env.DB.prepare("SELECT action,subject,detail FROM audit_log WHERE action='payment.after_deletion'")
        .all()).results).toEqual([{ action: "payment.after_deletion", subject: id, detail: "pur_review" }]);
    },
  );
});
