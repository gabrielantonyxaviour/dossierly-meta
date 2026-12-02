import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deleteAccount } from "@/lib/account/delete";
import { archiveCase } from "@/lib/case-archive/archive";
import { eraseArchive, listArchives, purgeArchives } from "@/lib/case-archive/purge";
import { restoreCase } from "@/lib/case-archive/restore";
import { KEEP_MS, archivePrefix, listKeys } from "@/lib/case-archive/storage";
import { chatClient } from "@/lib/assistant/chat-client";
import { caseClient } from "@/lib/case/client";
import { caseKey } from "@/lib/people/identity";
import * as environment from "@/lib/server/env";
import { freshLocalEnv } from "@/lib/server/local";
import { createAccountUser } from "@/lib/server/session";

let env: environment.Env;
let owner: string;
let other: string;
const ada = "p_ada";
const q = (sql: string, ...values: unknown[]) => env.DB.prepare(sql).bind(...values);

beforeEach(async () => {
  env = freshLocalEnv();
  vi.spyOn(environment, "getEnv").mockReturnValue(env);
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Network disabled"); }));
  owner = `u_${crypto.randomUUID()}`;
  other = `u_${crypto.randomUUID()}`;
  for (const id of [owner, other]) await createAccountUser(env, id, "device");
  const now = Date.now();
  await q(`INSERT INTO entitlements (id,user_id,purchase_id,plan,people_limit,starts_at,expires_at)
    VALUES ('ent',?,'pur','household_year',5,?,?)`, owner, now - 1000, now + 86_400_000 * 300).run();
  await q("INSERT INTO people (user_id,id,name,relation,created_at,seeded,imported) VALUES (?,?,'Ada Nowak','child',1,1,1)",
    owner, ada).run();
  await q("UPDATE people SET imported=1 WHERE id='me'").run();
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/** A case with every kind of content a deletion has to carry: rows, a chat, setup progress and a file. */
async function seed(accountId: string, personId: string, name: string) {
  const key = caseKey(accountId, personId);
  const c = caseClient(key, env);
  await c.patchProfile({ fullName: name, city: "Kraków" });
  await c.patchFacts({ caseNumber: { value: "WSO-II.6151.1234.2026", source: { type: "letter", ref: null }, confirmedByUser: true } });
  const doc = await c.create("documents", { kind: "passport", title: "Passport", fileKey: `case/${key}/documents/pass.pdf` });
  await c.create("deadlines", { title: "Reply to the voivode", dueDate: "2027-01-20" });
  await env.BLOBS.put(`case/${key}/documents/pass.pdf`, "%PDF passport scan");
  await env.BLOBS.put(`inbound/${key}/letter.json`, "{\"from\":\"urzad\"}");
  await env.CACHE.put(`obvoice:${key}:intake`, "speech");
  const thread = await chatClient(key, env).create({ origin: "page", originPage: null, title: "Karta pobytu" });
  await q(`INSERT INTO onboarding_progress (account_id,person_id,step,completed_at,updated_at) VALUES (?,?,6,5,5)`,
    accountId, personId).run();
  await q("INSERT INTO tasks (id,user_id,kind,created_at,updated_at) VALUES (?,?,'letter',1,1)", `t_${key}`, key).run();
  return { key, doc, thread };
}

async function expectSeeded(accountId: string, personId: string, name: string) {
  const key = caseKey(accountId, personId);
  const snap = await caseClient(key, env).snapshot();
  expect(snap.profile).toMatchObject({ fullName: name, city: "Kraków" });
  expect(snap.facts.caseNumber?.value).toBe("WSO-II.6151.1234.2026");
  expect(snap.documents.map((d) => d.fileKey)).toEqual([`case/${key}/documents/pass.pdf`]);
  expect(snap.deadlines.map((d) => d.title)).toEqual(["Reply to the voivode"]);
  expect(new TextDecoder().decode(await (await env.BLOBS.get(`case/${key}/documents/pass.pdf`))!.arrayBuffer()))
    .toBe("%PDF passport scan");
  expect(await env.BLOBS.get(`inbound/${key}/letter.json`)).not.toBeNull();
  expect((await chatClient(key, env).list()).map((t) => t.title)).toEqual(["Karta pobytu"]);
  expect(await q("SELECT step, completed_at FROM onboarding_progress WHERE account_id=? AND person_id=?",
    accountId, personId).first()).toEqual({ step: 6, completed_at: 5 });
}

async function expectEmpty(accountId: string, personId: string) {
  const key = caseKey(accountId, personId);
  expect(await env.BLOBS.get(`case/${key}/documents/pass.pdf`)).toBeNull();
  expect(await env.BLOBS.get(`inbound/${key}/letter.json`)).toBeNull();
  expect(await env.CACHE.get(`obvoice:${key}:intake`)).toBeNull();
  expect(await q("SELECT 1 FROM onboarding_progress WHERE account_id=? AND person_id=?", accountId, personId).first()).toBeNull();
  expect(await q("SELECT 1 FROM tasks WHERE user_id=?", key).first()).toBeNull();
}

describe("deleting the account holder's case", () => {
  it("empties the case and setup, keeps the account, and restores everything exactly", async () => {
    await seed(owner, "me", "Anna Nowak");
    await seed(other, "me", "Joanna Wiśniewska");
    const archive = await archiveCase(env, owner, "me");
    expect(archive).toMatchObject({ personId: "me", name: "Anna Nowak" });
    expect(archive.purgeAt - archive.archivedAt).toBe(KEEP_MS);
    await expectEmpty(owner, "me");
    const fresh = await caseClient(owner, env).snapshot();
    expect(fresh.documents).toEqual([]);
    expect(fresh.profile.fullName).toBeNull();
    expect(await chatClient(owner, env).list()).toEqual([]);
    expect(await q("SELECT 1 FROM users WHERE id=?", owner).first()).not.toBeNull();
    expect(await q("SELECT 1 FROM entitlements WHERE user_id=?", owner).first()).not.toBeNull();
    await expectSeeded(other, "me", "Joanna Wiśniewska");
    expect((await listArchives(env, owner)).map((a) => a.id)).toEqual([archive.id]);
    expect(await listArchives(env, other)).toEqual([]);

    await expect(restoreCase(env, other, archive.id)).rejects.toMatchObject({ status: 404 });
    expect(await restoreCase(env, owner, archive.id)).toEqual({ personId: "me" });
    await expectSeeded(owner, "me", "Anna Nowak");
    expect(await listArchives(env, owner)).toEqual([]);
    expect(await listKeys(env, archivePrefix(owner))).toEqual([]);
  });

  it("restoring over a newly started case keeps that new case as a deleted case", async () => {
    await seed(owner, "me", "Anna Nowak");
    const first = await archiveCase(env, owner, "me");
    await caseClient(owner, env).patchProfile({ fullName: "Anna Nowak-Lis" });
    await caseClient(owner, env).create("tasks", { title: "Book the fingerprint visit" });
    await restoreCase(env, owner, first.id);
    await expectSeeded(owner, "me", "Anna Nowak");
    const left = await listArchives(env, owner);
    expect(left.map((a) => a.name)).toEqual(["Anna Nowak-Lis"]);
    await restoreCase(env, owner, left[0].id);
    const snap = await caseClient(owner, env).snapshot();
    expect(snap.tasks.map((t) => t.title)).toEqual(["Book the fingerprint visit"]);
    expect((await listArchives(env, owner)).map((a) => a.name)).toEqual(["Anna Nowak"]);
  });

  it("leaves the case untouched when it changes during the copy", async () => {
    await seed(owner, "me", "Anna Nowak");
    const put = env.BLOBS.put.bind(env.BLOBS);
    vi.spyOn(env.BLOBS, "put").mockImplementation(async (key, value) => {
      if (String(key).endsWith("case.json")) await caseClient(owner, env).create("tasks", { title: "Late write" });
      return put(key, value);
    });
    await expect(archiveCase(env, owner, "me")).rejects.toMatchObject({ status: 409, code: "case_changed" });
    await expectSeeded(owner, "me", "Anna Nowak");
    expect((await caseClient(owner, env).snapshot()).tasks.map((t) => t.title)).toEqual(["Late write"]);
    expect(await listArchives(env, owner)).toEqual([]);
    expect(await q("SELECT COUNT(*) AS n FROM case_archives").first()).toEqual({ n: 0 });
    expect(await listKeys(env, archivePrefix(owner))).toEqual([]);
  });

  it("refuses the sample case, a stranger's person and a second deletion at the same time", async () => {
    await expect(archiveCase(env, "sample-arjun", "me")).rejects.toMatchObject({ status: 403 });
    await expect(archiveCase(env, other, ada)).rejects.toMatchObject({ status: 403, code: "not_your_person" });
    await q(`INSERT INTO case_archives (id,account_id,person_id,relation,state,archived_at,purge_at,updated_at)
      VALUES ('arc_busybusy',?,'me','self','archiving',1,2,?)`, owner, Date.now()).run();
    await expect(archiveCase(env, owner, "me")).rejects.toMatchObject({ status: 409, code: "case_busy" });
  });
});

describe("deleting someone else's case", () => {
  it("removes them from the household, frees the place, and brings them back under the same id", async () => {
    await seed(owner, "me", "Anna Nowak");
    await seed(owner, ada, "Ada Nowak");
    const archive = await archiveCase(env, owner, ada);
    expect(await q("SELECT 1 FROM people WHERE user_id=? AND id=?", owner, ada).first()).toBeNull();
    await expectEmpty(owner, ada);
    await expectSeeded(owner, "me", "Anna Nowak");
    await restoreCase(env, owner, archive.id);
    expect(await q("SELECT state, seeded FROM people WHERE user_id=? AND id=?", owner, ada).first())
      .toEqual({ state: "active", seeded: 1 });
    await expectSeeded(owner, ada, "Ada Nowak");
    await caseClient(caseKey(owner, ada), env).patchProfile({ city: "Gdańsk" });
  });

  it("needs a live Household year to bring someone back, and keeps the deleted case when refused", async () => {
    await seed(owner, ada, "Ada Nowak");
    const archive = await archiveCase(env, owner, ada);
    await q("UPDATE entitlements SET expires_at = 1 WHERE user_id = ?", owner).run();
    await expect(restoreCase(env, owner, archive.id)).rejects.toMatchObject({ status: 402 });
    expect((await listArchives(env, owner)).map((a) => a.id)).toEqual([archive.id]);
    expect(await q("SELECT 1 FROM people WHERE user_id=? AND id=?", owner, ada).first()).toBeNull();
  });
});

describe("erasing deleted cases", () => {
  it("erases on request, after 30 days, and with the account", async () => {
    await seed(owner, "me", "Anna Nowak");
    const a = await archiveCase(env, owner, "me");
    await seed(owner, "me", "Anna Nowak");
    const b = await archiveCase(env, owner, "me");
    await eraseArchive(env, owner, a.id);
    await expect(restoreCase(env, owner, a.id)).rejects.toMatchObject({ status: 404 });
    expect((await listArchives(env, owner)).map((x) => x.id)).toEqual([b.id]);

    expect(await purgeArchives(env, b.purgeAt - 1)).toEqual({ erased: 0, settled: 0 });
    expect(await purgeArchives(env, b.purgeAt)).toEqual({ erased: 1, settled: 0 });
    expect(await listKeys(env, archivePrefix(owner))).toEqual([]);
    expect(await q("SELECT COUNT(*) AS n FROM case_archives").first()).toEqual({ n: 0 });

    await seed(owner, "me", "Anna Nowak");
    await archiveCase(env, owner, "me");
    await deleteAccount(env, owner);
    expect(await listKeys(env, archivePrefix(owner))).toEqual([]);
    expect(await q("SELECT COUNT(*) AS n FROM case_archives").first()).toEqual({ n: 0 });
  });

  it("settles a deletion interrupted after the copy and drops one interrupted before it", async () => {
    await seed(owner, "me", "Anna Nowak");
    const done = await archiveCase(env, owner, "me");
    const later = Date.now() + 2 * 3_600_000;
    await q("UPDATE case_archives SET state='archiving', updated_at=1 WHERE id=?", done.id).run();
    await q(`INSERT INTO case_archives (id,account_id,person_id,relation,state,archived_at,purge_at,updated_at)
      VALUES ('arc_halfhalf',?,?,'child','archiving',1,?,1)`, owner, ada, later + KEEP_MS).run();
    expect(await purgeArchives(env, later)).toEqual({ erased: 0, settled: 2 });
    expect((await listArchives(env, owner, later)).map((a) => a.id)).toEqual([done.id]);
  });
});
