import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { businessJourney } from "../journeys/business";
import { GET as listPeople, POST as addPerson } from "@/app/api/people/route";
import { buyPass } from "../journeys/payment";
import { journeyEnvironment, json } from "../journeys/session";

vi.mock("next/navigation", async original => ({
  ...await original<typeof import("next/navigation")>(), useRouter: () => ({ push: vi.fn() }),
}));

describe("business residence permit", () => {
  let local: ReturnType<typeof journeyEnvironment>;
  beforeEach(() => { local = journeyEnvironment(); });
  afterEach(() => {
    try { local.assertOffline(); }
    finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
      vi.restoreAllMocks();
    }
  });

  it("opens a named client’s business case through the people API", async () => {
    const s = await local.signup("case.manager@example.test");
    await buyPass(s, "household_year");
    const client = { name: "Lina Mansour", relation: "client", permitType: "temporary_residence_business" };
    const added = await addPerson(s.req("/api/people", "POST", client));
    expect(added.status).toBe(201);
    expect(await added.json()).toMatchObject({ person: client });
    const listed = await json<{ people: unknown[] }>(await listPeople(s.req("/api/people")));
    expect(listed.people).toContainEqual(expect.objectContaining(client));
  });

  it.each(["first", "renew"] as const)("takes a %s case from setup through the summons deadline", async kind => {
    const session = await local.signup(`business.${kind}@example.test`);
    await businessJourney(session, kind);
  });
});
