import { expect } from "vitest";
import { POST as erase } from "@/app/api/account/delete/route";
import { GET as getCase } from "@/app/api/case/route";
import { caseClient } from "@/lib/case/client";
import { json, type JourneySession } from "./session";

/** Retained anonymised accounting rows and the deletion receipt are intentionally outside personal case data. */
export async function eraseJourney(session: JourneySession) {
  const { req, userId, env, email } = session;
  expect((await session.snapshot()).profile.fullName).toBeTruthy();
  const response = await erase(req("/api/account/delete", "POST", { confirm: "DELETE" }));
  expect(await json(response)).toMatchObject({ ok: true });
  expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
  expect((await getCase(req("/api/case"))).status).toBe(401);
  for (const [table, key, value] of [
    ["users", "id", userId], ["email_identities", "email", email], ["email_login_challenges", "email", email],
    ["onboarding_progress", "account_id", userId], ["household_members", "holder_id", userId], ["people", "user_id", userId],
    ["letter_read_receipts", "account_id", userId],
    ["watch_messages", "account_id", userId], ["inbound_addresses", "account_id", userId],
    ["ledger", "user_id", userId], ["runs", "user_id", userId], ["tasks", "user_id", userId],
  ]) {
    expect(await env.DB.prepare(`SELECT 1 FROM ${table} WHERE ${key}=?`).bind(value).first(), table).toBeNull();
  }
  expect(await caseClient(userId).snapshot()).toMatchObject({
    profile: { fullName: null }, facts: {}, documents: [], deadlines: [], tasks: [], events: [], appointments: [],
  });
  for (const prefix of ["case", "inbound", "looks", "photos"]) {
    expect((await env.BLOBS.list!({ prefix: `${prefix}/${userId}/` })).objects).toEqual([]);
  }
}
