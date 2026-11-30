import "./assistant-nolive";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as status } from "@/app/api/assistant/status/route";
import { GET as list, POST as create } from "@/app/api/assistant/threads/route";
import { GET as read, PATCH as patch, DELETE as remove } from "@/app/api/assistant/threads/[id]/route";
import { POST as turn } from "@/app/api/assistant/turn/route";
import { allowedBy, assistantEnabled, assistantMode } from "@/lib/assistant/flag";
import { resolveRole } from "@/lib/model/roles";
import { ModelError } from "@/lib/model/types";
import { say } from "./assistant-fixtures";
import { provide, req, sse, world } from "./assistant-routes";

afterEach(() => vi.restoreAllMocks());
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const body = { text: "hi", origin: "sheet", mode: "chat", locale: "en" };

async function everyRoute(cookie: string) {
  return Promise.all([
    status(req("/api/assistant/status", cookie)),
    list(req("/api/assistant/threads", cookie)),
    create(req("/api/assistant/threads", cookie, "POST", { origin: "sheet" })),
    read(req("/api/assistant/threads/th_x", cookie), ctx("th_x")),
    patch(req("/api/assistant/threads/th_x", cookie, "PATCH", { pinned: true }), ctx("th_x")),
    remove(req("/api/assistant/threads/th_x", cookie, "DELETE"), ctx("th_x")),
    turn(req("/api/assistant/turn", cookie, "POST", body)),
  ]);
}

describe("ASSISTANT_MODE", () => {
  it("off, unknown and missing modes return 404 on all routes without calling the model", async () => {
    for (const mode of ["off", "", "banana", undefined]) {
      const p = provide([() => say("hi")]);
      const w = await world({ ASSISTANT_MODE: mode });
      const results = await everyRoute(w.cookieA);
      expect(results.map((r) => r.status), String(mode)).toEqual([404, 404, 404, 404, 404, 404, 404]);
      expect(await results[0]!.json()).toEqual({ error: "Not found", code: "not_found" });
      expect(p.calls).toHaveLength(0);
      vi.restoreAllMocks();
    }
  });

  it("off hides the routes from signed-out visitors and cross-origin callers too", async () => {
    const w = await world({ ASSISTANT_MODE: "off" });
    expect((await status(new Request("http://localhost:3000/api/assistant/status"))).status).toBe(404);
    const cross = new Request("http://localhost:3000/api/assistant/threads", {
      method: "POST",
      headers: { origin: "https://evil.example", cookie: w.cookieA, "content-type": "application/json" },
      body: "{}",
    });
    expect((await create(cross)).status).toBe(404);
  });

  it("on lets every signed-in account in, and reports questions left and the sample flag", async () => {
    const w = await world({ ASSISTANT_MODE: "on" });
    const res = await status(req("/api/assistant/status", w.cookieA));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ enabled: true, guide: false, leftToday: 120, sample: false });
    expect((await status(new Request("http://localhost:3000/api/assistant/status"))).status).toBe(401);
  });

  it("allow lets in only the listed emails and +tag fragments", async () => {
    const w = await world({ ASSISTANT_MODE: "allow", ASSISTANT_ALLOW: "tester@example.com; +mila-qa " });
    const add = (email: string, id: string) =>
      w.env.DB.prepare("INSERT INTO email_identities (email, user_id, verified_at) VALUES (?, ?, 1)")
        .bind(email, id)
        .run();
    await add("someone.else@example.com", w.a);
    expect((await status(req("/api/assistant/status", w.cookieA))).status).toBe(404);
    await w.env.DB.prepare("DELETE FROM email_identities WHERE user_id = ?").bind(w.a).run();
    await add("founder+mila-qa-7@example.com", w.a);
    expect((await status(req("/api/assistant/status", w.cookieA))).status).toBe(200);
    expect((await status(req("/api/assistant/status", w.cookieB))).status).toBe(404);
    await w.env.DB.prepare("DELETE FROM email_identities WHERE user_id = ?").bind(w.a).run();
    await add("TESTER@example.com", w.a);
    expect((await status(req("/api/assistant/status", w.cookieA))).status).toBe(200);
  });

  it("matches full addresses and +tag fragments exactly, and rejects empty lists", () => {
    expect(assistantMode({ ASSISTANT_MODE: " ON " })).toBe("on");
    expect(allowedBy("a@x.com", "a@x.com")).toBe(true);
    expect(allowedBy("a@x.com", "xa@x.com")).toBe(false);
    expect(allowedBy("a@x.com", "a@x.com.au")).toBe(false);
    expect(allowedBy("+qa", "me+qa1@x.com")).toBe(true);
    expect(allowedBy("+qa", "qa@x.com")).toBe(false);
    expect(allowedBy("+qa", "me@x+qa.com")).toBe(false);
    expect(allowedBy("+", "me+qa@x.com")).toBe(false);
    expect(allowedBy("qa", "me+qa@x.com")).toBe(false);
    expect(allowedBy("", "me@x.com")).toBe(false);
    expect(allowedBy(undefined, "me@x.com")).toBe(false);
    expect(allowedBy("a@x.com", null)).toBe(false);
  });

  it("assistantEnabled looks the email up when it is not passed", async () => {
    const w = await world({ ASSISTANT_MODE: "allow", ASSISTANT_ALLOW: "+tag" });
    expect(await assistantEnabled(w.env, { accountId: w.a })).toBe(false);
    await w.env.DB.prepare(
      "INSERT INTO email_identities (email, user_id, verified_at) VALUES ('me+tag@x.com', ?, 1)",
    )
      .bind(w.a)
      .run();
    expect(await assistantEnabled(w.env, { accountId: w.a })).toBe(true);
    expect(
      await assistantEnabled({ ...w.env, ASSISTANT_MODE: "off" }, { accountId: w.a, email: "me+tag@x.com" }),
    ).toBe(false);
  });
});

