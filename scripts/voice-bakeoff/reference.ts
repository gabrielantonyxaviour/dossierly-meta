import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { join } from "node:path";

// A fixed, synthetic line from the earlier corpus makes WER comparable even if a provider's reader refuses.
export async function readReference(out: string, lang: string) {
  const file = join(out, lang, "openai-1.mp3");
  const { stdout } = await promisify(execFile)("ffmpeg", [
    "-nostdin", "-v", "error", "-i", file, "-ac", "1", "-ar", "16000", "-f", "s16le", "pipe:1",
  ], { encoding: "buffer", maxBuffer: 30 * 32000 });
  if (!stdout.length || stdout.length % 2) throw new Error("Invalid benchmark reference audio");
  return stdout;
}
