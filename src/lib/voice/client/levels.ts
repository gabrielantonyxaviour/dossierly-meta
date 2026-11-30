import type { CallLevels } from "./types";

type Source = () => number;

/**
 * Live voice levels for a call's ring: the agent's playback and the person's microphone, 0–1, read once per animation
 * frame. Quick attack, slower release, scaled to frame time, so the ring swells with a syllable and settles.
 * `bind` attaches the sources after mount (the hook's player and mic live in refs).
 */
export function smoothedLevels(): CallLevels & { bind: (agent: Source, you: Source) => void } {
  const st = { mila: 0, you: 0, at: 0 };
  let agent: Source = () => 0, you: Source = () => 0;
  return {
    bind(a, y) { agent = a; you = y; },
    read: (now = performance.now()) => {
      const ms = st.at ? now - st.at : 16.7;
      if (ms < 4) return st;
      st.at = now;
      const ease = (cur: number, target: number) => {
        const k = 1 - Math.pow(1 - (target > cur ? 0.5 : 0.12), Math.max(0, ms) / 16.7);
        return cur + (target - cur) * k;
      };
      st.mila = ease(st.mila, agent());
      st.you = ease(st.you, you());
      return st;
    },
  };
}
