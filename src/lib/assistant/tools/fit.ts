import { TURN } from "../limits";

/**
 * Serialises a tool result under the byte cap by dropping whole entries (the last list items, the last fields of
 * a record), never by cutting a value in half, and says how many were left out.
 */
export function fit(result: Record<string, unknown>, cap: number = TURN.maxToolResultBytes): string {
  const out: Record<string, unknown> = { ...result };
  let omitted = 0;
  const size = () => new TextEncoder().encode(JSON.stringify(omitted ? { ...out, omitted } : out)).length;
  while (size() > cap) {
    let dropped = false;
    for (const key of Object.keys(out).reverse()) {
      const v = out[key];
      if (Array.isArray(v) && v.length) {
        out[key] = v.slice(0, -1);
        dropped = true;
      } else if (v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length > 1) {
        const rec = { ...(v as Record<string, unknown>) };
        delete rec[Object.keys(rec).at(-1)!];
        out[key] = rec;
        dropped = true;
      }
      if (dropped) break;
    }
    if (!dropped) return JSON.stringify({ error: "That result is too large to show." });
    omitted++;
  }
  return JSON.stringify(omitted ? { ...out, omitted } : out);
}
