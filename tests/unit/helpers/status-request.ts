import type { Env } from "@/lib/server/env";
import { createAccountUser, sessionCookie } from "@/lib/server/session";

export async function statusRequest(env: Env, who: "admin" | "member" | "guest") {
  const url = env.APP_URL + "/api/status";
  if (who === "guest") return new Request(url);
  env.ADMIN_EMAILS = "admin@voice.example";
  await createAccountUser(env, who, "device");
  await env.DB.prepare("INSERT INTO email_identities (email, user_id, verified_at) VALUES (?, ?, 1)")
    .bind(who + "@voice.example", who).run();
  const cookie = (await sessionCookie(who, env)).split(";")[0];
  return new Request(url, { headers: { cookie } });
}
