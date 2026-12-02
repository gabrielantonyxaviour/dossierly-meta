import { z } from "zod";
import { ApiError } from "../server/http";
import type { Env } from "../server/env";
import { rateLimit } from "../server/ratelimit";

/** Deleting and restoring copy a whole case; a few an hour is plenty for a person and keeps storage calm. */
export async function archiveLimit(env: Env, accountId: string) {
  if (!(await rateLimit(env, accountId, "case_archive", 12, 3600)).ok) {
    throw new ApiError(429, "Too many case changes in a short time. Try again in an hour.", "rate_limited");
  }
}

export const archiveIdSchema = z.string().regex(/^arc_[A-Za-z0-9_-]{8,64}$/);
