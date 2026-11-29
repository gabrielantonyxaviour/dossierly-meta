import { beforeEach, describe, expect, it, vi } from "vitest";
import { memorySql } from "@/lib/case/memory-sql";

// Run the real class fetch methods against a storage double, without opening a Worker or remote binding.
vi.mock("cloudflare:workers", () => ({
  DurableObject: class {
    constructor(public ctx: unknown, public env: unknown) {}
  },
}));
type WorkerConstructor = new (ctx: unknown, env: Record<string, unknown>) => {
  fetch(req: Request): Promise<Response>;
};
// Worker sources have their own tsconfig and Cloudflare globals; keep those out of Next's DOM typecheck.
const { CaseDO } = await vi.importActual<{ CaseDO: WorkerConstructor }>("../../worker/case-do");
const { UserDO } = await vi.importActual<{ UserDO: WorkerConstructor }>("../../worker/user-do");

let erased: number;
let alarm: number | null;
let data: Map<string, unknown>;
let sql: ReturnType<typeof memorySql>;
let context: unknown;

beforeEach(() => {
  erased = 0;
  alarm = null;
  data = new Map();
  sql = memorySql();
  context = {
    blockConcurrencyWhile: async (fn: () => Promise<unknown>) => fn(),
    storage: {
      get: async (key: string) => data.get(key),
      put: async (key: string, value: unknown) => { data.set(key, value); },
      setAlarm: async (at: number) => { alarm = at; },
      deleteAlarm: async () => { alarm = null; },
      deleteAll: async () => { erased++; data.clear(); sql = memorySql(); },
      sql: { exec: (query: string, ...args: unknown[]) => ({ toArray: () => sql.exec(query, ...args) }) },
    },
  };
});

const wipe = (host: string, token = "test-internal", method = "POST") =>
  new Request(`https://${host}.do/internal/delete-all`, { method, headers: { authorization: `Bearer ${token}` } });

describe("Durable Object account erasure", () => {
  it.each([CaseDO, UserDO])("requires internal bearer auth and POST before touching any storage", async DO => {
    const instance = new DO(context, { BRIDGE_SECRET: "test-internal" });
    expect((await instance.fetch(wipe("case", "wrong"))).status).toBe(401);
    expect((await instance.fetch(wipe("case", ""))).status).toBe(401);
    expect((await instance.fetch(wipe("case", "test-internal", "GET"))).status).toBe(405);
    expect(erased).toBe(0);
    const unconfigured = new DO(context, {});
    expect((await unconfigured.fetch(wipe("case"))).status).toBe(401);
  });

  it("clears all CaseDO SQL and alarms, recreates an empty schema and can run twice", async () => {
    const instance = new CaseDO(context, { BRIDGE_SECRET: "test-internal" });
    await instance.fetch(new Request("https://case.do/profile", {
      method: "PATCH", body: JSON.stringify({ fullName: "Marta Kowalska" }),
    }));
    data.set("other-key", "private"); alarm = Date.now() + 1000;
    expect((await instance.fetch(wipe("case"))).status).toBe(200);
    expect(alarm).toBeNull();
    expect(data.size).toBe(0);
    const snapshot = await (await instance.fetch(new Request("https://case.do/snapshot"))).json();
    expect(snapshot.profile.fullName).toBeNull();
    expect(snapshot.documents).toEqual([]);
    expect((await instance.fetch(wipe("case"))).status).toBe(200);
    expect(erased).toBe(2);
  });

  it("keeps an erased person's case closed to delayed writes after a cold start", async () => {
    const credentials = { BRIDGE_SECRET: "test-internal" };
    const instance = new CaseDO(context, credentials);
    const close = wipe("case");
    close.headers.set("x-retire-person-case", "1");
    expect((await instance.fetch(close)).status).toBe(200);
    const restarted = new CaseDO(context, credentials);
    const res = await restarted.fetch(new Request("https://case.do/profile", {
      method: "PATCH", body: JSON.stringify({ fullName: "Ada Nowak" }),
    }));
    expect(res.status).toBe(410);
    expect(await res.json()).toMatchObject({ code: "person_removed" });
    const snapshot = await (await restarted.fetch(new Request("https://case.do/snapshot"))).json();
    expect(snapshot.profile.fullName).toBeNull();
  });

  it("clears UserDO deadlines, entitlement, rate limits and alarm", async () => {
    const instance = new UserDO(context, { BRIDGE_SECRET: "test-internal" });
    for (const [path, body] of [
      ["deadlines", { date: "2099-01-01", label: "Residence renewal" }],
      ["entitlement", { value: { kind: "household_year" }, ttlSec: 3600 }],
      ["rate", { key: "delete", limit: 1, windowSec: 60 }],
    ] as const) {
      expect((await instance.fetch(new Request(`https://user.do/${path}`, {
        method: "POST", body: JSON.stringify(body),
      }))).status).toBe(200);
    }
    expect(alarm).not.toBeNull();
    expect((await instance.fetch(wipe("user"))).status).toBe(200);
    expect(alarm).toBeNull();
    expect(data.size).toBe(0);
    expect(await (await instance.fetch(new Request("https://user.do/deadlines"))).json())
      .toEqual({ deadlines: [], due: [] });
    expect((await (await instance.fetch(new Request("https://user.do/entitlement"))).json()).value).toBeNull();
    expect((await instance.fetch(wipe("user"))).status).toBe(200);
  });
});
