import "./assistant-nolive";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as overview } from "@/app/api/admin/overview/route";
import { GET as settings, POST as save } from "@/app/api/admin/settings/route";
import { GET as list } from "@/app/api/admin/support/route";
import { GET as detail, POST as change } from "@/app/api/admin/support/[id]/route";
import { GET as usage } from "@/app/api/admin/usage/route";
import { GET as view, POST as post } from "@/app/api/support/route";
import { getSettings, isWithinSupportHours } from "@/lib/admin/settings";
import * as delivery from "@/lib/server/email-delivery";
import { emailAccount } from "@/lib/server/email-accounts";
import * as runtime from "@/lib/server/env";
import { freshLocalEnv } from "@/lib/server/local";
import { sessionCookie } from "@/lib/server/session";
import { postUserMessage } from "@/lib/support-chat/user";

const admin = "support@example.org";
const sender = "nadia@example.org";
let env: runtime.Env;
let account: string, userCookie: string, adminCookie: string, otherCookie: string;
const request = (cookie: string, body?: unknown, query = "") => new Request("http://localhost:3000/api/support" + query, {
  method: body === undefined ? "GET" : "POST", headers: { cookie, "content-type": "application/json" },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const reply = (id: string, body: unknown) => change(request(adminCookie, body), ctx(id));
const notice = () => vi.spyOn(delivery, "sendAdminNotice").mockResolvedValue(undefined);

beforeEach(async () => {
  env = freshLocalEnv({ ADMIN_EMAILS: admin + ", duty@example.org" });
  vi.spyOn(runtime, "getEnv").mockReturnValue(env);
  account = await emailAccount(env, sender, null, Date.now());
  const cookie = async (email: string) => sessionCookie(await emailAccount(env, email, null, Date.now()), env);
  userCookie = await sessionCookie(account, env);
  adminCookie = await cookie(admin);
  otherCookie = await cookie("tomasz@example.org");
});
afterEach(() => vi.restoreAllMocks());

describe("admin routes", () => {
  it("requires an admin on every method, before validating the request", async () => {
    for (const cookie of ["", userCookie]) {
      for (const res of [
        await overview(request(cookie)), await settings(request(cookie)), await save(request(cookie, {})),
        await usage(request(cookie)), await list(request(cookie)), await detail(request(cookie), ctx("missing")),
        await change(request(cookie, {}), ctx("missing")),
      ]) {
        expect(res.status).toBe(cookie ? 403 : 401);
        expect(await res.json()).toHaveProperty("code", cookie ? "forbidden" : "no_session");
      }
    }
  });

  it("validates settings and atomically merges concurrent cap patches with the defaults", async () => {
    const original = await (await settings(request(adminCookie))).json();
    const hours = original.supportHours;
    for (const patch of [
      { aiCapsUsdPerMonth: { trial: 101 } }, { aiCapsUsdPerMonth: { free: -1 } },
      { supportHours: { ...hours, days: [8] } }, { supportHours: { ...hours, start: "24:00" } },
      { supportHours: { ...hours, end: "09:30" } }, { surprise: 2 },
    ]) expect((await save(request(adminCookie, patch))).status).toBe(400);
    await Promise.all([save(request(adminCookie, { aiCapsUsdPerMonth: { trial: 0 } })),
      save(request(adminCookie, { aiCapsUsdPerMonth: { free: 2 } }))]);
    expect(await getSettings(env)).toEqual({ ...original,
      aiCapsUsdPerMonth: { free: 2, trial: 0, one_case: 3, household_year: 5 } });
    const r = await save(request(adminCookie, { supportHours: { ...hours, days: [7] } }));
    expect(await r.json()).toMatchObject({ supportHours: { days: [7] } });
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'settings.update'").first())
      .toEqual({ n: 3 });
  });

  it("uses Warsaw weekdays and DST, including the opening minute and excluding the closing minute", async () => {
    const s = await getSettings(env);
    for (const utc of ["2026-07-06T08:00Z", "2026-12-07T09:00Z"])
      expect(isWithinSupportHours(s, new Date(utc))).toBe(true);
    for (const utc of ["2026-07-06T16:00Z", "2026-12-07T08:59Z", "2026-12-06T12:00Z"])
      expect(isWithinSupportHours(s, new Date(utc))).toBe(false);
  });
});

describe("support conversations", () => {
  it("keeps threads account-scoped, tracks read state and audits replies and status changes", async () => {
    const mail = notice().mockRejectedValue(new Error("delivery unavailable"));
    expect((await view(request(""))).status).toBe(401);
    expect((await post(request("", { body: "Hello" }))).status).toBe(401);
    const text = "Could you clarify the appointment date? ".repeat(10).trim();
    const sent = await (await post(request(userCookie, { body: " " + text + " " }))).json();
    const id = sent.thread.id;
    expect(sent.thread).toMatchObject({ status: "open", messages: [{ author: "user", body: text }] });
    expect(mail).toHaveBeenCalledWith(env, [admin, "duty@example.org"], "New Dossierly support message",
      [sender, text.slice(0, 300), "https://dossierly.larinova.com/admin#support"].join("\n\n"));
    expect(await (await view(request(otherCookie))).json()).toMatchObject({ thread: null });
    expect((await view(request(otherCookie, undefined, "?id=" + id))).status).toBe(404);
    expect(await (await list(request(adminCookie, undefined, "?status=open"))).json()).toMatchObject({
      threads: [{ id, email: sender, preview: text.slice(0, 120), adminUnread: 1, messageCount: 1, plan: "free" }],
    });
    expect(await (await detail(request(adminCookie), ctx(id))).json()).toMatchObject({ adminUnread: 0 });
    expect(await (await reply(id, { action: "reply", body: "Yes, we can help." })).json()).toMatchObject({
      status: "answered", userUnread: 1, messages: [{ author: "user" }, { author: "admin", adminEmail: admin }],
    });
    const seen = await (await view(request(userCookie))).json();
    expect(seen.thread.messages[1]).toEqual({ id: expect.any(String), author: "admin", body: "Yes, we can help.",
      createdAt: expect.any(Number) });
    expect(await env.DB.prepare("SELECT user_unread FROM support_threads WHERE id = ?").bind(id).first())
      .toEqual({ user_unread: 0 });
    expect(await (await reply(id, { action: "close" })).json()).toMatchObject({ status: "closed" });
    expect(await (await reply(id, { action: "reopen" })).json()).toMatchObject({ status: "open" });
    await reply(id, { action: "close" });
    const next = await (await post(request(userCookie, { body: "A new question" }))).json();
    expect(next.thread.id).not.toBe(id);
    expect((await reply(id, { action: "reopen" })).status).toBe(409);
    expect((await reply("missing", { action: "reply", body: "Hello" })).status).toBe(404);
    expect((await env.DB.prepare("SELECT action FROM audit_log ORDER BY rowid").all<{ action: string }>())
      .results.map(r => r.action)).toEqual(["support.read", "support.reply", "support.close", "support.reopen",
        "support.close"]);
  });

  it("enforces trimmed length and the UTC daily quota across concurrent sends and closed threads", async () => {
    notice();
    for (const body of [" ", "x".repeat(2001)]) expect((await post(request(userCookie, { body }))).status).toBe(400);
    const day = Date.UTC(2026, 9, 11);
    const send = (now: number) => postUserMessage(env, account, "Can we talk?", vi.fn(), now);
    await send(day - 1);
    const first = await send(day);
    await reply(first.thread!.id, { action: "close" });
    const results = await Promise.allSettled(Array.from({ length: 20 }, () => send(day + 1)));
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(19);
    expect(results.filter(r => r.status === "rejected")[0].reason).toMatchObject({ code: "rate_limited", status: 429 });
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM support_threads").first()).toEqual({ n: 2 });
    expect(await env.DB.prepare("SELECT SUM(admin_unread) AS n FROM support_threads").first()).toEqual({ n: 19 });
    vi.spyOn(Date, "now").mockReturnValue(day + 2);
    const denied = await post(request(userCookie, { body: "One more question" }));
    expect(denied.status).toBe(429);
    expect(await denied.json()).toHaveProperty("code", "rate_limited");
    await expect(send(day + 86_400_000)).resolves.toMatchObject({ thread: { status: "open" } });
  });

  it("attempts delivery to every admin when one binding send fails", async () => {
    const send = vi.fn().mockRejectedValueOnce(new Error("unavailable")).mockResolvedValue({ messageId: "delivered" });
    Object.assign(env, { EMAIL: { send } });
    expect((await post(request(userCookie, { body: "Please check my appointment." }))).status).toBe(200);
    expect(send.mock.calls.map(([m]) => m.to)).toEqual([admin, "duty@example.org"]);
  });
});
