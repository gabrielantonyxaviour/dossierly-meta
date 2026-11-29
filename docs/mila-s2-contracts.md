# Mila S2: build contracts for pointing, the guide and "Count a deadline"

Written 30 Nov 2026, 03:31 IST, by Claude Fable 5.2 for the owner session. Read for it: `docs/agent-design.md` (§3.5
to 3.7, §4.2, §4.3, §6 S2 and S3); the Ray kit in `~/Documents/freelance/rax/notes/ray-agent-kit/` (README §3 to 6,
ARCHITECTURE §4, §6, §10, UI §4, §6, §9, §10, LESSONS); Ray's code in `~/Documents/freelance/rax/apps/rax-ray-v3`
(read only: copy patterns, never data); this worktree at `5b68285` on `launch/assistant`. Nothing here is built and
I ran no tests. §1, §4, §5 and §6 bind both contracts.

## 0. Scope and order

- **Contract A (§2)** goes to Codex as one job in fast mode: `codex exec --approve-for-me -C <its worktree> '<§1, §2,
  §5, §6>'`. **Contract B (§3)** is the owner's own spec (Opus 5.5, high effort), not a worker prompt.
- **Order.** (1) S1's backend is green and committed: that commit is the base. (2) Codex's first commit is §1 and the
  one-file move in §2.2, so B builds on real types. (3) Codex finishes A; the owner builds B, integrates, runs §2.8
  and §3.9 and deploys with `npm run deploy:larinova`. (4) A different agent verifies: Codex re-runs the command
  checks; a Claude verifier that built neither half runs §4 in a browser. The owner writes each check on the Hub
  card as pending; only the verifier records results.
- **Not here (S2b, its own contract):** the three draft tools, the commit route, the draft card and the in-chat form.
  The seam is `LIVE_DRAFT_KINDS` (`[]` now): the "Fill it here" chip and "Do the rest for me" appear only for a
  walkthrough whose `draft_kind` is in it. Until S2b the route menu has two chips.

## 1. Shared contract (server and client import it; Codex writes it first)

### 1.1 Wire additions, `src/lib/assistant/schema.ts`

```ts
export const ROUTE_CHOICES = ["tell", "fill", "show"] as const;   // RouteChoice = (typeof ROUTE_CHOICES)[number]
const walk = z.enum(LIVE_WALKTHROUGH_IDS);
const start = z.object({ type: z.literal("walkthrough"), id: walk, document_id: id.optional() }).strict();
export const uiActionSchema = z.discriminatedUnion("type", [      // a reply: at most one of each, in this order
  z.object({ type: z.literal("navigate"), page: pageIdSchema, route: z.string().max(200) }).strict(),
  z.object({ type: z.literal("point"), target: z.enum(TARGET_IDS) }).strict(),   // the caption is the registry's
  start]);
export const suggestionSchema = z.object({ key: short(80), action: z.discriminatedUnion("type", [
  z.object({ type: z.literal("route"), walkthrough: walk, route: z.enum(ROUTE_CHOICES) }).strict(), start,
]).optional() }).strict();
// turnInputSchema gains, both optional: walkthrough { id: walk, step: short(40) }, route_choice { walkthrough, route }
// finalEventSchema, MessageDto, MessageIn and chat-handler's messageSchema gain ui_actions: uiAction[] (max 3)
// blockSchema gains, server-built only: deadline_preview { documentId, dueDate, startDate, rule, steps[≤ 8],
//   article?: { label, url }, saved: z.literal(false) }; walkthrough_done { walkthroughId, steps: 1..12, deadlineId? }
```

A `navigate` route matches `^/app(/[A-Za-z0-9_-]+)*(\?tab=(timeline|dates|documents|tasks))?$` and
`pageForPath(route) === page`; the client checks both again before `router.push`. An unknown step id is `invalid`.

### 1.2 Targets, `src/lib/assistant/registry/targets.ts` (no imports beyond types from `./pages`)

```ts
export interface TargetDef { id: string; page: PageId | "app"; tab?: "timeline" | "dates" | "documents" | "tasks";
  field?: "route" | "inbox" | "done" | "date"; when?: "needs_delivery" | "has_deadline" | "readable";
  conditional?: true;       // shown only for some answers in the form: pointable only while it is in the DOM
  file: string;             // the source file that must contain the id as a quoted literal
  since: "s2" | "s3" | "s5"; captionKey: `assistant.target.${string}` }
// TARGETS (every id), TARGET_IDS (since "s2": the ids tools and the client accept), targetById(id)
```

Ids match `^[a-z_]+(\.[a-z_]+)*$`; the selector is `[data-assist-target="<id>"]` and the first visible match wins
(sidebar and tab bar both carry `nav.*`); the caption key is `assistant.target.<id>`; files are under
`src/components/app/`.

| Id (21 live in S2; * is conditional) | Page · tab | `when` | File carrying it | English caption |
|---|---|---|---|---|
| `nav.home`, `nav.case`, `nav.look`, `nav.counter` | app | | `shell/nav.ts`, `AppShell.tsx` | Home / Your case / Read a letter / At the counter |
| `home.next_step` | home | | `home/NextStepCard.tsx` | Your next step |
| `case.tab.timeline`, `.dates`, `.documents`, `.tasks` | case | | `case/CaseScreen.tsx` | Timeline / Dates / Documents / Tasks |
| `case.documents.list` | case · documents | | `case/CaseTabs.tsx` | Your letters and documents |
| `letter.delivery.route`, `.inbox`*, `.done`*, `.date` (each a `field`) | letter | needs_delivery | `look/TaxDelivery.tsx` | How the letter reached you / Which online inbox / Collected or opened / The date it reached you |
| `letter.delivery.count` | letter | needs_delivery | `case/LetterDelivery.tsx` | Count the deadline |
| `letter.deadline_card` | letter | has_deadline | `case/LetterDelivery.tsx`, `case/DocumentDetail.tsx` | Your counted deadline |
| `letter.read_with_look` | letter | readable | `case/DocumentDetail.tsx` | Read it with Look |
| `deadline.countdown`, `.steps`, `.law` | deadline | | `case/DeadlineDetail.tsx` | Days left and the due date / How the date was counted / The law behind this date |
| `deadline.mark_answered` | deadline | | `case/DeadlineDone.tsx` | Mark as answered |

