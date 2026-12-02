import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { freshLocalEnv } from "@/lib/server/local";
import { requestEmailCode, verifyEmailCode } from "@/lib/server/email-auth";
import { track } from "@/lib/client/analytics";

/* Umami: the script loads on every page for the production host only, events never throw, and sign-up vs sign-in is told apart. */

const req = (cookie = "") => new Request("http://localhost:3000/api/auth/email/verify", {
  method: "POST", headers: { origin: "http://localhost:3000", cookie, "content-type": "application/json" }, body: "{}",
});
let env = freshLocalEnv();
beforeEach(() => { env = freshLocalEnv(); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

async function signIn(email: string) {
  let otp = "";
  const sent = await requestEmailCode(env, req(), { email }, async (_e: string, code: string) => { otp = code; });
  return verifyEmailCode(env, req(sent.cookie.split(";")[0]), { challengeId: sent.body.challengeId, code: otp });
}

describe("analytics", () => {
  it("marks the first verified sign-in as a new account and later ones as returning", async () => {
    vi.useFakeTimers();
    expect((await signIn("meera.iyer@example.org")).newAccount).toBe(true);
    vi.advanceTimersByTime(61_000);
    expect((await signIn("Meera.Iyer@example.org")).newAccount).toBe(false);
  });

  it("sends name and label to Umami, and never throws when Umami is missing or broken", () => {
    const calls: unknown[][] = [];
    vi.stubGlobal("umami", { track: (...a: unknown[]) => calls.push(a) });
    track("checkout_opened", { plan: "one_case" });
    expect(calls).toEqual([["checkout_opened", { plan: "one_case" }]]);
    vi.stubGlobal("umami", { track: () => { throw new Error("blocked"); } });
    expect(() => track("signed_in")).not.toThrow();
    vi.stubGlobal("umami", undefined);
    expect(() => track("signed_in")).not.toThrow();
  });

  it("loads the Umami script in the root layout, counting only the production host", () => {
    const layout = readFileSync("src/app/(main)/layout.tsx", "utf8");
    expect(layout).toContain('src="https://analytics.larinova.com/script.js"');
    expect(layout).toContain('data-website-id="7340ee37-1b0f-4f4d-9022-ed59e4318a36"');
    expect(layout).toContain('data-domains="dossierly.larinova.com"');
  });
});
