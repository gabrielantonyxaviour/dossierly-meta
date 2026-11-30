import type { LineResolver } from "../fixed-lines";
import { LIVE_TARGETS, type TargetId } from "../registry/targets";

// Compare the whole requested control. A second control, a named letter or other qualifiers
// need the model's entity and tool resolution.
const aliases: Partial<Record<TargetId, readonly string[]>> = {
  "letter.delivery.date": ["delivery date", "date the letter reached me", "date I received the letter"],
  "letter.delivery.count": ["count my deadline"],
};

function normalize(text: string) {
  return text.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
}

export function locationTarget(question: string, resolve: LineResolver) {
  const subject = normalize(question)
    .replace(/^(?:show me )?where (?:do i (?:put|enter|find) |can i |to |is |are )?/, "")
    .replace(/^де /u, "")
    .replace(/ (?:कहाँ|कहां)(?: है)?$| (?:எங்கே|எங்கு)$/u, "")
    .replace(/^(?:the|a) /, "").replace(/ (?:field|button|tab)$/, "");
  const matches = LIVE_TARGETS.filter(({ id, captionKey }) => {
    const caption = resolve(captionKey);
    return [caption, ...(aliases[id] ?? [])].some(name => normalize(name).replace(/^the /, "") === subject);
  });
  return matches.length === 1 ? matches[0] : undefined;
}