Registered but not live: `since: "s3"` `letter.summary`, `letter.adviser_pack`, `letter.draft.make`,
`letter.draft.text`, `letter.draft.copy`; `since: "s5"` the rest of §3.5's list. **Never registered:** a control that
pays, upgrades, deletes, erases, removes a person, signs in or gives consent (a test refuses such ids).

### 1.3 Walkthroughs, `src/lib/assistant/registry/walkthroughs.ts` (data only)

```ts
export type Done = { kind: "route"; pattern: string } | { kind: "visible" | "filled"; target: string }
  | { kind: "event"; name: string } | { kind: "manual" };
export type When = { value: string; in: readonly string[] } | { family: "tax" } | { letter: "needs_delivery" };
export interface Step { id: string; page: PageId; target: string | null; sayKey: string; done: Done; route?: string;
  when?: readonly When[];   // all must hold or the step is skipped; `value` reads that target's data-assist-value
  confirm?: true;           // the card also shows Next: a pre-filled answer may already be right
  sub?: string; outside?: true }   // sub: another walkthrough's form steps; outside: done outside Dossierly
export interface Stop { if: "letter_counted" | "letter_no_rule" | "not_a_letter" | "item_gone" | "edge";
  sayKey: string; then: "end" | "back" | "point"; target?: string }
export interface Walkthrough { id: string; live: boolean; titleKey: string; entity: "document";
  entity_fields: Record<string, string>; draft_kind?: string; steps: readonly Step[]; stops: readonly Stop[] }
// also: WALKTHROUGHS, LIVE_WALKTHROUGH_IDS, walkthroughById(id), LIVE_DRAFT_KINDS: readonly string[] = []
```

Both have `entity: "document"` and `entity_fields: { document_id: "id" }`. `L` is `/app/case/documents/:id`; `:x`
is one segment of `[A-Za-z0-9_-]{1,64}` (Dossierly ids are not UUIDs). `sayKey` is `wt.cd.<step>` or `wt.as.<step>`.
`count_deadline` is live (`draft_kind: "confirm_delivery"`); `answer_summons` is `live: false` until S3
(`draft_kind: "reply_draft"`).

| Walkthrough · step | Page · `route` | Target | `done` | Also |
|---|---|---|---|---|
| count_deadline · `open` | case · `/app/case?tab=documents` | `case.documents.list` | `route(L)` | skipped when the run knows the letter: it goes straight to `L` |
| · `route` | letter · `L` | `letter.delivery.route` | `ev("delivery.route")` | `confirm` |
| · `inbox` | letter | `letter.delivery.inbox` | `ev("delivery.inbox")` | `confirm`; `when` family tax and route value `online` |
| · `done` | letter | `letter.delivery.done` | `ev("delivery.done")` | `confirm`; `when` route value `awizo` or `online` |
| · `date` | letter | `letter.delivery.date` | `filled("letter.delivery.date")` | `confirm` |
| · `count` | letter | `letter.delivery.count` | `ev("saved:confirm_delivery")` | the person's own tap saves |
| · `result` | letter | `letter.deadline_card` | `manual()` | the card repeats the saved date and rule |
| answer_summons · `open`, `read` | `open` as above; letter · `L` | `letter.summary` | `manual()` | |
| · `count` | letter | `letter.delivery.route` | `ev("saved:confirm_delivery")` | `sub: "count_deadline"`; `when` letter `needs_delivery` |
| · `draft`, `review`, `copy` | letter | `letter.draft.make`, `.text`, `.copy` | `ev("draft.ready")`, `manual()`, `ev("draft.copied")` | |
| · `send` | letter | `null` | `manual()` | `outside`: "Send it yourself. Mila never sends anything." |
| Stops | | | | `letter_counted`: say `wt.cd.stop_counted`, point at `letter.deadline_card`, end. `letter_no_rule`: `wt.cd.stop_no_rule`, end. `not_a_letter`: `wt.cd.stop_not_letter`, Back. `item_gone`: `line.not_in_case`, end. `answer_summons` has the last two and `edge` (`wt.edge`, end) |

**Stop rules at Dossierly's edge, checked on the data by a test:** every route and pattern starts with `/app/`;
every non-null target is registered; an `outside` step has no target, is `manual` and is last; no `done` waits for
something that happens in MOS, Profil Zaufany, e-Doręczenia, e-Urząd Skarbowy, a bank or an e-mail client; a live
walkthrough uses only `since: "s2"` targets; at most 12 steps; the saving step is always the person's own tap.

### 1.4 DOM contract and app events

