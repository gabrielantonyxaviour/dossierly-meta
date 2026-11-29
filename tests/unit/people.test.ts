import "./tax-test-guard";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as list, POST as add } from "@/app/api/people/route";
import { PATCH as edit, DELETE as remove } from "@/app/api/people/[id]/route";
import { GET as combined } from "@/app/api/people/deadlines/route";
import { GET as snapshot } from "@/app/api/case/route";
import { GET as file } from "@/app/api/case/[kind]/[id]/file/route";
import { PATCH as profile } from "@/app/api/case/profile/route";
import { POST as residence } from "@/app/api/case/residence/route";
import { caseClient } from "@/lib/case/client";
import { caseKey } from "@/lib/people/identity";
import { HOUSEHOLD_PEOPLE } from "@/lib/billing/plans";
import { createAccountUser, sessionCookie } from "@/lib/server/session";
import * as environment from "@/lib/server/env";
import { freshLocalEnv } from "@/lib/server/local";

let env: environment.Env;
let holder: string;
let other: string;
let cookie: string;
let otherCookie: string;
const request = (path: string, method = "GET", body?: unknown, person?: string, session = cookie) =>
  new Request("http://localhost:3000" + path, {
    method, headers: {
      cookie: session, origin: "http://localhost:3000", "content-type": "application/json",
      ...(person === undefined ? {} : { "x-dossierly-person": person }),
    }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const addInput = { name: "Olena Marchuk", relation: "client", permitType: "temporary_residence_work" };
const post = () => add(request("/api/people", "POST", addInput));
async function grant() {
  await env.DB.prepare(`INSERT INTO entitlements
    (id,user_id,purchase_id,plan,people_limit,starts_at,expires_at) VALUES ('test',?,'test','household_year',?,0,?)`)
    .bind(holder, HOUSEHOLD_PEOPLE, Date.now() + 86400000).run();
}
const getPeople = async () => (await (await list(request("/api/people"))).json()).people;

beforeEach(async () => {
  env = freshLocalEnv();
  vi.spyOn(environment, "getEnv").mockReturnValue(env);
  holder = "u_" + crypto.randomUUID();
  other = "u_" + crypto.randomUUID();
  await Promise.all([createAccountUser(env, holder, "device"), createAccountUser(env, other, "device")]);
  cookie = (await sessionCookie(holder, env)).split(";")[0];
  otherCookie = (await sessionCookie(other, env)).split(";")[0];
});
afterEach(() => vi.restoreAllMocks());

describe("people directory and case routing", () => {
  it("keeps every legacy collection, imports both member stores once and never resurrects removed people", async () => {
    await grant();
    const c = caseClient(holder);
    const member = { id: "mfilip", name: "Filip Novak", relation: "child", birthYear: 2012,
      under16: true, permitType: "temporary_residence_family" };
    await c.patchProfile({ fullName: "Eva Novak", city: "Kraków", household: [member] });
    await c.patchFacts({ office: { value: "Warszawa", source: { type: "user", ref: null }, confirmedByUser: true } });
    await c.create("tasks", { title: "Confirm receipt" });
    await c.create("deadlines", { title: "Reply", dueDate: "2027-05-06" });
    await c.create("documents", { title: "Lease", kind: "rental_agreement" });
    await c.create("events", { type: "note", summary: "Filed at the office" });
    await c.create("appointments", { title: "Fingerprint visit", at: "2027-03-01T12:00:00Z" });
    const before = await c.snapshot();
    await env.DB.prepare("INSERT INTO household_members VALUES ('hm_filip',?,'Filip Novak',1),('hm_rada',?,'Rada',2)")
      .bind(holder, holder).run();
    const snapshots = await Promise.all(["", "?person=me"].map(path => snapshot(request("/api/case" + path))));
    for (const r of snapshots) expect(await r.json()).toEqual(before);
    const directory = await list(request("/api/people", "GET", undefined, "hm_filip"));
    expect((await directory.json()).people).toMatchObject([
      { id: "me", name: "Eva Novak", city: "Kraków" },
      { id: "hm_filip", name: "Filip Novak", relation: "child", city: null },
      { id: "hm_rada", relation: "friend" },
    ]);
    const own = await snapshot(request("/api/case", "GET", undefined, "hm_filip"));
    expect(await own.json()).toMatchObject({
      profile: { fullName: "Filip Novak", permitType: "temporary_residence_family" }, facts: {}, documents: [],
    });
    expect((await remove(request("/api/people/hm_filip", "DELETE"), ctx("hm_filip"))).status).toBe(200);
    expect(await getPeople()).toHaveLength(2);
    expect((await c.snapshot()).profile.household).toEqual([]);
  });

  it("gates adds on a live household entitlement and atomically enforces the last slot", async () => {
    expect(await post()).toMatchObject({ status: 402 });
    await grant();
    const results = await Promise.all(Array.from({ length: HOUSEHOLD_PEOPLE }, post));
    expect(results.map(r => r.status).sort()).toEqual([201, 201, 201, 409]);
    expect(await getPeople()).toHaveLength(HOUSEHOLD_PEOPLE);
    const id = (await results.find(r => r.status === 201)!.json()).person.id;
    await env.DB.prepare("UPDATE entitlements SET expires_at=?").bind(Date.now() - 1).run();
    expect((await snapshot(request("/api/case?person="+id))).status).toBe(200);
    expect((await edit(request("/api/people/"+id, "PATCH", { name: "Olena Novak" }), ctx(id))).status).toBe(200);
    expect(await post()).toMatchObject({ status: 402 });
    expect((await remove(request("/api/people/" + id, "DELETE"), ctx(id))).status).toBe(200);
    expect((await remove(request("/api/people/me", "DELETE"), ctx("me"))).status).toBe(409);
    expect(await (await post()).json()).toMatchObject({ code: "payment_required" });
  });

  it("validates selectors, rejects foreign ids and keeps account and sibling files apart", async () => {
    await grant();
    const { person: { id } } = await (await post()).json();
    const key = caseKey(holder, id);
    await caseClient(holder).create("documents", { id: "lease", kind: "other", title: "Eva", fileKey: "case/"+key+"/a" });
    await caseClient(key).create("documents", { id: "lease", kind: "other", title: "Olena", fileKey: "case/"+key+"/a" });
    await env.BLOBS.put("case/"+key+"/a", "Olena's lease");
    const params = { params: Promise.resolve({ kind: "documents", id: "lease" }) };
    expect((await file(request("/api/case/documents/lease/file"), params)).status).toBe(403);
    expect(await (await file(request("/api/case/documents/lease/file?person="+id), params)).text()).toBe("Olena's lease");
    const foreign = await snapshot(request("/api/case", "GET", undefined, id, otherCookie));
    expect(foreign.status).toBe(403);
    expect(await foreign.json()).toMatchObject({ code: "not_your_person" });
    const bad = ["?person=", "?person=a&person=b", "?person=me", "?person="+encodeURIComponent(key)];
    for (const query of bad) {
      expect((await snapshot(request("/api/case" + query, "GET", undefined, id))).status).toBe(400);
    }
    expect((await snapshot(request("/api/case", "GET", undefined, id, ""))).status).toBe(401);
    expect((await edit(request("/api/people/"+id, "PATCH", { name: "Marta" }, undefined, otherCookie), ctx(id))).status)
      .toBe(403);
    const result = await edit(request("/api/people/"+id, "PATCH", { name: "Olena Novak", relation: "friend" }), ctx(id));
    expect(await result.json()).toMatchObject({ person: { id, name: "Olena Novak", relation: "friend" } });
    await profile(request("/api/case/profile", "PATCH", { city: "Gdańsk" }, id));
    expect((await caseClient(key).snapshot()).profile.city).toBe("Gdańsk");
    expect((await caseClient(holder).snapshot()).profile.city).toBeNull();
    await env.DB.prepare("UPDATE users SET active_case='sample' WHERE id=?").bind(holder).run();
    expect((await (await snapshot(request("/api/case?person="+id))).json()).profile.fullName).toBe("Olena Novak");
    expect((await (await snapshot(request("/api/case?person=me"))).json()).documents[0].title).toBe("Eva");
  });

  it("shows open deadlines in date order, per-person counts and persisted letter read status", async () => {
    await grant();
    const { person: { id } } = await (await post()).json();
    const me = caseClient(holder);
    await me.patchProfile({ fullName: "Jerzy Nowak" });
    const p = caseClient(caseKey(holder, id));
    await me.create("deadlines", { id: "d1", title: "Holder reply", dueDate: "2027-02-22" });
    await p.create("deadlines", { id: "d1", title: "Client reply", dueDate: "2027-02-21" });
    await p.create("deadlines", { title: "Archived", dueDate: "2026-01-02", status: "done" });
    await p.create("tasks", { title: "Call the office" });
    await p.create("tasks", { title: "Old task", status: "done" });
    await p.create("documents", { id: "let", title: "Notice", kind: "letter", source: "email" });
    const people = await getPeople();
    expect(people[1]).toMatchObject({ id, openTasksCount: 1, unreadLettersCount: 1,
      nextDeadline: { date: "2027-02-21", title: "Client reply" } });
    const result = await (await combined(request("/api/people/deadlines"))).json();
    expect(result.deadlines).toMatchObject([
      { id: "d1", personId: id, name: "Olena Marchuk" }, { id: "d1", personId: "me", name: "Jerzy Nowak" },
    ]);
    await p.create("documents", { id: "doc_ltr_msg", title: "Attached letter", kind: "letter", source: "email" });
    await p.create("documents", { id: "ltr_summary", title: "Mail summary", kind: "letter", source: "email" });
    await p.create("events", { id: "evt_msg", type: "email_received", summary: "Office reply", refs: ["ltr_summary"] });
    expect((await getPeople())[1].unreadLettersCount).toBe(2);
    await p.patch("documents", "doc_ltr_msg", { readAt: new Date().toISOString() });
    await p.patch("documents", "let", { readAt: new Date().toISOString() });
    expect((await getPeople())[1].unreadLettersCount).toBe(0);
  });

  it("keeps free household names in the fee planner through both routes", async () => {
    const members = ["Marta Novak", "Filip Novak", "Sophia Novak"].map((name, i) => ({
      id: "mnovak" + i, name, relation: i === 0 ? "spouse" : "child", birthYear: null,
      under16: false, permitType: "temporary_residence_family",
    }));
    const patch = (household: typeof members) => profile(request("/api/case/profile", "PATCH", { household }));
    expect((await patch(members.slice(0, 1))).status).toBe(200);
    expect((await caseClient(holder).snapshot()).profile.household).toEqual(members.slice(0, 1));
    expect((await residence(request("/api/case/residence", "POST", { action: "household", members }))).status).toBe(200);
    expect((await caseClient(holder).snapshot()).profile.household).toEqual(members);
    expect(await getPeople()).toHaveLength(1);
    expect((await patch([...members, { ...members[0], id: "mfour" }])).status).toBe(400);
  });

  it("matches id-less forms to legacy profile ids before opening cases on upgrade", async () => {
    const spouse = { name: "Łukasz Nowak", relation: "spouse", birthYear: null,
      under16: false, permitType: "temporary_residence_family" };
    const existing = { ...spouse, id: "legacy_LN" };
    expect((await profile(request("/api/case/profile", "PATCH", { household: [existing] }))).status).toBe(200);
    await grant();
    const save = (id?: string) => residence(request("/api/case/residence", "POST", {
      action: "household", members: [{ ...spouse, id }],
    }));
    expect((await save()).status).toBe(200);
    expect((await save("mnewid")).status).toBe(200);
    expect((await caseClient(holder).snapshot()).profile.household).toEqual([existing]);
    expect(await getPeople()).toMatchObject([{ id: "me" }, { name: spouse.name, relation: "spouse" }]);
  });

  it("keeps legacy planner names and billing-only rows when a household has no entitlement", async () => {
    const member = { id: "mmarta", name: "Marta Novak", relation: "spouse", birthYear: null,
      under16: false, permitType: "temporary_residence_family" };
    await caseClient(holder).patchProfile({ household: [member] });
    await env.DB.prepare("INSERT INTO household_members VALUES ('hm_rada',?,'Rada',1)").bind(holder).run();
    expect(await getPeople()).toHaveLength(1);
    expect((await caseClient(holder).snapshot()).profile.household).toEqual([member]);
    expect(await env.DB.prepare("SELECT name FROM household_members WHERE holder_id=?").bind(holder).first())
      .toEqual({ name: "Rada" });
  });

  it("caps legacy imports at four including the holder and retains overflow names", async () => {
    await grant();
    await env.DB.prepare("INSERT INTO people(user_id,id,relation) VALUES (?, 'p_existing', 'client')").bind(holder).run();
    for (const name of ["Petra", "Olaf", "Filip"]) {
      await env.DB.prepare("INSERT INTO household_members VALUES (?,?,?,1)").bind("hm_" + name, holder, name).run();
    }
    expect(await getPeople()).toHaveLength(4);
    expect(await env.DB.prepare("SELECT name FROM household_members WHERE holder_id=?").bind(holder).first())
      .toEqual({ name: "Petra" });
  });

  it("returns a conflict when adding a person during account erasure", async () => {
    await grant();
    await env.DB.prepare("UPDATE users SET erasing_people=1 WHERE id=?").bind(holder).run();
    const res = await post();
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "Account deletion is in progress", code: "account_deleting" });
    expect(await getPeople()).toHaveLength(1);
  });

  it("reuses paid cases across retries, reordered names and a rename by id", async () => {
    await grant();
    const spouse = { name: "Marta Novak", relation: "spouse", birthYear: null };
    const child = { name: "Filip Novak", relation: "child", birthYear: 2012 };
    const submit = (members: unknown[]) => residence(request("/api/case/residence", "POST", { action: "household", members }));
    expect((await Promise.all([submit([spouse, child]), submit([child, spouse])])).map(r => r.status)).toEqual([200, 200]);
    const first = (await caseClient(holder).snapshot()).profile.household!;
    const original = await getPeople();
    const spouseId = first.find(m => m.name === spouse.name)!.id;
    const childId = first.find(m => m.name === child.name)!.id;
    expect((await submit([{ ...child, name: "Filip  NOVAK" }, { ...spouse, id: spouseId, name: "Marta Zielińska" }])).status)
      .toBe(200);
    expect((await caseClient(holder).snapshot()).profile.household?.map(m => m.id)).toEqual([childId, spouseId]);
    expect((await getPeople()).map((p: { id: string }) => p.id)).toEqual(original.map((p: { id: string }) => p.id));
    expect(await getPeople()).toHaveLength(3);
  });
});
