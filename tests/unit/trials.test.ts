import { beforeAll, describe, expect, it } from "vitest";
import { DELETE as trialDelete, POST as trialPost } from "@/app/api/admin/trials/route";
import { GET as summaryRoute } from "@/app/api/admin/summary/route";
import { POST as claimRoute } from "@/app/api/trial/claim/route";
import { applyEmailTrial, checkTrialLink, TRIAL_LETTERS } from "@/lib/billing/trials";
import { billingStatus } from "@/lib/billing/status";
import { letterAllowed, resolvePlan } from "@/lib/server/entitlements";
import { emailAccount } from "@/lib/server/email-accounts";
import { getEnv, type Env } from "@/lib/server/env";
import { loadUserState, sessionCookie } from "@/lib/server/session";
import { planOf } from "@/lib/assistant/limits";

const ORIGIN = "http://localhost:3000";
let env: Env;
let seq = 0;
beforeAll(() => {
  env = getEnv();
  Object.assign(env, { APP_URL: ORIGIN, ADMIN_EMAILS: "" });
});

async function signIn(email: string) {
  const id = await emailAccount(env, email, null, Date.now());
  return { id, cookie: (await sessionCookie(id, env)).split(";")[0] };
}
const send = (h: (r: Request) => Promise<Response>, method: string, cookie: string, body?: unknown, path = "/api/admin/trials") =>
  h(new Request(`${ORIGIN}${path}`, {
    method, headers: { origin: ORIGIN, "content-type": "application/json", cookie },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }));
const uniq = (p: string) => `${p}${++seq}-trial@example.org`;
const admin = () => signIn("gabriel@larinova.com");

