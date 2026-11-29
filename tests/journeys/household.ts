import { expect } from "vitest";
import { POST as add } from "@/app/api/billing/household/route";
import { GET as status } from "@/app/api/billing/status/route";
import { POST as changeCase } from "@/app/api/case/residence/route";
import type { BillingStatus } from "@/lib/billing/status";
import { checklist } from "@/lib/residence/checklist";
import { familyIncomeNeeded } from "@/lib/residence/model";
import { json, type JourneySession } from "./session";

import { buyPass } from "./payment";

export async function exerciseHousehold(session: JourneySession) {
  const { req, env, userId } = session;
  const snap = await session.snapshot();
  const members = snap.profile.household!;
  expect(members.map(({ name, relation, under16 }) => ({ name, relation, under16 }))).toEqual([
    { name: "Kavya Mehta", relation: "spouse", under16: false },
    { name: "Vihaan Mehta", relation: "child", under16: true },
  ]);
  expect(familyIncomeNeeded(members.length)).toBe(2469);
  expect(checklist(snap).find((row) => row.id === "fam_income")?.vars).toEqual({ n: 3 });
  const residence = (action: unknown) => changeCase(req("/api/case/residence", "POST", action));
  const duplicate = await residence({ action: "household", members: [members[0], members[0]] });
  expect(duplicate.status).toBe(400);
  expect(await duplicate.json()).toMatchObject({ code: "invalid_request" });
  expect((await session.snapshot()).profile.household).toEqual(members);
  await json(await residence({ action: "tick", item: "fee_card_me", done: true }));
  await json(await residence({ action: "household", members }));
  expect((await session.snapshot()).profile.checklistDone).toContain("fee_card_me");

  const addMember = (name: string) => add(req("/api/billing/household", "POST", { name }));
  expect((await addMember("Kavya Mehta")).status).toBe(402);
  await buyPass(session, "household_year");
  const billing = async () => json<BillingStatus>(await status(req("/api/billing/status")));
  expect(await billing()).toMatchObject({ plan: "household_year", household: { limit: 4, slotsLeft: 3 } });
  for (const member of members) {
    expect(await json(await addMember(member.name))).toMatchObject({ member: { name: member.name } });
  }
  const paid = await billing();
  expect(paid.household?.slotsLeft).toBe(1);
  expect(paid.household?.members.map((m) => m.name).sort()).toEqual(["Kavya Mehta", "Vihaan Mehta"]);
  const rows = await env.DB.prepare("SELECT name FROM people WHERE user_id=? AND id<>'me' ORDER BY name")
    .bind(userId).all<{ name: string }>();
  expect(rows.results).toEqual([{ name: "Kavya Mehta" }, { name: "Vihaan Mehta" }]);
}
