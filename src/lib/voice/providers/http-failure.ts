import { z } from "zod";

export type Failure = "quota" | "auth" | "rate_limit" | "server" | "timeout" | "network"
  | "unsupported" | "empty" | "bad_input" | "aborted";

const quotaDetail = z.object({
  reason: z.string().optional(),
  metadata: z.record(z.string(), z.string()).optional(),
  violations: z.array(z.object({
    quotaMetric: z.string().optional(), quotaId: z.string().optional(),
    subject: z.string().optional(), description: z.string().optional(),
  })).optional(),
});

export const rejectionFields = z.object({
  code: z.union([z.string(), z.number()]).optional(), type: z.string().optional(), param: z.string().optional(),
  message: z.string().optional(), status: z.string().optional(),
  details: z.array(quotaDetail).optional(),
});
const rejection = z.object({ error: rejectionFields.optional(), detail: rejectionFields.optional() });
const quota = /insufficient_quota|quota_exceeded|credit_balance_exhausted|character_limit|out_of_credits/i;

export function failureOf(error: unknown, signal?: AbortSignal): Failure {
  const e = error as { failure?: Failure; code?: string; name?: string; status?: number } | null;
  if (signal?.aborted) return signal.reason?.name === "TimeoutError" ? "timeout" : "aborted";
  if (e?.name === "AbortError") return "aborted";
  if (e?.failure) return e.failure;
  if (e?.name === "TimeoutError") return "timeout";
  if (e?.code === "tts_cap" || quota.test(e?.code ?? "") || e?.status === 402) return "quota";
  if (e?.status === 401 || e?.status === 403 || e?.code === "no_key") return "auth";
  if (e?.status === 429) return "rate_limit";
  if (e?.status === 400 || e?.status === 413) return "bad_input";
  if (e?.name === "TypeError" || e?.name === "NetworkError") return "network";
  return "server";
}

export function terminal(error: unknown, failure: Failure) {
  const code = (error as { code?: string } | null)?.code;
  return failure === "aborted" || failure === "bad_input"
    || ["over_budget", "models_disabled", "provider_blocked", "tts_drift"].includes(code ?? "");
}

export function responseFailure(status: number, payload: unknown): Failure {
  const body = rejection.safeParse(payload).data;
  const detail = body?.error ?? body?.detail;
  const ids = [detail?.code, detail?.type, detail?.status].join(" ");
  if (status === 400 && (detail?.details?.some(d => d.reason === "API_KEY_INVALID")
    || detail?.code === "API_KEY_INVALID" || (detail?.status === "INVALID_ARGUMENT"
      && /api key (?:not valid|is invalid)/i.test(detail.message ?? "")))) return "auth";
  if (status === 429 && detail?.status === "RESOURCE_EXHAUSTED") {
    const dailyOrBilling = /daily|per[ _/-]?day|billing|credit[ _-]?(?:balance|exhaust)|1\/d\b/i;
    const exhausted = detail.details?.some(d => [
      d.reason, d.metadata?.quota_metric, d.metadata?.quota_limit, d.metadata?.quota_unit,
      ...(d.violations ?? []).flatMap(v => [v.quotaMetric, v.quotaId, v.subject, v.description]),
    ].some(value => value && dailyOrBilling.test(value)));
    return exhausted ? "quota" : "rate_limit";
  }
  if (status === 402 || quota.test(ids)) return "quota";
  const message = detail?.message ?? "";
  const unsupported = /(?:model|language|voice|parameter).{0,80}(?:not supported|unsupported|not found|invalid)/i;
  if (status === 400 && (/unsupported|model_not_found|invalid_voice|language_not_supported/i.test(ids)
    || /^(model|voice|language|language_code|parameter)$/.test(detail?.param ?? "")
    || unsupported.test(message) || /unsupported.{0,40}(?:model|voice|language|parameter)/i.test(message))) {
    return "unsupported";
  }
  return failureOf({ status });
}

// Discard upstream content at the adapter boundary. Only the class, status and retry delay leave it.
export async function upstreamError<T extends Error>(res: Response, error: T): Promise<T> {
  const payload = [400, 401, 403, 429].includes(res.status) ? await res.json().catch(() => null) : null;
  if (!res.bodyUsed) await res.body?.cancel().catch(() => undefined);
  const retry = res.headers.get("retry-after")?.trim();
  const ms = retry ? (/^\d+(?:\.\d+)?$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry) - Date.now()) : NaN;
  return Object.assign(error, {
    failure: responseFailure(res.status, payload), httpStatus: res.status,
    ...(Number.isFinite(ms) && { retryAfterMs: Math.max(0, ms) }),
  });
}
