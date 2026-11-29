import { CASE_TABS, pageForPath } from "@/lib/assistant/registry/pages";
import { walkthroughById, type Stop } from "@/lib/assistant/registry/walkthroughs";
import { letterDeadlineState } from "@/lib/case/letter-state";
import type { CaseSnapshot } from "@/lib/case/types";
import { longDate } from "@/lib/client/format";
import type { T } from "@/lib/i18n/translate";
import { applies, nextStep, pageProbe, probeDone, stepClock, wrongTurn } from "./done";
import { isTargetId, readValue } from "./dom";
import { assistEventsSince, eventMatches } from "./events";
import { pointer, type Point } from "./pointer-store";
import { fillRoute, samePlace } from "./route-match";
import type { StepCardActions, StepCardView } from "./StepCard";
import { savedAnswer, walkthrough, WALK_TTL, type Run } from "./walkthrough-store";

type IO = {
  place(): string; push(route: string): void; snapshot(): CaseSnapshot | null; t: T;
  draw(view: StepCardView): void; notice(stop: Stop, view: StepCardView): void;
  progress(run: Run, steps: number): Promise<boolean>;
};
function placeLabel(route: string, t: T) {
  const tab = new URLSearchParams(route.split("?")[1]).get("tab");
  if (pageForPath(route) === "case" && CASE_TABS.some(x => x === tab)) return t(`target.case.tab.${tab}`);
  return t(`page.${pageForPath(route)}`);
}
const navigated = new WeakSet<Run>();