describe("3-day trials", () => {
  it("only an admin can create trials", async () => {
    const u = await signIn(uniq("plain"));
    expect((await send(trialPost, "POST", u.cookie, { kind: "link" })).status).toBe(403);
  });

  it("an email trial starts at once for an existing account: Household features, trial flag, ends in 72h, no renew prompt", async () => {
    const email = uniq("existing");
    const u = await signIn(email);
    const a = await admin();
    const before = Date.now();
    const res = await send(trialPost, "POST", a.cookie, { kind: "email", email, note: "tester" });
    expect(res.status).toBe(200);
    const offer = await res.json();
    expect(offer).toMatchObject({ kind: "email", email, uses: 1, active: true });
    const plan = await resolvePlan(env, u.id);
    expect(plan).toMatchObject({ kind: "household_year", trial: true });
    expect(plan.expiresAt! - before).toBeGreaterThanOrEqual(72 * 3_600_000 - 5_000);
    expect(plan.expiresAt! - before).toBeLessThanOrEqual(72 * 3_600_000 + 5_000);
    const status = await billingStatus(env, u.id, 0);
    expect(status).toMatchObject({ trial: true, planName: "Free trial", renewalDue: false, lettersLeft: TRIAL_LETTERS });
    expect((await loadUserState(env, u.id))!.plan).toMatchObject({ kind: "household_year", trial: true, family: true });
    // A second add for the same email is refused until removed.
    expect((await send(trialPost, "POST", a.cookie, { kind: "email", email })).status).toBe(409);
  });

  it("an email trial for a new address starts at its first verified sign-in, once", async () => {
    const email = uniq("later");
    const a = await admin();
    const offer = await (await send(trialPost, "POST", a.cookie, { kind: "email", email })).json();
    expect(offer.uses).toBe(0);
    const u = await signIn(email);
    expect(await applyEmailTrial(env, u.id, email)).toBe(true);
    expect(await applyEmailTrial(env, u.id, email)).toBe(false);
    expect((await resolvePlan(env, u.id)).trial).toBe(true);
  });

  it("a share link starts one trial per account, honours max uses, and can be switched off", async () => {
    const a = await admin();
    const link = await (await send(trialPost, "POST", a.cookie, { kind: "link", maxUses: 2, note: "meetup" })).json();
    expect(link.path).toMatch(/^\/trial\/[A-Za-z0-9_-]{16}$/);
    const token = link.path.split("/").pop();
    expect(await checkTrialLink(env, token)).toEqual({ ok: true, hours: 72 });

    const u1 = await signIn(uniq("l1"));
    const r1 = await send(claimRoute, "POST", u1.cookie, { token }, "/api/trial/claim");
    expect(r1.status).toBe(200);
    expect((await r1.json()).endsAt).toMatch(/Z$/);
    const again = await send(claimRoute, "POST", u1.cookie, { token }, "/api/trial/claim");
    expect(again.status).toBe(409);
    expect((await again.json()).code).toBe("trial_already");

    const u2 = await signIn(uniq("l2"));
    expect((await send(claimRoute, "POST", u2.cookie, { token }, "/api/trial/claim")).status).toBe(200);
    const u3 = await signIn(uniq("l3"));
    const full = await send(claimRoute, "POST", u3.cookie, { token }, "/api/trial/claim");
    expect(full.status).toBe(410);
    expect((await full.json()).code).toBe("trial_used_up");

    const open = await (await send(trialPost, "POST", a.cookie, { kind: "link" })).json();
    const openToken = open.path.split("/").pop();
    expect((await send(trialDelete, "DELETE", a.cookie, { id: open.id })).status).toBe(200);
    expect(await checkTrialLink(env, openToken)).toEqual({ ok: false, code: "trial_invalid" });
    const summary = await (await send(summaryRoute, "GET", a.cookie, undefined, "/api/admin/summary")).json();
    expect(summary.trials.find((t: { id: string }) => t.id === open.id).active).toBe(false);
  });

  it("an unknown token is refused, and a paid plan cannot take a trial", async () => {
    const u = await signIn(uniq("bad"));
    const res = await send(claimRoute, "POST", u.cookie, { token: "nope-nope-nope" }, "/api/trial/claim");
    expect(res.status).toBe(404);
    expect((await res.json()).code).toBe("trial_invalid");

    const a = await admin();
    const link = await (await send(trialPost, "POST", a.cookie, { kind: "link" })).json();
    const paid = await signIn(uniq("paid"));
    await env.DB.prepare("INSERT INTO entitlements (id, user_id, purchase_id, plan, people_limit, starts_at, expires_at, source) VALUES (?, ?, ?, 'one_case', 1, ?, ?, 'purchase')")
      .bind(`ent_${paid.id}`, paid.id, `pur_${paid.id}`, Date.now() - 1000, Date.now() + 86_400_000).run();
    const r = await send(claimRoute, "POST", paid.cookie, { token: link.path.split("/").pop() }, "/api/trial/claim");
    expect(r.status).toBe(409);
    expect((await r.json()).code).toBe("trial_has_plan");
  });

  it("a trial caps letters and has its own Mila allowance; a paid grant on top lifts both", async () => {
    expect(letterAllowed({ kind: "household_year", trial: true }, TRIAL_LETTERS - 1)).toBe(true);
    expect(letterAllowed({ kind: "household_year", trial: true }, TRIAL_LETTERS)).toBe(false);
    expect(letterAllowed({ kind: "household_year" }, 999)).toBe(true);
    expect(planOf("household_year", true)).toBe("trial");
    expect(planOf("judge", true)).toBe("one_case");

    const email = uniq("upgrade");
    const u = await signIn(email);
    const a = await admin();
    await send(trialPost, "POST", a.cookie, { kind: "email", email });
    await env.DB.prepare("INSERT INTO entitlements (id, user_id, purchase_id, plan, people_limit, starts_at, expires_at, source) VALUES (?, ?, ?, 'household_year', 4, ?, ?, 'purchase')")
      .bind(`ent_up_${u.id}`, u.id, `pur_up_${u.id}`, Date.now() - 1000, Date.now() + 365 * 86_400_000).run();
    expect((await resolvePlan(env, u.id)).trial).toBe(false);
  });

  it("an ended trial falls back to free without a renew prompt", async () => {
    const email = uniq("ended");
    const u = await signIn(email);
    const a = await admin();
    await send(trialPost, "POST", a.cookie, { kind: "email", email });
    const later = Date.now() + 73 * 3_600_000;
    expect((await resolvePlan(env, u.id, later)).kind).toBe("free");
    expect((await billingStatus(env, u.id, 0, later)).renewalDue).toBe(false);
  });
});
