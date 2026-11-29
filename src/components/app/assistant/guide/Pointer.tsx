"use client";
import { AgentAvatar } from "@/components/ui";

export type Box = { left: number; top: number; width: number; height: number; radius: number };
export type PointerView = {
  state: "glide" | "ring" | "hidden";
  target: string | null;
  /** Cursor tip in viewport pixels. */
  tip: { x: number; y: number };
  /** Instant (no transition): after arrival the cursor follows the target every frame. */
  instant: boolean;
  ring: Box | null;
  caption: { text: string; left: number; top: number; side: "above" | "below" | "left" | "right" } | null;
  /** Where the eyes lean, -1..1 on each axis. */
  look: { x: number; y: number };
};

/**
 * Mila's pointer: an arrow with her avatar, gliding from the sheet to a control, a ring around it and a caption beside
 * it. Purely visual: it never takes a click (pointer-events: none) and never moves focus.
 */
export function Pointer({ view }: { view: PointerView }) {
  const { state, tip, ring, caption, instant, look } = view;
  return (
    <div className="gd-layer" data-assist-ui="" data-assist-pointer={view.target ?? ""} data-state={state} aria-hidden={state === "hidden"}>
      {ring && state === "ring" && (
        <span className="gd-ring" style={{
          left: ring.left - 6, top: ring.top - 6, width: ring.width + 12, height: ring.height + 12,
          borderRadius: Math.min(26, Math.max(10, ring.radius + 6)),
        }} />
      )}
      {state !== "hidden" && (
        <span className={`gd-cursor${instant ? " gd-cursor--instant" : ""}`}
          style={{ transform: `translate3d(${Math.round(tip.x)}px, ${Math.round(tip.y)}px, 0)` }}>
          <svg className="gd-arrow" width="18" height="20" viewBox="0 0 18 20" aria-hidden="true">
            <path d="M1 1 L1 16.5 L5.2 12.6 L8.1 19 L11 17.7 L8.2 11.4 L14 11.4 Z" />
          </svg>
          <span className="gd-face" style={{ ["--lx" as string]: `${look.x * 1.5}px`, ["--ly" as string]: `${look.y * 1.5}px` }}>
            <AgentAvatar size={22} state="still" />
          </span>
        </span>
      )}
      {caption && state === "ring" && (
        <p className={`gd-caption gd-caption--${caption.side}`} role="status" aria-live="polite"
          style={{ left: caption.left, top: caption.top }}>
          {caption.text}
        </p>
      )}
    </div>
  );
}