/** Each session owns one step's clock, pointer and controls. No timer is shared across steps. */
export function createStepSession(run: Run, io: IO) {
  const walk = walkthroughById(run.id)!;
  const steps = walk.steps, index = steps.findIndex(s => s.id === run.step), step = steps[index];
  const pattern = steps.slice(0, index + 1).findLast(s => s.route)?.route;
  const expected = pattern && fillRoute(pattern, run.params.id ? { id: run.params.id } : {});
  const base: StepCardView = { title: io.t(walk.titleKey), n: index + 1, total: steps.length, say: io.t(step.sayKey),
    canBack: index > 0, canSkip: !!run.params.id && index + 1 < steps.length && step.id !== "count",
    next: step.confirm ? "confirm" : step.done.kind === "manual" ? index + 1 === steps.length ? "done" : "next" : null,
    result: step.id === "result" && run.answer ? { due: longDate(run.answer.dueDate), rule: run.answer.rule } : null };
  let entered = Date.now(), owned: Point | null = null, pointed = false, alive = true, busy = false;
  let stop: Stop | undefined, error = "", lastDraw = "", hadPlace = false;
  const active = () => alive && walkthrough.get() === run;
  const ctx = () => {
    const snapshot = io.snapshot(), id = run.params.id;
    const doc = id && snapshot?.documents.find(d => d.id === id);
    return { family: doc ? doc.extractedFields.authorityFamily : undefined,
      letter: snapshot && id ? letterDeadlineState(snapshot, id).state : undefined, value: readValue };
  };
  const samples = () => pageProbe(assistEventsSince(run.since).filter(e =>
    (!e.place || samePlace(e.place, io.place())) && (!e.person || e.person === run.person)));
  const initial = samples();
  const prior = new Set(run.fresh ? initial.events : []);
  const clock = stepClock(entered, probeDone(step.done, io.place(), initial), run.fresh);
  function clearPoint() {
    if (owned) pointer.clear(owned);
    owned = null;
  }
  function show() {
    if (!active() || stop || !expected || !samePlace(expected, io.place()) || !isTargetId(step.target)) return;
    pointer.show({ target: step.target, step: true, captionKey: step.sayKey });
    owned = pointer.get();
    pointed = true;
  }
  function draw(patch: Partial<StepCardView>) {
    const view = { ...base, ...patch }, signature = JSON.stringify(view);
    if (signature !== lastDraw) { lastDraw = signature; io.draw(view); }
    return view;
  }
  function move(from: number, dir: 1 | -1, fresh = false, id?: string, answer?: Run["answer"]) {
    const next = nextStep(steps, from, dir, ctx());
    if (next >= 0 && active()) walkthrough.move({ step: steps[next].id, fresh, documentId: id, answer,
      navigate: !!steps[next].route });
  }
  function backToStep() {
    if (!expected || !active()) return;
    entered = Date.now();
    pointed = false;
    if (!samePlace(expected, io.place())) io.push(expected);
  }
  function tick() {
    if (!active()) return;
    const now = Date.now(), place = io.place();
    if (now - run.at >= WALK_TTL || !expected) return walkthrough.end();
    const here = samePlace(expected, place), snap = io.snapshot();
    if (!snap || busy) return;
    const id = run.params.id, doc = id && snap.documents.find(d => d.id === id);
    const state = id && letterDeadlineState(snap, id).state;
    const dom = samples();
    const saved = here && id && dom.events.findLast(e => eventMatches("saved:confirm_delivery", e));
    const parsed = saved ? savedAnswer.safeParse(saved.detail) : null;
    const answer = parsed?.success ? parsed.data : undefined;
    const reason = id && !doc ? "item_gone" : state === "not_a_letter" ? "not_a_letter" :
      state === "no_rule" || state === "letter_date_rule" ? "letter_no_rule" :
      state === "counted" && !answer && !run.answer ? "letter_counted" : null;
    stop = walk.stops.find(s => s.if === reason);

    const probe = probeDone(step.done, place, dom);
    if (run.navigate && !navigated.has(run)) {
      navigated.add(run);
      const alreadyOpened = !run.fresh && step.done.kind === "route" && probe.holds;
      if (!here && (!stop || stop.then === "point") && !alreadyOpened) backToStep();
    }
    if (stop && (stop.then !== "point" || here)) {
      clearPoint();
      const view = draw({ say: io.t(stop.sayKey), canSkip: false, canBack: stop.then === "back", next: null });
      if (stop.then !== "back") {
        if (isTargetId(stop.target)) pointer.show({ target: stop.target, captionKey: stop.sayKey });
        io.notice(stop, view);
        walkthrough.end();
      }
      return;
    }
    if (step.done.kind === "route" && probe.holds) {
      if (clock(probe, now)) move(index, 1, false, probe.params?.id);
      else draw({});
      return;
    }
    if (!here) {
      if (hadPlace) { clearPoint(); pointed = false; }
      hadPlace = false;
      const labels = { opened: placeLabel(place, io.t), expected: placeLabel(expected, io.t) };
      draw({ wrongTurn: wrongTurn(expected, place, entered, now) ? io.t("guide.wrong_turn", labels) : null });
      clock({ ...probe, holds: false }, now);
      return;
    }
    hadPlace = true;
    // A later control may have been used before the preceding 150 ms tick. Never synthesize a tap.
    for (let i = steps.length - 2; i > index; i--) {
      const later = steps[i];
      if (later.done.kind !== "event" || !applies(later.when, ctx())) continue;
      const name = later.done.name;
      if (dom.events.some(e => e.at >= run.at && !prior.has(e) && eventMatches(name, e))) {
        if (name !== "saved:confirm_delivery" || answer) return move(i, 1, false, id, answer);
      }
    }
    // A restored conditional step may arrive before its form mounts.
    if (step.when?.some(w => "value" in w && !readValue(w.value))) { draw({}); return; }
    if (!applies(step.when, ctx())) return move(index, 1);
    if (clock(probe, now) && (step.id !== "count" || answer)) return move(index, 1, false, id, answer);
    if (!pointed) show();
    draw({ say: error || base.say });
  }

  const actions: StepCardActions = {
    onShow: show, onTakeBack: backToStep,
    onBack() {
      if (!active() || busy) return;
      if (stop?.then === "back") walkthrough.move({ step: "open", navigate: true, fresh: true });
      else if (!stop) move(index, -1, true);
    },
    onSkip() {
      if (active() && !busy && !stop && base.canSkip && expected && samePlace(expected, io.place())) {
        move(index, 1, true);
      }
    },
    async onNext() {
      if (!active() || busy || stop || !base.next || !expected || !samePlace(expected, io.place())) return;
      if (base.next !== "done") return move(index, 1);
      busy = true;
      draw({ next: null, canBack: false });
      const ok = await io.progress(run, steps.length).catch(() => false);
      busy = false;
      if (!active()) return;
      if (ok) walkthrough.end();
      else { error = io.t("errOffline"); tick(); }
    },
    onEnd() { if (active()) walkthrough.end(); },
  };
  return { tick, actions, dispose() { alive = false; clearPoint(); } };
}
