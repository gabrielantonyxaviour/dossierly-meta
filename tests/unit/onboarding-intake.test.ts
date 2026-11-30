import { beforeEach, describe, expect, it, vi } from "vitest";
import { caseClient } from "@/lib/case/client";

type IntakeCall = { system: string; input: string; schema: { parse(x: unknown): unknown } };
const order: string[] = [];
vi.mock("@/lib/model", async (orig) => ({
  ...(await orig<typeof import("@/lib/model")>()),
  runModel: vi.fn(async (_ctx: unknown, call: IntakeCall) => {
    if (call.system.startsWith("You are Dossierly")) {
      await new Promise((r) => setTimeout(r, 5));
      order.push("reply");
      return { data: { reply: "Hi Arjun. Can I look at your email? That's where the office writes to you.", language: "en" } };
    }
    await new Promise((r) => setTimeout(r, 40));
    order.push("extract");
    if (call.input.includes("run my own business")) {
      expect(call.system).toContain("business (runs their own business)");
      return { data: call.schema.parse({ firstName: "Nadia", language: "en", reason: "business" }) };
    }
    return { data: { firstName: "Arjun", fullName: null, language: "en", reason: "study", city: null } };
  }),
}));

const { intakeTurn } = await import("@/lib/onboarding/intake");
const transcript = "Uh hi. I'm Arjun, student. I've got a letter I can't read and fingerprints tomorrow. Today. Ten forty.";

describe("voice intake", () => {
  beforeEach(() => { order.length = 0; });

  it("hands over the spoken reply before the profile extraction finishes, then saves the profile", async () => {
    const userId = "intake-arjun-1";
    const onReply = vi.fn(() => order.push("onReply"));
    const r = await intakeTurn({} as never, userId, transcript, { onReply });
    expect(order).toEqual(["reply", "onReply", "extract"]);
    expect(onReply).toHaveBeenCalledWith("Hi Arjun. Can I look at your email? That's where the office writes to you.", "en");
    expect(r).toMatchObject({ reply: expect.stringContaining("Hi Arjun"), language: "en", firstName: "Arjun" });
    const saved = (await caseClient(userId).snapshot()).profile;
    expect(saved).toMatchObject({ fullName: "Arjun", permitType: "temporary_residence_study", preferredLanguage: "en" });
  });

  it("stores an explicit business ground and self-payment from the spoken introduction", async () => {
    const userId = "intake-nadia-business";
    const client = caseClient(userId);
    await client.patchProfile({
      permitType: "temporary_residence_work", employerPays: "yes", organisation: "Studio Odra",
    });
    const pending: Promise<unknown>[] = [];
    const result = await intakeTurn({} as never, userId, "I am Nadia and I run my own business.", {
      defer: work => pending.push(work),
    });
    const expected = { permitType: "temporary_residence_business", employerPays: "no", organisation: null };
    expect(result.profile).toMatchObject(expected);
    await Promise.all(pending);
    expect((await client.snapshot()).profile).toMatchObject(expected);
  });

  it("with defer, returns the merged profile and saves it in the background", async () => {
    const userId = "intake-arjun-2";
    const work: Promise<unknown>[] = [];
    const r = await intakeTurn({} as never, userId, transcript, { defer: (p) => work.push(p) });
    expect(r.profile).toMatchObject({ fullName: "Arjun", permitType: "temporary_residence_study" });
    await Promise.all(work);
    expect((await caseClient(userId).snapshot()).profile.fullName).toBe("Arjun");
  });
});
