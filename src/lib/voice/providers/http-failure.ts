import { z } from "zod";

const rejection = z.object({
  error: z.object({ code: z.string().optional(), type: z.string().optional() }).optional(),
  detail: z.object({ status: z.string().optional() }).optional(),
});
const transient = new Set(["rate_limit_exceeded", "rate_limited", "too_many_concurrent_requests", "concurrency_limit"]);

// Preserve the public error contract. Only the failure category leaves the adapter.
export async function upstreamError<T extends Error>(res: Response, error: T): Promise<T> {
  if (res.status !== 429) {
    await res.body?.cancel().catch(() => undefined);
    return error;
  }
  const body = rejection.safeParse(await res.json().catch(() => null)).data;
  const id = body?.error?.code ?? body?.error?.type ?? body?.detail?.status;
  if (id && transient.has(id)) return Object.assign(error, { temporaryRateLimit: true });
  return error;
}
