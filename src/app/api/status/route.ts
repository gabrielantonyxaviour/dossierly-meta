import { textOnlyLanguages } from "@/lib/voice/languages";
import { isAdminAccount } from "@/lib/admin/auth";
import { accountFromCookie } from "@/lib/server/session";
import { voiceAvailability, voiceHealth } from "@/lib/voice/providers/health";
import { voiceConfig } from "@/lib/voice/providers/override";
import { getSttProvider, getTtsProvider } from "@/lib/voice/providers";
import { ttsCharsToday } from "@/lib/voice/server/tts-budget";
import { getBudgets } from "@/lib/server/budget";
import { getEnv } from "@/lib/server/env";
import { errorResponse } from "@/lib/server/http";
import { describeRole, hasModelKey } from "@/lib/model/roles";

export const dynamic = "force-dynamic";

const ROLE_NOTES = [
  { role: "interpret" as const, note: "turns, translation" },
  { role: "guard" as const, note: "safety guard" },
  { role: "agent" as const, note: "agent, prepare, ask" },
  { role: "vision" as const, note: "letter reading, grounding" },
  { role: "reason" as const, note: "whole-case reasoning" },
];

export async function GET(req: Request) {
  try {
    const bindings = getEnv();
    const { env } = await voiceConfig(bindings);
    const textOnly = textOnlyLanguages(env);
    const availability = voiceAvailability(env, textOnly);
    const headers = { "cache-control": "private, no-store", vary: "Cookie" };
    const account = await accountFromCookie(req.headers.get("cookie"), bindings);
    if (!account || !await isAdminAccount(bindings, account.accountId)) {
      return Response.json({ voice: { textOnly }, ...availability }, { headers });
    }
    const health = await voiceHealth(env);
    const stt = getSttProvider(env);
    const tts = getTtsProvider(env);
    const ready = hasModelKey(env);
    const models = [...new Map(ROLE_NOTES.map((r) => [describeRole(r.role, env).model, r])).values()].map((r) => ({
      id: describeRole(r.role, env).model,
      role: ROLE_NOTES.filter(n => describeRole(n.role, env).model === describeRole(r.role, env).model)
        .map(n => n.note).join(", "),
      ready,
    }));
    return Response.json({
      models,
      voice: {
        ...health, stt: stt.status, tts: tts.status, textOnly,
        ...(stt.warning || tts.warning ? { configWarning: { stt: stt.warning, tts: tts.warning } } : {}),
      },
      // The sandbox bridge is retired; the field stays so older clients keep rendering.
      bridge: { online: false, lastSeen: null, sandboxes: 0 },
      budgets: await getBudgets(env),
      asr: { ...availability.asr, model: stt.model, batchModel: stt.batchModel, provider: stt.name },
      tts: {
        ...availability.tts, model: tts.model, provider: tts.name,
        chars: await ttsCharsToday(env).catch(() => null),
      },
    }, { headers });
  } catch (e) {
    return errorResponse(e);
  }
}

export { POST, PUT, PATCH, DELETE } from "@/lib/server/get-only";
