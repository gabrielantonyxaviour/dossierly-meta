"use client";
import { useEffect, useRef, type RefObject } from "react";

/** Live voice levels, read by the ring each animation frame (never through React state). */
export type Levels = { mila: number; you: number };
export type LevelSource = { read: (now?: number) => Levels };
export const silent: LevelSource = { read: () => ({ mila: 0, you: 0 }) };

type Rgb = [number, number, number];
/** Mila's own colours, in the order her orb's gradient runs (tokens.css --agent-grad). */
const MILA: Rgb[] = [[255, 122, 122], [255, 188, 116], [168, 162, 158], [73, 143, 255]];

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [0, 1, 2].map((i) => Math.round(a[i]! + (b[i]! - a[i]!) * t)) as Rgb;
const rgba = (c: Rgb, a: number) => `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${a.toFixed(3)})`;
function parseRgb(css: string): Rgb | null {
  const m = css.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}
/** Mila's colour at a point round the ring: her gradient wrapped once, so it has no seam. */
function milaAt(f: number): Rgb {
  const x = (((f % 1) + 1) % 1) * MILA.length;
  const i = Math.floor(x);
  return mix(MILA[i]!, MILA[(i + 1) % MILA.length]!, x - i);
}

/** One bar's length at time t: two slow waves travelling round the ring, so speech reads as a moving voice. */
export function barShape(i: number, n: number, t: number) {
  const a = (i / n) * Math.PI * 2;
  const w = 0.5 + 0.3 * Math.sin(a * 3 + t * 2.4) + 0.2 * Math.sin(a * 7 - t * 3.7);
  return Math.min(1, Math.max(0.12, w));
}

/**
 * The ring of bars round Mila's orb that moves with the real voices on a call (after Ray's). Mila speaking swells it
 * in her own gradient, slowly turning; the person speaking swells it in the text colour, so one ring shows who is
 * talking. Drawn on a canvas each frame. With reduced motion a single ring fades with the voice instead.
 */
export function VoiceRing({ source, orb, bars = 72, weight = 2.5, className }: {
  source: LevelSource; orb: RefObject<HTMLElement | null>; bars?: number; weight?: number; className?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = canvas.current;
    let ctx: CanvasRenderingContext2D | null = null;
    try { ctx = el?.getContext("2d") ?? null; } catch { ctx = null; }
    if (!el || !ctx) return;
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    let frame = 0, raf = 0, you: Rgb = [240, 239, 236], who = 1, pulse = 0, glow = 0, start = 0;

    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      start ||= now;
      if (frame++ % 60 === 0) you = parseRgb(getComputedStyle(el).color) ?? you;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const size = el.clientWidth;
      if (!size) return;
      if (el.width !== Math.round(size * dpr)) { el.width = Math.round(size * dpr); el.height = el.width; }
      const { mila, you: me } = source.read(now);
      const level = Math.max(mila, me);
      // Whose ring it is drifts, so a reply after a question changes colour smoothly, not in a flash.
      const target = mila + me > 0.04 ? mila / (mila + me) : who;
      who += (target - who) * 0.12;
      const t = (now - start) / 1000;
      const c = (size * dpr) / 2, inner = ((orb.current?.offsetWidth ?? size * 0.6) / 2) * dpr;
      const gap = Math.max(2, weight) * dpr, room = Math.max(4, c - inner - gap - weight * dpr);
      ctx.clearRect(0, 0, el.width, el.height);

      glow += (level - glow) * 0.15;
      if (glow > 0.01) {
        const g = ctx.createRadialGradient(c, c, inner, c, c, c);
        g.addColorStop(0, rgba(mix(you, milaAt(t * 0.05), who), 0.26 * glow));
        g.addColorStop(1, rgba(you, 0));
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c, c, c, 0, Math.PI * 2); ctx.fill();
      }
      if (still) {
        pulse += (level - pulse) * 0.06;
        ctx.strokeStyle = rgba(mix(you, milaAt(0.15), who), 0.18 + 0.62 * pulse);
        ctx.lineWidth = weight * dpr * 1.2;
        ctx.beginPath(); ctx.arc(c, c, inner + gap + room * 0.35, 0, Math.PI * 2); ctx.stroke();
        return;
      }
      ctx.lineCap = "round"; ctx.lineWidth = weight * dpr;
      for (let i = 0; i < bars; i++) {
        const a = (i / bars) * Math.PI * 2 - Math.PI / 2;
        const len = 1.2 * dpr + room * level * barShape(i, bars, t);
        const r0 = inner + gap, r1 = r0 + len, cos = Math.cos(a), sin = Math.sin(a);
        const colour = mix(you, milaAt(i / bars + t * 0.05), who);
        ctx.strokeStyle = rgba(colour, 0.35 + 0.65 * Math.min(1, level * 1.6));
        ctx.beginPath(); ctx.moveTo(c + cos * r0, c + sin * r0); ctx.lineTo(c + cos * r1, c + sin * r1); ctx.stroke();
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [source, orb, bars, weight]);

  return <canvas ref={canvas} aria-hidden="true" className={`mc-ring${className ? ` ${className}` : ""}`} />;
}
