import { expect, vi } from "vitest";
import { POST as requestCode } from "@/app/api/auth/email/request/route";
import { POST as verifyCode } from "@/app/api/auth/email/verify/route";
import { GET as getCase } from "@/app/api/case/route";
import type { CaseSnapshot } from "@/lib/case/types";
import type { Locale } from "@/lib/i18n/locales";
import { LOCALE_COOKIE } from "@/lib/i18n/locales";
import * as environment from "@/lib/server/env";
import { freshLocalEnv } from "@/lib/server/local";

export const startTime = "2026-11-29T12:00:00Z";
export type JourneySession = {
  env: environment.Env;
  userId: string;
  email: string;
  cookie: string;
  req(path: string, method?: string, body?: unknown): Request;
  snapshot(): Promise<CaseSnapshot>;
};

const origin = "http://localhost:3000";
function request(path: string, method: string, cookie: string, body?: unknown) {
  return new Request(new URL(path, origin), {
    method, headers: { cookie, origin, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

export async function json<T>(res: Response): Promise<T> {
  expect(res.ok, `HTTP ${res.status} from route`).toBe(true);
  return res.json() as Promise<T>;
}

/** Fresh D1 migrations, user DO, case DO, mail, KV and R2. No provider transport is available by default. */
export function journeyEnvironment() {
  const blocked = vi.fn(() => { throw new Error("Unexpected outbound request in an offline journey"); });
  vi.stubGlobal("fetch", blocked);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(startTime));
  const inbox = new Map<string, string>();
  const env = Object.assign(freshLocalEnv({
    APP_URL: origin, MODELS_DISABLED: "0", META_USER_CONTENT: "deny",
    ANTHROPIC_API_KEY: "fixture", MODEL_API_KEY: "fixture", SESSION_SECRET: "journey-test-session",
    BRIDGE_SECRET: "journey-test-bridge", COMPOSIO_API_KEY: "", COMPOSIO_PROJECT_ID: "",
  }), {
    INBOUND_MAIL_DOMAIN: "letters.example.test",
    EMAIL: { async send(message: { to: string; text?: string; subject: string }) {
      if (message.subject === "Your Dossierly sign-in code") {
        const otp = /sign-in code is (\d{6})\./.exec(message.text ?? "")?.[1];
        if (!otp) throw new Error("Missing sign-in code in test mailbox");
        inbox.set(message.to, otp);
      }
      return { messageId: crypto.randomUUID() };
    } },
  });
  vi.spyOn(environment, "getEnv").mockReturnValue(env);

  async function signup(email: string, locale: Locale = "en"): Promise<JourneySession> {
    const challenge = await requestCode(request("/api/auth/email/request", "POST", "", { email }));
    const { challengeId } = await json<{ challengeId: string }>(challenge);
    const browserCookie = challenge.headers.getSetCookie()[0].split(";")[0];
    const verified = await verifyCode(request("/api/auth/email/verify", "POST", browserCookie,
      { challengeId, code: inbox.get(email) }));
    const account = await json<{ accountId: string; accountKind: string; activeCase: string }>(verified);
    expect(account).toMatchObject({ accountKind: "email", activeCase: "own" });
    const cookie = verified.headers.getSetCookie()[0].split(";")[0] + `; ${LOCALE_COOKIE}=${locale}`;
    const req = (path: string, method = "GET", body?: unknown) => request(path, method, cookie, body);
    return {
      env, userId: account.accountId, email, cookie, req,
      snapshot: async () => json<CaseSnapshot>(await getCase(req("/api/case"))),
    };
  }
  return { signup, assertOffline: () => expect(blocked).not.toHaveBeenCalled() };
}
