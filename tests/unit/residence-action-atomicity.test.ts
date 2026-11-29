import { afterEach, expect, it, vi } from "vitest";
import { POST as residence } from "@/app/api/case/residence/route";
import { handleCaseRequest } from "@/lib/case/handler";
import { memorySql } from "@/lib/case/memory-sql";
import { CaseStore } from "@/lib/case/store";
import { journeyEnvironment } from "../journeys/session";

async function setup(store = new CaseStore(memorySql())) {
  const local = journeyEnvironment();
  const s = await local.signup("natalia.nowicka@example.test");
  // Hold the first read response until both requests have reached the DO, simulating in-flight RPCs.
  let reads = 0;
  let release!: () => void;
  const barrier = new Promise<void>((resolve) => { release = resolve; });
  const stub = { async fetch(input: string | Request, init?: RequestInit) {
    const req = new Request(input, init);
    const result = await handleCaseRequest(store, req);
    if (new URL(req.url).pathname === "/snapshot" && ++reads <= 2) {
      if (reads === 2) release();
      await barrier;
    }
    return result;
  } };
  s.env.CASE_DO = { idFromName: name => name, get: () => stub };
  const act = (body: unknown) => residence(s.req("/api/case/residence", "POST", body));
  return { act, store, local };
}

afterEach(() => {
  vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks();
});

it("keeps both independent checklist ticks when two tabs save together", async () => {
  const { act, store, local } = await setup();
  const responses = await Promise.all(["insurance", "passport"].map(item => act({ action: "tick", item, done: true })));
  expect(responses.map(r => r.status)).toEqual([200, 200]);
  expect(store.getProfile().checklistDone?.sort()).toEqual(["insurance", "passport"]);
  local.assertOffline();
});

it("returns the same saved refusal and one appeal for simultaneous submissions", async () => {
  const { act, store, local } = await setup();
  const decision = { action: "decision", outcome: "refused", deliveredOn: "2026-11-27", validUntil: null };
  const responses = await Promise.all([act(decision), act(decision)]);
  expect(responses.map(r => r.status)).toEqual([200, 200]);
  expect(await responses[0].json()).toEqual(await responses[1].json());
  expect(store.list("deadlines")).toMatchObject([{ id: "ddl_appeal", dueDate: "2026-12-11" }]);
  local.assertOffline();
});

it("rolls back a recorded refusal if the appeal write fails, then allows a clean retry", async () => {
  const sql = memorySql();
  const store = new CaseStore(sql);
  const { act, local } = await setup(store);
  const create = vi.spyOn(store, "create").mockImplementationOnce(() => { throw new Error("Simulated storage fault"); });
  const body = { action: "decision", outcome: "refused", deliveredOn: "2026-11-27", validUntil: null };
  const before = store.snapshot();
  const failed = await act(body);
  expect(failed.status).toBe(500);
  expect(await failed.json()).toEqual({ error: "Something went wrong on our side", code: "internal" });
  expect(store.snapshot()).toEqual(before);
  create.mockRestore();
  expect((await act(body)).status).toBe(200);
  expect(store.getProfile().decision?.outcome).toBe("refused");
  expect(store.list("deadlines")).toHaveLength(1);
  local.assertOffline();
});