describe("no turn reaches a Meta URL", () => {
  it("every turn goes to api.anthropic.com, and routing the role to Meta is refused before any request", async () => {
    const p = provide([() => say("The letter asks for a passport copy.")]);
    const w = await world({ ASSISTANT_MODE: "on" });
    const ok = await sse(await turn(req("/api/assistant/turn", w.cookieA, "POST", body)));
    expect(ok.at(-1)!.event).toBe("final");
    expect(p.urls.map((u) => new URL(u).host)).toEqual(["api.anthropic.com"]);

    const meta = await world({ ASSISTANT_MODE: "on", MODEL_AGENT_USER_PROVIDER: "meta", MODEL_API_KEY: "k" });
    const q = provide([() => say("hi")]);
    const blocked = await sse(await turn(req("/api/assistant/turn", meta.cookieA, "POST", body)));
    expect(blocked.at(-1)!.event).toBe("error");
    expect(q.urls).toEqual([]);
  });

  it("pins user turns to Anthropic Haiku 5.5 and rejects Meta", () => {
    const env = { ANTHROPIC_API_KEY: "k" };
    expect(resolveRole("agent", env, "user", "assistant_turn")).toMatchObject({
      provider: "anthropic",
      model: "claude-haiku-5-5",
    });
    expect(resolveRole("agent", env, "user", "intro")).toMatchObject({ model: "claude-sonnet-5-5" });
    expect(() =>
      resolveRole(
        "agent",
        { ...env, MODEL_AGENT_USER_PROVIDER: "meta", MODEL_API_KEY: "m" },
        "user",
        "assistant_turn",
      ),
    ).toThrowError(expect.objectContaining({ code: "provider_blocked" }));
    expect(() =>
      resolveRole("agent", { ...env, MODEL_AGENT_USER_PROVIDER: "meta" }, undefined, "assistant_turn"),
    ).toThrow(ModelError);
  });
});

describe("requests are checked in order", () => {
  it("rejects the wrong origin, missing session, invalid body and excessive burst", async () => {
    provide([() => say("hi")]);
    const w = await world();
    const cross = new Request("http://localhost:3000/api/assistant/turn", {
      method: "POST",
      headers: { origin: "https://evil.example", cookie: w.cookieA, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    expect((await turn(cross)).status).toBe(403);
    const signedOut = new Request("http://localhost:3000/api/assistant/turn", {
      method: "POST", headers: { origin: "http://localhost:3000", "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    expect((await turn(signedOut)).status).toBe(401);
    const bad = await sse(await turn(req("/api/assistant/turn", w.cookieA, "POST", { ...body, text: "" })));
    expect(bad).toEqual([{ event: "error", data: { error: "Invalid request", code: "invalid" } }]);
    const burst: Array<Record<string, unknown>> = [];
    for (let i = 0; i < 14; i++) {
      const input = req("/api/assistant/turn", w.cookieA, "POST", { ...body, text: `What is due ${i}?` });
      const events = await sse(await turn(input));
      burst.push(events.at(-1)!.data);
    }
    expect(burst.filter((d) => d.code === "rate_limited").length).toBeGreaterThan(0);
    // the bad request above also counted, so 11 of the next turns fit in the 12 a minute
    expect(burst.slice(0, 11).every((d) => d.code === undefined)).toBe(true);
  });

  it("streams stage lines first, then one final", async () => {
    provide([() => say("The letter asks for a passport copy.")]);
    const w = await world();
    const res = await turn(req("/api/assistant/turn", w.cookieA, "POST", body));
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const events = await sse(res);
    expect(events.map((e) => e.event)).toEqual(["stage", "stage", "final"]);
    expect(events[0]!.data).toEqual({ key: "stage.reading_case" });
    expect(events.at(-1)!.data).toMatchObject({
      text: "The letter asks for a passport copy.",
      left_today: 119,
      message_ids: [expect.any(String), expect.any(String)],
    });
  });
});
