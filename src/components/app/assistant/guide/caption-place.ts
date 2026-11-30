type Size = { width: number; height: number };
type Rect = Size & { left: number; top: number };
type Side = "above" | "below" | "left" | "right";
type Placement = { left: number; top: number; side: Side };

export function placeCaption({ tip, size, viewport, avoid, target }: {
  tip: { x: number; y: number }; size: Size; viewport: Size; avoid: readonly Rect[]; target: Rect;
}): Placement | null {
  const right = target.left + target.width, bottom = target.top + target.height;
  const maxX = viewport.width - size.width - 8, maxY = viewport.height - size.height - 8;
  if (maxX < 8 || maxY < 8) return null;
  const x = Math.max(8, Math.min(tip.x - 16, maxX));
  const y = Math.max(8, Math.min(tip.y - 16, maxY));
  const candidates: Placement[] = [
    { left: x, top: tip.y + 52, side: "below" },
    { left: right + 12, top: y, side: "right" },
    { left: target.left - size.width - 12, top: y, side: "left" },
    { left: x, top: bottom + 12, side: "below" },
    { left: x, top: target.top - size.height - 12, side: "above" },
  ];
  // A label or fixed bar can occupy the first 12 px outside the target. Try its far edge too.
  for (const rect of avoid) {
    if (rect.left >= x + size.width || rect.left + rect.width <= x) continue;
    if (rect.top >= bottom) candidates.push({ left: x, top: rect.top + rect.height + 8, side: "below" });
    if (rect.top + rect.height <= target.top) {
      candidates.push({ left: x, top: rect.top - size.height - 8, side: "above" });
    }
  }
  const obstacles = [target, ...avoid];
  return candidates.find(p => p.left >= 8 && p.top >= 8 && p.left <= maxX && p.top <= maxY &&
    !obstacles.some(r => p.left < r.left + r.width + 4 && p.left + size.width > r.left - 4 &&
      p.top < r.top + r.height + 4 && p.top + size.height > r.top - 4)) ?? null;
}
