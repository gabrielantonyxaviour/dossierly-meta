import type { GuideSnap } from "../store";

export function yieldPlan(opts: {
  width: number; snap: GuideSnap; covered: boolean; inActionBar: boolean; canScroll?: boolean;
}): "none" | "peek" | "scroll" | "min" {
  if (opts.width >= 1280 || !opts.covered || opts.snap === "min") return "none";
  if (opts.inActionBar || opts.canScroll === false || opts.width >= 1024) return "min";
  if (opts.snap !== "peek") return "peek";
  return "scroll";
}
