import type { HouseholdMember } from "@/lib/case/types";
import type { ResidenceAction } from "@/lib/residence/actions";
import { ApiError } from "@/lib/server/http";
import { sha256Hex } from "@/lib/server/util";

export const normalizedName = (name: string) => name.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();

/** Reserve explicit ids first so a row without an id cannot claim a later row's existing case. */
export async function matchPlannerIds(
  key: string, prior: HouseholdMember[], members: Extract<ResidenceAction, { action: "household" }>["members"],
) {
  const explicit = members.flatMap(m => m.id ? [m.id] : []);
  const claimed = new Set(explicit);
  if (claimed.has("me") || explicit.length !== claimed.size) {
    throw new ApiError(400, "Each household member needs a separate id", "invalid_request");
  }
  const priorIds = new Set(prior.map(m => m.id));
  const available = prior.filter(m => !claimed.has(m.id));
  for (const member of members) {
    if (member.id && priorIds.has(member.id)) continue;
    const name = normalizedName(member.name);
    const index = available.findIndex(m => normalizedName(m.name) === name);
    if (index !== -1) {
      member.id = available.splice(index, 1)[0].id;
      claimed.add(member.id);
      continue;
    }
    if (member.id) continue;
    // Concurrent first saves of the same names must reserve the same seats, including namesakes.
    let occurrence = 0;
    do {
      member.id = "m" + (await sha256Hex(JSON.stringify([key, name, occurrence++]))).slice(0, 16);
    } while (claimed.has(member.id) || priorIds.has(member.id));
    claimed.add(member.id);
  }
}