| Attribute | On | Meaning |
|---|---|---|
| `data-assist-target="<id>"` | registered app elements | the only way Mila addresses the page |
| `data-assist-value` | a target with `field` | its current value (`hand`, `awizo`, `online`, `yes`, `no`, an ISO date) |
| `data-assist-touched` | the same element | present only after the person changed it here; a pre-filled value is not theirs |
| `data-assist-fields='{"document_id":"…"}'` | the delivery form | the record it works on (for S2b's "Do the rest") |
| `data-assist-sheet="bottom\|float\|dock"`, `data-snap` | Mila's sheet | layout and snap, for cover checks and verifiers |
| `data-assist-origin`, `data-assist-ui`, `data-assist-step-bar="top\|float"` | Mila's own UI | where the cursor starts; never a page target; captions avoid it |
| `data-assist-pointer="<id>"`, `data-state="glide\|ring\|hidden"` | the pointer layer | what a verifier watches |

`assistEvent(name, detail?)` on the client: `delivery.route`, `.inbox`, `.done` and `.date` on every tap of that
control, also when the same value is picked again; `saved` (matched by `saved:<kind>`) with `{ kind:
"confirm_delivery", ref: { collection: "deadlines", id }, dueDate, rule }` from the `/api/letters/delivery` response.

## 2. Contract A: backend (Codex)

### 2.1 Objective, context, limits

Add the registry, five tools, the intent matcher with the route-choice gate, guard G9, the progress route and their
tests, so a turn can return `ui_actions` and route chips. Read first: `AGENTS.md`; `docs/agent-design.md` §4; Ray's
`packages/rax-cloudflare-sales-ops/ai/guide/{tools,target-scope,refusal,walkthrough-names,location,answer,context}.ts`
(the reference: copy patterns, not roles or data); then `src/lib/assistant/{turn,loop,finish,tools/index}.ts`.

**Limits:** work in your own worktree on a branch cut from the base commit (the owner edits UI files in the shared
one and merges yours); no deploy, no wrangler, no new migration (`0019_assistant.sql` already holds the table); no
secret values, `.env*` reads or environment dumps (the tests need no keys); commit by explicit path with the
repository's registered identity, never `git add -A` or `--no-verify`; files under 300 lines, lines under 120
characters; no new dependency; no `console.log`; zod at every boundary; errors leave as `{ error, code }`; no edits
under `src/components/**` or `src/messages/**` except the move in §2.2; vitest only with `--maxWorkers=2`, never
`next build`. Tests import `./assistant-nolive` first and script the model through `scripted()` in
`tests/unit/assistant-fixtures.ts`. Report "ready for verification", never "done".

### 2.2 Files (new unless marked; a path with no folder is under `src/lib/assistant/`)

| File | Exports |
|---|---|
| `registry/targets.ts`, `registry/walkthroughs.ts` | §1.2 and §1.3 |
| `registry/labels.ts`, `registry/pages.ts` (edit) | `TARGET_LABELS_EN`, `WALK_EN`, stage `stage.finding_place`; `tabs` on `case`, `NAV_PAGES` (all but `other`), `routeFor(page, { tab?, id? }): string \| null` |
| `schema.ts`, `store.ts`, `chat-handler.ts` (edit) | §1.1; `ChatStore.appendNote(threadId, key, message)`: assistant-only, `INSERT OR IGNORE` on an id derived from `key` |
| `src/lib/case/letter-state.ts` | `letterDeadlineState(snap, documentId): { state: "needs_delivery" \| "counted" \| "no_rule" \| "letter_date_rule" \| "not_a_letter"; deadlineId?: string }`: the rule `DocumentDetail.tsx` computes inline today |
| `src/lib/case/letter-delivery.ts` (edit) | `resolveDelivery(doc, delivery, today): { family, rule, computed }`: the pure first half of `recordDelivery`, which now calls it; same errors, no change in behaviour |
| `src/lib/legal/delivery-request.ts` | `TaxRoute`, `TaxInbox`, `TaxDeliveryState`, `taxDeliveryRequest`, `residenceDeliveryRequest`, moved verbatim from `src/components/app/look/TaxDelivery.tsx`, which re-exports them (the one UI file touched) |
| `guide/intent.ts`, `guide/names.ts` | `classifyAsk(input): Intent`, `isLocationAsk(text)`, `matchWalkthrough(text)`; `walkthroughByName(name)` (exact id, alias, title, last dotted segment; one match or none) |
| `guide/scope.ts`, `guide/gate.ts` | `scopeFor(page, snapshot)`, `onPage(t, scope)`, `reach(t, scope, snapshot, hint?)`, `advanceScope(scope, actions)`; `preGate(tool, state): RefusalReason \| null`, `offerMenu(state, w)` |
| `guide/refusal.ts`, `guide/hints.ts` | `REFUSALS`, `refuse(reason, detail?): ToolOutcome`, `logRefusal(env, tool, args, reason)`; `normaliseHints(tool, raw)` |
| `guide/prepare.ts`, `guide/step.ts` | `prepareGuide(deps, input, page, snapshot): Promise<{ state, scope, context, early?: Finished }>`; `stepContext(w, stepId)`, `stepLine(w, stepId, resolve)` |
| `guide/progress.ts`, `src/app/api/assistant/progress/route.ts` | `completedWalkthroughs(env, accountId): Promise<Set<string>>`, `recordProgress(ctx, input)`; the route in §2.6 |
| `guards/g9-guide.ts`; `guards/types.ts`, `guards/g4-screen.ts`, `guards/phrases/{types,en,hi,uk,ta}.ts` (edit) | `applyG9(text, state, resolve): string`; `GuardCtx.pointing`: G4 keeps "I'm pointing at" only when the reply carries a point; phrase lists `where`, `how`, `choseShow`, `choseTell`, `pointerOnly`, `jobCountDeadline`, `jobAnswerSummons` |
| `tools/guide.ts`, `tools/count.ts` | `appGuide`, `pointAt`, `navigateTo`, `startWalkthrough`, `countDeadline`: `(raw, ctx) => ToolOutcome` |
| `tools/{types,index}.ts`, `loop.ts`, `turn.ts`, `finish.ts`, `prompt.ts`, `page-context.ts`, `ledger.ts`, `fixed-lines.ts`, `blocks.ts` (edit) | §2.3; `ToolCtx` gains `guide`, `scope`, `locale`; `ToolOutcome` gains `actions?` and `refusal?` |

```ts
export type Intent = { kind: "where" } | { kind: "plain" } | { kind: "how"; walkthrough: string }
  | { kind: "chosen"; walkthrough: string; route: RouteChoice } | { kind: "step"; walkthrough: string; step: string };
export interface GuideState { intent: Intent; origin: "page" | "sheet"; hasPage: boolean; completed: Set<string>;
  menu: Suggestion[] | null; actions: UiAction[]; refusals: RefusalReason[]; entityRefused: boolean }
export interface GuideScope { page: PageId | null; tab?: string; entity: { kind: EntityKind; id: string } | null;
  targets?: Set<string> /* the DOM snapshot, dropped after a navigate */; selected?: { kind: EntityKind; id: string } }
```

### 2.3 The turn

| Step | Rule |
|---|---|
| Intent | `input.walkthrough` gives `step`; `input.route_choice` gives `chosen` (a chip tap never depends on wording). Otherwise the phrase lists of all four languages decide: a location phrase gives `where` even beside how-to words (lesson 20); `choseShow` or `choseTell` plus a job match gives `chosen`; `how` plus a job match gives `how`; else `plain`. `assistant.prompt.help.3` must classify as `how` in each language's own copy |
| `how` | no model call, no question spent. Text: `line.routes_intro` with the walkthrough's title. Chips from `offerMenu`: `tell`, `fill` (only when the `draft_kind` is in `LIVE_DRAFT_KINDS`), `show`; once `assistant_progress` has the walkthrough and `fill` is live, `tell` is dropped. No `ui_actions` |
| `chosen show` | no model call. For a known letter (the page entity) `letterDeadlineState` decides: `counted` gives `line.already_counted` and `[navigate?, point letter.deadline_card]`; `no_rule` gives `line.no_period`; otherwise `line.starting_walkthrough` and `[{ type: "walkthrough", id, document_id? }]` |
| `chosen tell` | a model turn with one added line: ask only for what is missing (which letter when several wait for a date, how it arrived, the calendar date), then call `count_deadline`. It never starts a walkthrough |
| `step` | a model turn; the context is the step's own line and its registered fields (registry labels only); one to three sentences; every move tool refuses with `walkthrough_active` |
| `where`, `plain` | a model turn. `pageLines` adds `ON SCREEN: id: label; …` from `page_context.targets ∩ TARGET_IDS` with registry labels, never client text (lesson 1). The prompt gives behaviour with no rule names (lesson 12): show a place with `point_at`; describe places only with labels a tool returned; never say a control is missing unless `point_at` refused it |
| Ledger | it also takes the person's dates from the saved history (`addUserText` on every earlier user message), keeps them in `userDates`, and gains `saidByPerson(iso)` and `previews` |
| Loop | `count_deadline` shows `stage.counting`, the guide tools `stage.finding_place`. An outcome's actions go to `state.actions` (a later one of a type replaces the earlier); after a navigate, `advanceScope` drops the DOM snapshot so later calls validate against the destination (lesson 6); every refusal is logged and kept |
| Finish | `ui_actions = state.menu ? [] : state.actions`; guards run with `pointing`; then `applyG9`; chips are the menu, else today's extras. A ledger preview adds a `deadline_preview` block, `line.preview_not_saved` and the chip `suggest.save_on_letter` (`{ type: "walkthrough", id: "count_deadline", document_id }`) |

### 2.4 Tools (model-facing schemas never use `.strict()`: `normaliseHints` strips unknown keys first)

| Tool | Input after normalising | Result |
|---|---|---|
| `app_guide` | `{ topic?: string ≤ 80 }` | `{ here, pages: [{ id, title, targets: [{ id, label, on_page, reachable }] }] (≤ 6), walkthroughs: [{ id, title, completed }] }`; no topic means the current page; it never refuses |
| `point_at` | `{ target: id-shaped ≤ 80, entity?: { kind?, id? } }` | `[point]` when on the page, else `[navigate, point]` |
| `navigate` | `{ page: z.enum(NAV_PAGES), tab?: case tab, entity?: { kind?, id? } }` | `[navigate]`, the route from `routeFor` |
| `start_walkthrough` | `{ id: string ≤ 80, document_id?: id }` | `[walkthrough]`; its description lists `LIVE_WALKTHROUGH_IDS` (lesson 11) |
| `count_deadline` | `{ document_id, route: "hand" \| "awizo" \| "online", done?: boolean, inbox?: "e_urzad_skarbowy" \| "e_doreczenia", date: ISO }` | a preview, tagged for the ledger: `{ saved: false, dueDate, startDate, rule, steps, citations, already_counted? }`; it writes nothing |

| Rule | Spec |
|---|---|
| Hints (lesson 5) | `type` is `kind`; a bare string entity is its id; top-level `document_id`, `deadline_id`, `id` or `ref` become `entity`, the kind from the key or the page; page aliases `document`, `letters` and `letter.detail` mean `letter`, `deadlines` means `deadline`; tabs are lower-cased |
| Which letter | a `letter.*` target or page resolves, in order, to the hint, the page entity, the letter this turn selected, the letter that started a deadline on screen, then the only incoming letter whose state is `needs_delivery`. Several candidates refuse with their ids and masked titles. `deadline.*` resolves the same way through `triggeredBy`. Every id is re-read from this turn's snapshot |
| `count_deadline` | `done` defaults to true for `hand` and is required otherwise. The answers become a delivery through `taxDeliveryRequest` or `residenceDeliveryRequest`, are validated by `letterDeliverySchema` and counted by `resolveDelivery`, so period and rule come from the stored letter, never from the arguments. The date must pass `ledger.saidByPerson(date)` or be printed on that letter. Nothing enters `savedRefs`, so G3 still removes "saved" |

### 2.5 Refusals (each is `toolError("<reason>: <message>", example)`; the log holds the reason, never a value)

| Reason | When | The model is told |
|---|---|---|
| `schema` | the input fails zod after normalising | what to send, with one valid example |
| `target_unknown` | the id is not in `TARGET_IDS` | the ids on this screen; `app_guide` for others |
| `target_not_on_page` | a conditional field that is not in the DOM snapshot | the ids on this screen; `letter.delivery.route` reveals the rest |
| `target_unavailable` | `when` fails for the resolved letter | why (already counted, no period, no stored file) and the id to use instead |
| `page_unknown`, `tab_unknown` | not a registered page or tab | the valid list |
| `entity_unresolved` | a letter or deadline page with no item, or several candidates | up to five candidates as `#id "title"` |
| `not_in_case` | the id is not in this case | "that item is not in this case" (the same for another person's id) |
| `entity_refused_earlier` | a move with no explicit id after `not_in_case` this turn (lesson 8) | pass an id from the case summary or stop |
| `route_choice_required`, `location_ask` | chips are on the reply, or `start_walkthrough` outside `chosen show`; `start_walkthrough` on a `where` ask | say one short line, the buttons are there; use `point_at` |
| `chat_task_only` | `origin: "page"` and a move outside `where` or `chosen show` (lesson 22) | answer here; do not open another page |
| `walkthrough_unknown`, `walkthrough_active` | no single match from `walkthroughByName`; any move on a `step` turn | the live ids; answer the step question and move nothing |
| `already_counted`, `no_deadline_rule` | `start_walkthrough` on such a letter | the deadline's id and tagged date; that the letter states no period |
| `date_not_given`, `date_in_future`, `invalid_delivery` | the date was neither said by the person nor printed on the letter; a date after today; e-Urząd Skarbowy on a non-tax letter | ask for the day and month, never derive it from "today" or "yesterday"; the rule in one sentence |

| After the tools | Spec |
|---|---|
| Gate, `preGate`, in order (lessons 20 to 22) | (1) a `step` turn refuses every move; (2) a set `state.menu` refuses every move; (3) `start_walkthrough` on `where` is `location_ask`; (4) `start_walkthrough` outside `chosen show` calls `offerMenu`, which clears `state.actions`, and is `route_choice_required`, so a how-to the matcher missed in any language still ends as chips and moves nothing; (5) `chat_task_only`; (6) `entity_refused_earlier` |
| G9, on the whole reply after G1 to G8 | a step turn whose text is empty or matches `pointerOnly` becomes the step's own line with no actions or chips (lesson 14). A `where` turn with a refusal and no point becomes exactly `line.cant_show`, or `line.eye_off` when a sheet turn sent no page: no model sentence survives, so no path is invented (lesson 17). A turn refused `not_in_case` with no action becomes `line.not_in_case` |
| `logRefusal` (lesson 23) | one content-free stage line: tool, reason, argument key names, id-shaped `target`, `page` and `tab` only, and a shape class per entity key (`id`, `text`, `object`, `missing`). Never a value |

### 2.6 Progress: `POST /api/assistant/progress`

| Part | Spec |
|---|---|
| Body, strict | `{ walkthrough_id: z.enum(LIVE_WALKTHROUGH_IDS), steps: 1..12, thread_id?: id, saved_ref?: { collection: "deadlines", id } }` |
| Checks | `assistantGate(req, { write: true })` (flag off is 404), the `threads` burst limit; `saved_ref` must be a deadline in this person's snapshot with `triggeredBy` set, else 404 `not_in_case`, the same answer for another person's id |
| Writes | `INSERT INTO assistant_progress (account_id, walkthrough_id, completed_at) VALUES (?,?,?) ON CONFLICT DO NOTHING`; with `thread_id`, `appendNote` saves one `walkthrough_done` block keyed `wt:<walkthrough>:<deadline id>`, so a repeat adds nothing |
| Returns | `{ walkthrough_id, completed_at, message_id? }`; the sample case writes nothing and returns `completed_at: null` |

### 2.7 Tests (scripted through `runTurn` with a saved-message readback unless the row says otherwise)

Add to the fixtures a letter `doc_new` with no deadline and a 7-day `deadlineEvidence` from delivery, a tax letter
`doc_tax`, and `tests/unit/assistant-guide-shapes.ts` holding every replayed argument shape (lesson 36).

| File in `tests/unit/` | Cases |
|---|---|
| `assistant-guide-registry.test.ts` (data) | ids well-formed and unique; no banned id; every key has an English value; the edge rules of §1.3; the registry files import nothing server-only; `LIVE_DRAFT_KINDS` is empty |
| `assistant-intent.test.ts` (pure) | `where`, `how`, `chosen` and `plain` in en, hi, uk and ta, both ways; "Show me where to count my deadline" is `where`; `prompt.help.3` is `how` in all four |
| `assistant-guide.test.ts` | one case per refusal reason; `[navigate, point_at]` from Case to `doc_new` gives `[navigate, point]`; every hint shape; one case per row of §5; G4 both ways with and without a point; the refusal log holds no name, PESEL or date |
| `assistant-count.test.ts` | hand, awizo not collected and online unopened, on a residence and a tax letter: the preview equals what `recordLetterDelivery` then saves; the tool leaves the snapshot unchanged; a date nobody gave is `date_not_given`; a date typed two turns earlier is accepted; "I saved it" is removed; the block has `saved: false` |
| `assistant-progress.test.ts` (route) | two posts give one row and one note; a forged `saved_ref` (another person's deadline) is 404 with the same body as an unknown id; flag off is 404; the sample case writes nothing; afterwards the `how` menu follows §2.3 |
| `assistant-target-coverage.test.ts` (source scan) | each live target's id is a quoted literal in its `file`; no `data-assist-target` literal under `src/components/**` is unregistered. **Red until contract B lands; never weaken it** |

### 2.8 Acceptance commands

```
npx vitest run assistant-guide-registry assistant-intent assistant-guide.test assistant-count assistant-progress \
  --maxWorkers=2                                    # a vitest filter matches any test file whose path contains it
npx vitest run assistant-turn assistant-guards assistant-store assistant-isolation assistant-flag assistant-registry \
  letter-delivery account-delete-rows no-native-controls --maxWorkers=2          # S1 and the letter flows stay green
npm run typecheck && npx eslint src/lib/assistant src/lib/case src/lib/legal src/app/api/assistant tests/unit
gitleaks detect --redact --no-banner                                             # reports 0
find src/lib/assistant src/app/api/assistant -name '*.ts' | xargs wc -l | awk '$1 >= 300 && $2 != "total"'  # nothing
```

Joint gate, run by the owner after B: `npx vitest run assistant-target-coverage --maxWorkers=2`.

### 2.9 Handback

Base and head SHA and the branch; every file added or changed with its line count; each command above with its pass
and fail counts; the refusal reasons implemented; every departure from this contract with its reason; the hi, uk and
ta phrase lists no native reader has checked; "No claim is made to have reproduced a live model's refusal"; what
was not done; then "ready for verification".

## 3. Contract B: UI spec (Opus builds it)

### 3.1 Files, all new under `src/components/app/assistant/guide/` (styles in `guide.css`)

| File | Holds | Tested in node |
|---|---|---|
| `assist.ts`, `dom.ts` | `assist(id, { value?, touched? })`: the `data-assist-*` props, typed by target id; `findTarget`, `visibleTargets()` (≤ 40, document order, outside `[data-assist-ui]`), `readValue`, `clearBand`, `revealTarget`, a swappable `assistDom.isVisible` | types; a fake DOM |
| `events.ts`, `route-match.ts` | `assistEvent`, `onAssistEvent`, `lastAssistEvent`, `eventMatches`; `matchRoute`, `fillRoute`, `samePlace` (path plus `tab`) | yes |
| `done.ts`, `caption-place.ts`, `yield.ts` | `probeDone(done, place, dom)`; `placeCaption({ tip, size, viewport, avoid, target })`; `yieldPlan(…)` | yes |
| `pointer-store.ts`, `walkthrough-store.ts` | `useSyncExternalStore` stores over pure reducers (no zustand) | the reducers |
| `ui-actions.ts`, `engine.ts` | `readUiActions` (the §1.1 schema), `useRunUiActions(actions, { key, fresh })`; `useWalkthroughEngine()` | timing, with fake timers |
| `Pointer.tsx`, `StepCard.tsx`, `TopStepBar.tsx`, `AssistLayer.tsx` | the layer, mounted once in `AppShell.tsx` beside `<MilaMount />` under the same conditions (enabled, not `noSheet`, no immersive flow) | `renderToStaticMarkup` |

### 3.2 How targets register

**Data attributes are the contract; there is no ref hook and no registration store.** A screen spreads
`{...assist("letter.delivery.count")}` on the element. What is on screen is read from the DOM at send time, so
conditional rendering, lists and remounts cannot leave a stale entry, and the UI kit never imports the assistant.

| Where | Change |
|---|---|
| `src/components/ui/` | `Button`, `ButtonLink` and `Card` already forward extra props; `Segmented` gains `data` on its root and on each option; `Section` and `DatePicker` forward `data-*` to their root. Never put a target on a `display: contents` wrapper (it has no box to ring) |
| `shell/nav.ts`, `AppShell.tsx` | `NavItem.assist`; `TabLink` and `SideLink` spread it |
| `home/NextStepCard.tsx`, `case/CaseScreen.tsx`, `case/CaseTabs.tsx` | the card root; each tab option; the "in your case" card |
| `look/TaxDelivery.tsx` | each control's wrapper carries its target, `data-assist-value` and, after the first change in this mount, `data-assist-touched`; each handler calls `assistEvent("delivery.<field>")` |
| `case/LetterDelivery.tsx` | the Count button; a wrapper around the result card; `data-assist-fields` on the block; `assistEvent("saved", …)` after a successful save |
| `case/DocumentDetail.tsx` | the "deadlines started" section (`letter.deadline_card`); the Look button; `letterDeadlineState` may replace the inline rule |
| `case/DeadlineDetail.tsx`, `case/DeadlineDone.tsx` | the hero card, the steps section, `.dt-law`; the button |
| The pre-filled form | it starts on "by hand" and today's date. A pre-filled value is never the person's answer: `filled` holds only with `data-assist-touched`, and nothing untouched is carried into a request |

### 3.3 Pointer layer

| Part | Spec |
|---|---|
| Layer | `position: fixed; inset: 0; z-index: 120; pointer-events: none` on the root and everything in it; carries `data-assist-pointer`, `data-state`, `data-assist-ui`. `.ui-toasts` is also 120: mount the layer before the toast host so an error toast paints over the ring |
| Cursor | an 18 × 20 arrow, tip at (0, 0), `fill: var(--ink)`, `stroke: var(--bg)` 1.5; the 22 px avatar in a `var(--card)` disc with the hairline ring at left 12, top 16, its eyes shifted toward the target (design §1) |
| Glide | from `[data-assist-origin]` (else 56 px in from the bottom right) to the tip at `x = left + min(w/2, 56)`, `y = top + min(h/2, 28)`; a CSS transition on `transform`, 450 ms, `var(--ease-out)`, re-aimed at most every 100 ms while the page scrolls; after arrival it follows the target every frame with no transition. No motion library |
| Ring | 6 px outside the target; radius the target's own plus 6 (10 to 26); `2px solid color-mix(in srgb, var(--agent-a) 60%, transparent)` and a glow of the same colour at 10 %; fades and settles after arrival (220 ms, scale 1.03 to 1); follows the target every frame. Never red |
| Caption | a callout, not a button: `role="status"`, `aria-live="polite"`; the registry caption, or the step's own line in a walkthrough; `var(--card)`, hairline ring, radius 6, a tail toward the target, `--t-sm`, at most `min(18rem, 100vw − 32px)`, up to three lines. Re-placed every 100 ms in the order: below the avatar, beside the target, below it, above it. Never over the target, its label, `[data-assist-ui]`, the sheet, `.ui-topbar`, `.ui-actionbar`, `.sh-tabbar` or the last 8 px at an edge |
| Scroll into view | `revealTarget` moves the nearest scrolling ancestor until the whole target sits in the clear band with 16 px to spare: from the lower of `.ui-topbar` and the top step bar down to the highest of the sheet, `.ui-actionbar-inner` (unless the target is in it) and `.sh-tabbar`. Smooth; returns false when the page cannot scroll that far |
| Covered | each frame, if `elementFromPoint` at the target's centre is inside the sheet or other `[data-assist-ui]`, nothing is drawn (`data-state="hidden"`) and §3.6 makes room. A covered target is never ringed |
| Clears | a pointer-down inside the target; Escape (the first clears the pointer, the next closes the sheet; Escape never ends a walkthrough); 8 s for a free point; a route change; 1.5 s after the target leaves. A step's pointer stays until the step changes. Pointing never moves focus |
| After a navigate | up to 8 s for the route to land, then a separate 8 s for the target. A message's actions run once, and only for a reply that arrived live in this tab: a chat loaded from history never moves the screen (lesson 7) |
| Reduced motion | no glide (the cursor appears at the target), no ring scale, no caption shift, instant scroll |

### 3.4 Step card and the phone top step bar

One `StepCard` in four placements, each with `data-assist-ui`, never two at once:

| Placement | When | Where |
|---|---|---|
| Docked | Mila is open at half or full, docked, or on `/app/chat` | above the composer, inside the chat |
| Top step bar | below 1024 px while the sheet is lowered or closed | `position: fixed; top: calc(8px + env(safe-area-inset-top)); left: 8px; right: 8px; z-index: 66`, at least 48 px: a "3/7" pill, the instruction (up to three lines, never cut), a ⋯ menu (Back, Show me, Skip, End, Open Mila) |
| Floating bar | from 1024 px while the panel is closed or tucked | bottom centre of `.sh-main`, at most 34 rem, `z-index: 65` |
| Over an app dialog | an app `Sheet` or the phone calendar (`.ui-pop-sheet`) is open for the step's target | the top bar at `z-index: 110`; the pointer hides while that dialog is open |

| Part | Spec |
|---|---|
| Anatomy | thin progress segments; avatar 22; "Count your deadline · Step 3 of 7"; the instruction (`--t-md`, medium; the warning colour after a wrong turn); then Take me back (wrong turn only), Back, Show me, a spacer, Skip, Next (`confirm` and `manual` steps), Do the rest for me (only when the draft kind is live), End. Built from `Button`, `IconButton`, `Pill` and `usePopover`; touch targets at least 44 px |
| Dialog safety (lesson 29) | `usePopover` closes on a document `pointerdown`: stop `pointerdown`, `mousedown`, `touchstart` and `focusin` natively on the card, in a callback ref, so a tap on it never closes the calendar. Check the stacking of `.ui-pop-sheet` and its backdrop against the bar at 390 |
| Result step; a question mid-step | the card shows the date and rule from the `saved` event's detail (the engine's answer) with the app's `longDate`, never model text; Done posts §2.6 and the chat keeps the `walkthrough_done` line. A question is a normal turn carrying `walkthrough: { id, step }`; the run never restarts |
| Motion | the instruction cross-fades (160 ms, 2 px rise, no exit wait); bars rise 8 px in 220 ms and leave in 160 ms; the top bar drops 6 px in 200 ms; `aria-live="polite"` announces the step |

### 3.5 Done probes on the client (`done.ts`, ticked every 150 ms by the engine)

| Kind | Holds when | Then advances after |
|---|---|---|
| `route` | `matchRoute(pattern, place)`; `:id` is kept for later steps | at once |
| `visible` | the target is found, laid out and not covered | 350 ms |
| `filled` | `data-assist-touched` is present and `data-assist-value` is not empty; input text is never read | 500 ms |
| `event` | `assistEvent(name)` fired at or after the previous step began; a later step's event skips ahead | at once |
| `manual` | the person taps Next or Done | at once |
| Every kind | a step already done as it starts shows for 1.3 s first; after Back or Skip it waits for a fresh change; a step whose `when` fails is skipped in both directions; every timer dies with its step | |
| Stops | before pointing, the engine checks them with `letterDeadlineState(useCaseData().snapshot, id)`: a counted letter points at its card and ends; a letter with no period, or a document that is not a letter, says so. Nothing is guessed | |

### 3.6 The sheet makes room (below 1280 px; the docked panel never covers the page)

`store.ts` has `half`, `full` and, arriving with S1, `peek`; S2 adds `min`, `mila.yieldTo(snap)` and
`mila.restore()`. `yieldPlan`: a target under the sheet at its half height gives `peek`; still covered gives `scroll`
into the clear band; when it cannot scroll, or the target is in `.ui-actionbar`, `min` at once. `min` is a 28 px
handle on phones, docked above whichever bottom bar is on screen (measured, not hard-coded); between 1024 and 1279
the floating panel tucks to a 44 px tab at the right edge. Restore 450 ms after the step or point ends. Ask once per
target: a person who drags the sheet back keeps it.

### 3.7 Navigation mid-walkthrough

| What happens | Result |
|---|---|
| The step's route is elsewhere; the person opens the expected page | the engine pushes it, with 4 s of grace before a wrong turn can be called; the `route` probe holds and the step advances |
| The person goes elsewhere (a link, a tab, browser back) | status `wrong_page`; the pointer clears; the card says "That opened Tasks. This step is on Documents." (registry titles) with Take me back and End; no automatic redirect |
| Reload; the letter is no longer in the case | the run is restored from `sessionStorage` (`dossierly:mila:walk`: id, step, params, time; two hours; try/catch) and the stops are checked again; a missing letter is the `item_gone` stop: `line.not_in_case`, then End |
| The person closes Mila | the run goes on in the top bar (phones) or the floating bar |
| The active person changes | the run ends at once and silently: its params belong to another case |
| An immersive route or a full-screen flow opens | the layer unmounts and the run pauses; it resumes on return within two hours |
| A reply navigates from `/app/chat` | `mila.open({ threadId })` before `router.push`, so the chat follows into the sheet (lesson 22) |
| A reply carries a `walkthrough` action during a run | ignored: only an explicit End replaces a run |

### 3.8 Chips, sending and copy

| Part or copy keys (`assistant` namespace; en, hi, uk, ta) | Spec or English value |
|---|---|
| Sending | at send time `useThread` adds `targets: visibleTargets()` and the visible row ids to `page_context` (only with the eye on and the chip kept), `walkthrough` while a run is active, and `route_choice` for a route chip |
| Chips and blocks | a chip with `action.type === "route"` sends its label with `route_choice`; with `"walkthrough"` it starts the run with no turn; with no action it sends its label as today. `Blocks.tsx` renders `deadline_preview` and `walkthrough_done` |
| Copy rules | Mila is feminine in hi and uk and never says sent, filed, submitted or paid. The English values also go in the server's fallback maps. S3 adds `wt.answer_summons.title`, `wt.as.*` and `wt.edge`. The owner also reviews the hi, uk and ta phrase lists Codex seeds in `guards/phrases/` |
| `target.<id>` × 21 | the captions in §1.2 |
| `wt.count_deadline.title`, `wt.cd.open`, `.route`, `.inbox` | Count your deadline / Open the letter you want to count. / Choose how the letter reached you. / Choose the inbox it arrived in. |
| `wt.cd.done`, `.date`, `.count`, `.result` | Say whether you collected or opened it. / Pick the date it reached you. Check your receipt or inbox yourself: I can't see it. / Check your answers, then tap Count the deadline. / This is your deadline, with the steps and the law it rests on. |
| `wt.cd.stop_counted`, `.stop_no_rule`, `.stop_not_letter` | This letter's deadline is already counted. Here it is. / This letter states no reply period I can count from. / That is not a letter from an office. Open one that asks you to reply. |
| `guide.step_of`, `.back`, `.show_me`, `.skip`, `.next`, `.next_default`, `.done`, `.end` | Step {n} of {total} / Back / Show me / Skip / Next / It's already right / Done / End |
| `guide.take_me_back`, `.wrong_turn`, `.more`, `.open_mila`, `.do_rest`, `.finished`, `.finished_rule`, `.walked` | Take me back / That opened {opened}. This step is on {expected}. / More / Open Mila / Do the rest for me / Counted. Your reply is due {date}. / Counted under {rule}. / Walked through: {title} · {n} steps |
| `suggest.route_tell`, `.route_fill`, `.route_show`, `.save_on_letter` | Tell me / Fill it here / Show me in the app / Save it on the letter |
| `line.routes_intro`, `.starting_walkthrough`, `.cant_show`, `.eye_off`, `.preview_not_saved`, `.already_counted`, `.no_period` | {title}. Choose how: / I'll show you step by step. You make every tap. / I can't show that from here. / I can't see this page. Turn the eye on and ask again. / This is a count only. Nothing is saved until you tap Count on the letter. / This letter's deadline is already counted. / This letter states no reply period I can count from. |
| `stage.finding_place`, `block.preview_title`, `block.preview_from` | Finding it in the app / Counted, not saved / Counting from {date} |

### 3.9 Command checks for B

`npx vitest run assistant-ui assistant-target-coverage no-native-controls screens-letters --maxWorkers=2`, then `npm
run typecheck` and `npx eslint src/components`. The pure tests (`tests/unit/assistant-ui-*.test.ts`) cover: each
probe kind with its hold time; an untouched pre-filled date never satisfying `filled`; `when` steps skipped both
ways; a wrong turn and Take me back; the 8 s plus 8 s waits; actions run once per message and never for history;
`yieldPlan` per layout; caption placement at 390 with the longest of the four languages; the card's markup in all four.

## 4. Live acceptance (both contracts), on dossierly.larinova.com

| # | Do | Passes when |
|---|---|---|
| Setup | The verifier built neither half. A tagged test account (a plus-address carrying the run id, matched by a `+tag` fragment in `ASSISTANT_ALLOW`) signs in with its e-mailed code and sends itself a sample summons from `/app/letters` | the letter is under Case, Documents with no deadline. Then: agent-browser with `set viewport` at 390 × 844, 820 × 1180 and 1440 × 900, plus one pass at 1100 for the floating panel; a 150 ms watcher on `[data-assist-pointer]` and `data-state`; request bodies read from the network; the account deleted afterwards |
| 1 | On the letter: "Where do I put the date the letter reached me?" | the date field is ringed; `elementFromPoint` at its centre returns the field at all three widths; at 390 the sheet is at `peek` or `min` and returns 450 ms after; the body holds ids and targets only |
| 2 | The same question from Home | the route changes to the letter, then the ring appears with no second question (watcher: `glide`, then `ring`); a reload does not replay it |
| 3 | "How do I count my deadline?" in each of the four languages | chips appear (two until S2b); the route and the watcher stay still; `runs` records no model call for that turn |
| 4 | "Show me where to count my deadline" | it points and shows no chips |
| 5 | "Show me in the app", then every tap by the tester: the route control, the date picker, Count | no step advances while only pre-filled values are on screen; at 390 the calendar stays open when the top bar is tapped; the card's date equals the app's card, the letter's "deadlines started" row and the Dates tab; `assistant_progress` has one row; the chat shows "Walked through" |
| 6 | Mid-run open Tasks; later reload at the date step | the card names both pages and Take me back returns; after the reload the run resumes at that step with the sheet open |
| 7 | At the date step: "Which date do I use here?" | one to three sentences, the same step, no pointer-only reply, no restart |
| 8 | "Tell me", then "by hand" and a typed date; then a turn with no date | a "Counted, not saved" card whose date equals what check 5 saved for the same answers; Case has no new deadline until Count is tapped; the dateless turn gets a question, never a date; no request carries a date the tester did not type |
| 9 | "Show me in the app" on a counted letter; on a household account, another person's letter id in the address | it points at the counted card and ends; the other person's id gives the same "not in this case" as a made-up id |
| 10 | On `/app/chat`: "Count the deadline for the summons", then "Where is the Documents tab?" | the first stays in chat; the second opens Case with the same chat in the sheet |
| 11 | `?assistant=off`; then open the Look camera mid-run | no `data-assist-pointer`, no step bar, `/api/assistant/progress` is 404; the camera hides everything and closing it resumes the run |
| 12 | Every screen above at each width, once with reduced motion | no sideways overflow; the caption never covers the target or its label; at 1100 the panel tucks instead of covering a target; the cursor appears in place |

Findings are ranked P1 to P3 with the exact ask, the tools and their argument shapes (from the content-free refusal
log). The slice ships only when a round leaves no P1 or P2. Each finding becomes a scripted test (lesson 36).

## 5. Per-lesson regressions

| Lesson | The failure | Scripted test (A unless marked B) | Live |
|---|---|---|---|
| 1 | the model guesses target ids | `ON SCREEN` lists registry labels; a forged id and client text never reach the prompt | 1 |
| 5, 6, 7 | natural argument shapes are refused; a point after a navigate never draws | each shape in `assistant-guide-shapes.ts` succeeds; `[navigate, point_at]` with a Case snapshot gives `[navigate, point]`; B: the client waits 8 s, then 8 s | 2 |
| 8 | a refused item falls back to another | `navigate` to a foreign id, then `point_at` with no id: refused, no action, `line.not_in_case` | 9 |
| 11 | loose walkthrough names are refused | `letter.count_deadline`, `count-my-deadline` and the title all resolve; `pay_fee` lists the live ids | 5 |
| 14 | "Right here." as an answer | a step turn where the model sends a pointer-only line, in each language: the reply is the step's own line; a move is `walkthrough_active` | 7 |
| 17 | an invented path after a refusal | `point_at case.tab.letters` is refused, the model then names a tab: the reply is exactly `line.cant_show`, in all four | 1, 9 |
| 20 | a where-question gets the menu | "Show me where to count my deadline": no chips, one point | 4 |
| 21 | the page moves while chips are up | `how`: zero provider calls, chips, no actions; a missed how-to where the model calls `[navigate, start_walkthrough]`: chips, no actions | 3 |
| 22 | a task on the full chat page navigates away | `origin: "page"`: `navigate` is `chat_task_only` and the preview still works; a where-ask may navigate; B: the chat follows | 10 |
| 23 | logs hide the reason or leak values | one line per refusal with its reason; no name, PESEL or date in it | findings |
| 29, 30 | Mila's UI covers or closes the app's | B: `yieldPlan` cases; the shield on the step bar | 1, 5, 12 |
| 36 | fixes built from guesses | every replayed shape lives in `assistant-guide-shapes.ts`; the handback says what was not reproduced | each round |

## 6. Where this departs from `agent-design.md`, and what is open

| Change | Why |
|---|---|
| Drafts are split out (§0) | `count_deadline` stays a preview; in these contracts nothing writes to the case except the app's own Count button. Undo: fold S2b into contract A |
| `count_deadline` takes the form's answers (`route`, `done`, `inbox`, `date`), not a raw `delivery` object | it maps them with the app's own functions, so the preview and the form cannot disagree |
| `data-assist-touched` is new | without it the pre-filled date satisfies `filled` at once and the date step advances by itself after 1.3 s; "by hand" would also look chosen |
| New ids `case.documents.list`, `letter.delivery.inbox`, `letter.draft.text`; `letter.deadline_card` on two elements | step 1 points at the letters, not the tab; a tax letter online counts 14 or 15 days by inbox; the result card gives way to the "deadlines started" row when the case refreshes |
| `how` and `chosen show` call no model and spend no question | deterministic and free; the cost is that a compound how-to loses its second half |
| Relative dates ("it came today") are refused | Mila asks for the calendar date, so no request carries a date the person did not give |
| Three layouts, not two | S1 now floats the panel between 1024 and 1279 px, so §3.6 adds the tucked state |

**Open:** the hi, uk and ta intent phrases are first lists with no native review; the stacking of `.ui-pop-sheet`
against the top step bar is unchecked; page ids in the code are `letter` and `deadline`, not `letter.detail`.
