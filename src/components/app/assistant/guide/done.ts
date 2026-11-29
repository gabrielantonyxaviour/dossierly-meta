import type { Done, Step, When } from "@/lib/assistant/registry/walkthroughs";
import { coverAt, findTarget, isTouched, readValue } from "./dom";
import { eventMatches, type AssistEventRecord } from "./events";
import { matchRoute, samePlace } from "./route-match";

export interface ProbeDom {
  visible: (target: string) => boolean;
  value: (target: string) => string;
  touched: (target: string) => boolean;
  events: readonly AssistEventRecord[];
  manual?: boolean;
}
export function pageProbe(events: ProbeDom["events"]): ProbeDom {
  return { events, value: readValue, touched: isTouched, visible: id => {
    const el = findTarget(id);
    return !!el && coverAt(el).visible;
  } };
}

type Sample = { holds: boolean; key: unknown; holdMs: number; params?: Record<string, string>;
  event?: AssistEventRecord };

export function probeDone(done: Done, place: string, dom: ProbeDom): Sample {
  switch (done.kind) {
    case "route": {
      const params = matchRoute(done.pattern, place);
      return { holds: !!params, key: JSON.stringify(params), params: params ?? undefined, holdMs: 0 };
    }
    case "event": {
      const event = dom.events.findLast(e => eventMatches(done.name, e));
      return { holds: !!event, key: event, event, holdMs: 0 };
    }
    case "visible": {
      const visible = dom.visible(done.target);
      return { holds: visible, key: visible, holdMs: 350 };
    }
    case "filled": {
      const value = dom.value(done.target);
      return { holds: dom.touched(done.target) && !!value.trim(), key: value, holdMs: 500 };
    }
    case "manual": return { holds: !!dom.manual, key: dom.manual, holdMs: 0 };
  }
}

/** One clock per step. Changing the answer restarts its hold even if both answers are nonempty. */
export function stepClock(start: number, initial: Sample, requireChange: boolean) {
  let previous = initial, since = start, changed = false;
  return (sample: Sample, now: number) => {
    if (sample.holds !== previous.holds || sample.key !== previous.key) {
      changed = true;
      since = now;
    }
    previous = sample;
    return sample.holds && (!requireChange || changed) && now - since >= sample.holdMs &&
      (changed || !initial.holds || now - start >= 1300);
  };
}

export type Conditions = { family?: string; letter?: string; value: ProbeDom["value"] };
export function applies(when: readonly When[] | undefined, ctx: Conditions): boolean {
  return !when || when.every(w => {
    if ("family" in w) return ctx.family === w.family;
    if ("letter" in w) return ctx.letter === w.letter;
    return w.in.includes(ctx.value(w.value));
  });
}

export function nextStep(steps: readonly Step[], from: number, direction: 1 | -1, ctx: Conditions) {
  for (let i = from + direction; i >= 0 && i < steps.length; i += direction) {
    if (applies(steps[i].when, ctx)) return i;
  }
  return -1;
}

export function wrongTurn(expected: string, place: string, enteredAt: number, now: number) {
  return !samePlace(expected, place) && now - enteredAt >= 4000;
}
