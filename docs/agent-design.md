# Mila: Dossierly's in-app agent

Design and build plan, 30 Nov 2026, by Claude Fable 5.2. Design only: no product code written, nothing deployed.
Builders: read `AGENTS.md` first (this Next.js differs from training data; read `node_modules/next/dist/docs/`).

**Read for this plan:** this repo on `launch/main` (read at `1e800e5`; cited symbols re-checked at `802fb2c`);
the Ray kit in `~/Documents/freelance/rax/notes/ray-agent-kit/` (README, ARCHITECTURE, LESSONS, UI, the pitch) and
its reference code `rax-ray-v3` (read only; copy patterns, never data); the ReUI MCP (available, plan Pro).

**Rules this plan keeps:** real users' content goes to Claude only (Meta only for demo, test and eval; never
Workers AI or Containers); voice follows the provider chain Gabriel set on 30 Nov 2026 (OpenAI first, then Gemini, ElevenLabs, Sarvam; per-capability and per-language `VOICE_*_CHAIN` vars, see ~/Documents/freelance/rax/notes/voice-providers/SPEC.md), with Claude always the brain; Mila is no legal or tax adviser; every date comes from the
deadline engines with its quoted article; Mila never files, submits, pays, logs in or sends; every chat, tool call
and draft belongs to one (account, person), as the case store does; no native browser controls; the live UI is
the reference; deploys go only to dossierly.larinova.com (`npm run deploy:larinova`).

## 0. Decisions (all reversible)

| # | Decision | Why | Undo |
|---|---|---|---|
| 1 | The agent is **Mila**; avatar is the orb with a folder edge and two eyes (§1) | reads cleanly in en, hi, uk, ta; promises nothing | one constant, four message files, `AgentAvatar.tsx` |
| 2 | Code says `assistant`, never the persona name: `src/lib/assistant`, `/api/assistant/*`, `data-assist-*` | a rename costs nothing; `/api/agent/*` and `src/lib/agent` already belong to the onboarding ask queue | none needed |
| 3 | Chats, messages and drafts live in the **person's CaseDO**, not D1 (pitch said D1) | isolated by construction; erased with the case; `docs/safety.md` keeps case content out of D1 | move the three tables to D1 keyed `(account_id, person_id)`; same SQL |
| 4 | A reply arrives **whole, after the guards**; only progress ("Reading the letter…") streams | a guard cannot unsay text already on screen | emit text deltas again |
| 5 | Turns run on **Claude Haiku 5.5**, thinking off; Sonnet keeps letter reading and drafts | about 20 times cheaper per turn; fits the US$5 daily cap | `USER_TASK_MODEL.assistant_turn` in `src/lib/config.ts` |
| 6 | **No floating pill.** Entry is the orb tab (phone, tablet), the sidebar item and Ctrl/⌘+J (desktop) | a pill would sit on `StickyActionBar`; the nav already holds the agent | add an `AskButton` |
| 7 | The desktop panel **docks**; the page reflows beside it | Dossierly's centred 720 px column would be half covered by a floating panel | class `as-panel--float` |
| 8 | ReUI enters as the reference, rebuilt in Dossierly's primitives (§5) | no Tailwind or shadcn here; one primitive set | run the trial in §5 |
| 9 | No cross-person reads, no free-form agent memory | the case file is the memory; isolation stays simple | add a tool later |
| 10 | Pointer captions come from the registry (translated), not from model text | one less thing to guard in four languages | pass a model caption through the guards |
| 11 | On calls Mila shows things through `SHOW:` and `POINT:` lines in VoiceDO, not a tool loop; no browser speech | keeps Talk's latency; speech through the voice chain | none needed |
| 12 | Talk stops saving model-typed tasks and deadlines by itself; they become drafts the person saves | "dates only from the engines", "nothing saved until Save" | revert that commit |
| 13 | An attached letter is read by Look's reader and counts as a letter read | one reader, one free-tier counter | none needed |
| 14 | In the shared sample case, chats are not saved | that Durable Object is shared by every visitor | none needed |
| 15 | No new dependencies (no Tailwind, zustand, React Query, motion, jsdom) | the repo has none; stores use `useSyncExternalStore`, tests stay in node | add one when a real need appears |

## 1. Name and avatar

| Name | en | hi | uk | ta | Notes |
|---|---|---|---|---|---|
| **Mila** | "MEE-la" | मीला | Міла | மிலா | uk: a real short name, one letter from мила, "dear". pl (where users live): miła is "kind". hi: write मीला, because मिला is the verb "found, met". ta: மிலா is the usual spelling of the name and is no word; never மீளா ("that never recovers") |
| Mira | "MEE-ra" | मीरा | Міра | மீரா | a common name in hi and ta (the saint-poet Meera), but uk міра is "measure", pl mira is "myrrh", and it is a crowded assistant name with a Mira/Meera spelling split |
| Nadia | "NAH-dee-a" | नादिया | Надія | நதியா | warm everywhere, but in uk it is the word "hope": "Надія каже…" reads "Hope says…", a promise this product must never make |

Dropped earlier: Tara (uk and pl тара/tara is empty packaging), Teka (uk and pl "folder", but hi ठेका is a contract
or a liquor shop), Asha (hope again, and only Hindi carries it), Saathi (awkward in Ukrainian).

**Pick: Mila.** Two open syllables with the same sounds in all four scripts; it declines naturally in Ukrainian
(Мілу, Мілі) and takes Hindi and Tamil postpositions cleanly; its nearest meanings are "dear" and "kind"; it
promises no outcome; it does not sound like a law firm; it is not Ray. "Ask Mila" is मीला से पूछें, Запитати Мілу,
மிலாவிடம் கேளுங்கள். Mila speaks in the first person, feminine in hi and uk ("मैं गिन सकती हूँ", "я порахувала"). The
existing `AI` pill sits beside her name everywhere, and the fine line under the composer says she is an AI, can
be wrong and is not a lawyer or tax adviser. Voice is the chain's configured voice (OpenAI Marin first). **Not checked:**
the meanings are my own reading of the four languages and Polish, with no native-reader review and no trademark
search; S1 carries a check for the three non-English spellings.

**Avatar (for Opus to draw as inline SVG, `src/components/ui/AgentAvatar.tsx`).** It is the existing orb, so no
new colour enters the product.
- **Canvas:** 64 × 64, clipped to a circle of radius 32. Fill: `--agent-grad` at 135° (coral `#ff7a7a` 0 %, peach
  `#ffbc74` 32 %, stone `#a8a29e` 58 %, blue `#498fff` 100 %).
- **Folder edge (the dossier):** a black overlay at 16 % opacity covers the disc above one line; below it the
  gradient is untouched, so the lower part reads as a folder's front flap. The line runs level at y = 28 from the
  left edge to x = 26, rises in one smooth S-curve to y = 21 by x = 34, then runs level to the right edge. A 1 px
  hairline in white at 22 % opacity follows it (the UI kit's hairline ring, not a shadow).
- **Eyes:** two pills, 4 × 8, corner radius 2, fill `var(--bg)`, centres at (25, 39) and (39, 39). No mouth, no
  brows, never a human face or a photo: a named caseworker must not look like a person or a lawyer.
- **States:** idle keeps `ui-orb--breathe`, with a blink (scaleY 1 → 0.15 → 1 in 140 ms) every 6 s; while a tool
  runs the eyes glance 2 units left and right every 900 ms; listening makes them 4 × 9; speaking keeps
  `ui-orb--live`; while pointing they shift up to 2 units toward the target. No sad or alarmed face: errors are
  words. Reduced motion: no blink, no glance.
- **Sizes:** below 32 px only the disc and eyes (24 grid: 2 × 4.5 pills centred at (9.5, 12) and (14.5, 12)); the
  full mark from 40 px. Used at 22 (sheet header), 28 (transcript), 52 (tab bar), 72 to 120 (empty state, call).
- **Nav glyph:** on the 24 grid in `currentColor`, stroke 1.75: a circle of radius 9, the folder line as a stroke,
  two filled 1.6 × 3.2 pills. It replaces the `chat` icon on the sidebar's Ask item (`src/components/Icon.tsx`).
- `AgentOrb` stays for the phone-icon uses (`sh-talk`, idle call screen). Never red: red is for deadlines.

## 2. Every Ray feature, mapped

| Ray feature (kit §) | Verdict | In Dossierly | Why and what changes |
|---|---|---|---|
| Standalone page (1) | adapt | `/app/chat` (`src/app/app/chat/page.tsx`) | rail of the active person's chats, `?t=<id>`, search, pin, rename, archive, delete; keeps the `?q=&attach=` links |
| Sheet on every page (2) | adapt | every `/app` route outside `IMMERSIVE` (`shell/nav.ts`) | bottom sheet below 1024 px, docked panel from 1024 px; no pill (decision 6) |
| Page chip, tagged chats (2) | adopt | above the sheet composer | "On: Letter from the voivode's office · 12 Nov"; adds "In Priya's case" while viewing someone else |
| Page awareness (3) | adopt | `useAssistPage` on each screen | entities are case item ids (document, deadline, task, appointment, stage), re-read from this person's snapshot |
| Pointing (4) | adopt | pointer layer in `AppShell` | captions from the registry; no target is ever registered on Pay, Delete, Erase or a consent button |
| "How do I": three routes (5) | adopt | chips under the reply | Tell me, Fill it here, Show me in the app; "where is" never gets the menu (lesson 20) |
| Walkthroughs (6) | adopt | step card above the composer; top bar on phones | first two in §3.6; they stop at Dossierly's edge, never inside MOS, Profil Zaufany or e-Doręczenia |
| Tasks the person saves (7) | adapt | "drafts" (the word task is taken twice here) | four kinds first: confirm delivery, reply draft, mark answered, add a to-do |
| Live voice with visuals (8) | adapt | Talk (`AgentCall`, VoiceDO) | cascade pipeline kept (chain STT, Claude, chain TTS); visuals over the existing WebSocket; no WebRTC secret, no browser speech |
| Document reading (9) | adapt | attach in chat and sheet | Look's reader (`/api/look`), not a new extractor; chips offer the next step |
| Reply guard (10) | extend | `src/lib/assistant/guards/*` | adds the date ledger, advice, claim, law and money guards, built to hold in four languages |
| Role scoping (11) | adapt | account and person, plus plan | no roles; `requirePerson` is the gate; plan limits decide what a walkthrough can finish |
| Cost and limits (12) | extend | existing meter and `budgets` | a per-account daily allowance by plan (Ray had none) and a sub-cap so chat cannot starve letter reading |
| "Can see" eye toggle (2) | adopt | sheet header | off sends no page context at all |
| Hand-off sheet and page (2) | adopt | "Open full chat"; a reply that navigates reopens the chat in the sheet | lesson 22 |
| Refresh after Save (2) | adopt | `announceCaseChange()` (`shell/case-data.tsx`) | already how every flow refreshes Home and Case |
| Dictation mic (1) | adapt | composer, through `/api/asr` (chain STT) | hidden while `/api/status` reports speech offline |
| Number tiles, charts (UI §3) | drop charts | `countdown`, `law_quote`, `case_items`, `letter` blocks | Dossierly has dates and letters, not sales figures |
| Record numbers (4) | adapt | resolve "this letter", "the top one", an exact title | cases have no human record numbers; ambiguous means ask |
| Daily brief | drop | none | Home's next-step card and the nightly review already do it |
| Realtime provider, client secret (8) | drop | none | the cascade keeps Claude as the brain; a provider realtime agent is not needed |
| Owner usage page (12) | adapt, last | one row in `/admin` from D1 `runs` | no new screen |

## 3. Surfaces

### 3.1 Where Mila is

| Route | Mila |
|---|---|
| `/app`, `/app/case` and its tabs, `case/documents/[id]`, `case/deadlines/[id]`, `case/review`, `residence/[stage]`, `stay`, `look` (hub), `letters`, `photo-check`, `mos-sheet`, `visit-plan`, `counter` (hub), `rehearse` (hub), `people`, `notifications`, `settings`, `connections`, `plan`, `help`, `prepare`, `ready` | the sheet, with page context |
| `/app/chat` | the full page; the sheet never opens here |
| `/app/call` | the call screen; leaving it keeps the call in a small window (S4) |
| `/app/counter/live`, `/app/rehearse/live`, any open `FullScreenFlow` (Look camera, photo check), `/onboarding` | nothing: no sheet, no shortcut, no pointer. The official's half of Counter is never covered |

`FullScreenFlow` (`src/components/ui/overlay.tsx`) reports itself through a tiny counter store
(`src/lib/client/immersive.ts`), so the UI kit does not import the assistant.

### 3.2 The sheet (`src/components/app/assistant/sheet/*`)

Reference: ReUI `sheet-10` and `ai-chat-13` for composition; Ray's `SheetFrame.tsx` for behaviour.
- **Phone and tablet (below 1024 px):** a non-modal bottom sheet over the tab bar, with no scrim and no body
  scroll lock (so it cannot reuse `Sheet`, which is modal). Snaps: half (55 dvh, default), full, peek
  (`min(11rem, 40dvh)`), handle-only (28 px plus the safe area). Drag the grip; a tap switches half and full;
  release below 15 % closes. The orb tab opens it instead of navigating; a modifier click still opens `/app/chat`.
- **Desktop (from 1024 px):** a docked panel on the right, 400 px by default, resizable by its left edge from 360
  to `min(560, viewport − 264 − 400)`, remembered. `.sh-main` gets the matching right padding and becomes an
  inline-size container; the dozen page rules keyed on viewport width (`home.css`, `case.css`, `calendar.css`,
  `look.css`, `plan.css`, `ready.css`, `photo.css`) become container queries, so a page fits the room it has.
- **Header (44 px):** avatar 22, "Mila", "/ chat title"; `IconButton`s for Call, the eye, Chats, New chat, Open
  full chat, Close, labelled by `aria-label`, never `title=` (`no-native-controls.test.ts`). **Keys:** Ctrl/⌘+J
  toggles; Escape closes unless an app `Sheet`, popover, `Select`, `Combobox` or `DatePicker` is open; opening
  focuses the composer and closing returns focus.
- **Staying open:** the chat follows the person across pages and reopens after a reload (per tab, two hours,
  `sessionStorage`). A failed or offline read keeps the chat with Retry; only a 404 starts a new one (lesson 32).
- **Layers** (existing: top bar 30, action bar 35, tab bar 40, `FullScreenFlow` 90, `Sheet` 100): docked panel
  45, bottom sheet 60, floating step bar 65, phone top step bar 66, step card over an app `Sheet` 110, pointer
  120 with `pointer-events: none`.

### 3.3 The page (`/app/chat`)

Reference: ReUI `ai-chat-1`. A 264 px rail (a left `Sheet` on phones) with New chat, search, pinned and recent
chats of the **active person**, each with rename, pin, archive and delete in a `usePopover` menu. A new chat shows
the avatar at 72, a greeting, one composer and up to four starters from the case's next step (today's
`Suggestions` in `AgentChat.tsx`). The open chat is in the address, so a reload reopens it. A chat from another
page shows "From: Letter … · Open the page"; the rail filters by "This page". `ChatSection` is shared with the
sheet. "Ask about this" on `DocumentDetail.tsx` and `DeadlineDetail.tsx` opens the sheet in place, question typed.

### 3.4 Page chip and context

Each screen publishes what it shows: `useAssistPage({ page: "letter.detail", entity: { kind: "document", id } })`.
At send time the client adds the registered targets visible on screen (at most 40) and visible row ids (at most
25). **No page text and no chat history ever leave the browser**: the server re-reads the entity from this
person's snapshot and loads the saved messages itself. An id that is not in this case gives an empty summary and
the same plain sentence as an unknown id. The chip's label is built on the client from `useCaseData()` and the
registry title; the server builds its own for the chat's saved `origin_page`. Removing the chip, or turning the
eye off, sends nothing. Three prompts per page come from the registry and hide once the person asked from it.

### 3.5 Pointing at controls

Mila's cursor (an 18 × 20 arrow with the 22 px avatar) glides from the sheet to the control, scrolls it into
view, rings it (`--agent-a` at 60 %, 6 px outside) and shows a caption callout from the registry in the person's
language. It clears on a click inside the target, on Escape, or after 8 s; with reduced motion it appears in
place. A covered target is never ringed: on phones the sheet lowers to peek, then handle-only (at once for
targets inside `.ui-actionbar`), and returns 450 ms after. A point after a navigation waits up to 8 s for the
route and a separate 8 s for the target, and runs once, only for a fresh reply.
First registry, about 40 ids, each `{ id, page, labelKey, tab?, field? }`: the nav items; `home.next_step`,
`home.people_strip`; `case.tab.{timeline,dates,documents,tasks}`; `letter.{summary,deadline_card,adviser_pack,
read_with_look}`, `letter.delivery.{route,done,date,count}`, `letter.draft.{make,copy}`;
`deadline.{countdown,steps,law,mark_answered}`; `stage.path`, `waiting.show_this`, `stay.print`;
`look.capture`, `look.confirm.{delivery,save}`; `people.add`, `people.add.{name,save}`;
`connections.forward_address`.

### 3.6 Walkthroughs (data in `src/lib/assistant/registry/walkthroughs.ts`)

The step card docks above the sheet composer (a compact top bar on phones while the sheet is lowered): "Count
your deadline · Step 3 of 6", the instruction, Back, Show me, Skip, Do the rest for me, End. The person clicks
every control. A question at any step is answered in one to three sentences and keeps the step.

```ts
{ id: "count_deadline", titleKey: "wt_count_deadline", draft_kind: "confirm_delivery",
  entity_fields: { document_id: "id" },   // "Do the rest" carries the letter from the route
  steps: [                                // route(), ev(), filled(), manual() build Ray's DoneCondition union
    { id: "open", target: "case.tab.documents", route: "/app/case?tab=documents", sayKey: "wt_cd_open",
      done: route("/app/case/documents/:id") },                      // skipped when already on a letter
    { id: "route", target: "letter.delivery.route", sayKey: "wt_cd_route", done: ev("delivery.route") },
    { id: "done", target: "letter.delivery.done", sayKey: "wt_cd_done", done: ev("delivery.done"),
      when: { not: { route: "hand" } } },
    { id: "date", target: "letter.delivery.date", sayKey: "wt_cd_date", done: filled("letter.delivery.date") },
    { id: "count", target: "letter.delivery.count", sayKey: "wt_cd_count", done: ev("saved:confirm_delivery") },
    { id: "result", target: "letter.deadline_card", sayKey: "wt_cd_result", done: manual() } ] }
```

- **Count a deadline from a letter** (above). It ends on the app's own counted card (`CitedDeadline`), so the
  date and the quoted article on screen are the engine's, and the step card repeats them from the saved deadline,
  never from model text. `LetterDelivery.tsx` gains the attributes and `assistEvent("saved", { kind, ref })`;
  `DatePicker` and `Segmented` expose their value as `data-assist-value`.
- **Answer a summons** (`answer_summons`): open the letter; read what the office asks (`letter.summary`, manual
  Next); count the deadline if none exists (the walkthrough above as a sub-run); tap Write a draft
  (`letter.draft.make`, event `draft.ready`); read it (manual); Copy (`letter.draft.copy`); a plain step, "Send
  it yourself. Mila never sends anything.", with `SEND_STEPS` for a tax letter; it ends with a chip, "I've sent
  it", which later starts the `mark_answered` draft on `deadline.mark_answered`.
- **Later set (S5):** add a family member (stops at the plan link without the Household year), scan a letter
  with Look, the paper for an employer or landlord (Show this), letters arriving by themselves (Connections).
- Done conditions are probed every 150 ms (`route` at once, `visible` after 350 ms, `filled` after 500 ms). A
  wrong turn says "That opened Tasks. This step is on Documents." and offers Back.

### 3.7 Drafts Mila starts

A draft is a card in the chat: what Mila understood, what is missing, the same controls the app's form uses
(`TaxDeliveryForm`, `DatePicker`, `Select`), Discard and Save. Open drafts sit as chips above the composer.

| Kind | Fields | Save runs | After Save |
|---|---|---|---|
| `confirm_delivery` | letter, how it arrived, date | `CaseStore.recordLetterDelivery` (the body of `/api/letters/delivery`) | a `countdown` block: the engine's date, steps and article |
| `reply_draft` | letter | `writeDrafts` then `upsert`, as `/api/letters/draft` does | the Polish text with Copy; "Saved to this letter. You send it." |
| `mark_answered` | deadline | `patch("deadlines", id, { status: "done" })` | "Marked as answered", with Undo (the app's own reversal) |
| `add_task` | title, detail, linked deadline | `create("tasks", { origin: "agent" })` | a link to Case, Tasks |

Mila never says "saved" before a `saved_ref` exists, and never "sent", "filed", "submitted" or "paid" at all.
Later kinds: `add_person` (`/api/people`; a 402 shows the plan link) and `change_notice` (`address-change.ts`).

### 3.8 Reading an attached letter

`+` on the composer, or a drop on the chat, takes up to three letters, each a photo or a PDF (its first page, as
Look reads today: `src/components/app/look/image.ts`). Each goes through the existing reader, `POST /api/look`:
same model route, same free-tier count, same R2 record. The chat then sends only `{ look_id }`; the server loads
it with `loadLook(env, userId, lookId)`, which is keyed by person. Each file gets a chip ("Summons · voivode's
office · ref …"); the reply says in a sentence or two what it is and offers chips: Count the deadline (a
`confirm_delivery` draft that saves through `commitLook`), Write the reply draft, Add it to the case, or, for a
tax letter, Open the adviser pack. A 402 shows the plan card; the question is still answered without the letter.

### 3.9 Call visuals during Talk (S4)

The call keeps today's pipeline (`VoiceDO`, Scribe, `eleven_v4_turbo`). New: "When is my reply due?" puts a
**countdown card** on screen (days left, the due date, the counting steps, the quoted article in Polish with its
source link) while Mila says the date; VoiceDO builds the card from the saved deadline, never from model words.
The newest card fronts a swipeable stack of at most 12. Leaving `/app/call` keeps the call in a draggable window
above the tab bar with a badge, "Mila showed you your reply deadline", that opens the card in the sheet. "It's
on your screen now" is a fixed sentence spoken only after the card event was sent (lesson 15). When speech cannot
start (budget, kill switch, no microphone), the screen says so and offers hold to talk: the clip goes through
`/api/asr` (Scribe), the reply returns as text and cards, read aloud only if `/api/voice/clip` has budget. After
hang-up the chat gets a call card: duration, what was shown, drafts started, the transcript behind a toggle.

### 3.10 States

| State | What the person sees |
|---|---|
| Empty | page: avatar, the app's hour-aware greeting to the account holder (`holder` from `useCaseData()`), "What do you need today?", starters. Sheet: "What can I help with here?", the chip, three prompts |
| Loading a saved chat | `Skeleton` rows in the real layout; the header says "Opening the chat…", never "New chat" |
| Working ("streaming") | three dots and one live line naming the step in plain words ("Reading the letter", "Counting under KPA art. 57"); Stop is available; then the reply reveals word by word in at most 1.6 s (at once with reduced motion) |
| Tool running | the same line; a draft or card region shows its skeleton, so nothing jumps |
| Error | one sentence and Retry; a failed first send puts the words and files back in the composer. `over_budget`, `rate_limited`, `models_disabled` and 402 each have their own sentence |
| Offline | composer disabled: "You're offline. Sending needs a connection."; loaded chats stay readable; nothing is cached on the device |
| Free-tier limit | from three left: "3 questions left today"; at zero the composer becomes a card: today's questions are used and come back tomorrow (`budgets` is keyed by UTC day, so the copy names no clock time), your letters and deadlines still work, with a link to `/app/plan` |
| Someone else's case | `PersonBar` as today; header "Mila · Priya's case"; chip "In Priya's case"; only Priya's chats. Switching person closes the open chat and drops a late answer for the previous person; the switch is disabled during a call |
| Sample case | "Sample case: chats here are not saved." |
| Flag off | nothing: no sheet, shortcut, pointer or attribute behaviour; the orb tab opens today's chat |

## 4. Architecture

### 4.1 One turn

```
POST /api/assistant/turn        (SSE: stage events, then one final or one error)
sameOrigin → flag → requirePerson (account, person → caseKey) → burst limit → daily allowance → boundedJson 256 KB
├─ snapshot = caseClient(userId).snapshot()        the only case this turn can read
├─ masker   = makeMasker(snapshot)                 names, addresses, PESEL, case number → placeholders
├─ page     = resolvePage(page_context, snapshot)  registry check, entity re-read by id, else empty
├─ flagged  = guardUserUtterance(text)             src/lib/safety.ts, deterministic, four languages
├─ intent   = where-is | how-do-I | step question | plain      (one shared matcher; lessons 20, 21)
├─ history  = last 30 saved messages from the person's CaseDO  (never from the client)
├─ ledger   = dates, amounts, articles and links seeded from the snapshot, the page entity and the user's words
├─ loop, at most 6 rounds: anthropicToolChat (task assistant_turn; masked; tools from the registry)
│     at most 4 calls a round and 8 a turn → pre-gates → assistTool() → result into the ledger → stage event
│     a tool error returns a message the model can act on, with a valid example (lesson 5)
├─ finish: unmask → render tokens → guards G1 to G9 → blocks built from the ledger → chips → zod parse
└─ appendTurn: user and assistant messages in one DO transaction, guarded by the chat's version → final
```

At a cap the reply is a deterministic summary of what the ledger holds plus one fixed line. Input, strict:
`{ thread_id?, text ≤ 4000, page_context?, origin, walkthrough?: { id, step }, mode: "chat" | "voice",
attachments?: [{ look_id }] ≤ 3, active_draft_id?, locale }`. Output:
`{ text, blocks?, refs?, suggestions? ≤ 3, ui_actions?, thread_id, message_ids, left_today? }`. One zod schema
validates blocks on both sides (`src/lib/assistant/schema.ts`); an unknown block is dropped. `anthropicToolChat`
(`src/lib/model/anthropic-tools.ts`) fixes thinking at `high` today; it gains an `effort` argument, default
unchanged, so the case review is untouched. Content origin is always `user`, also on the sample case (the
question is a real person's words), so the gate in `resolveRole` keeps every turn on Claude. Errors leave as
`{ error, code }`.

### 4.2 One registry

`src/lib/assistant/registry/{pages,targets,walkthroughs,drafts,labels}.ts`, imported by server and client
(lesson 37): page ids with route patterns, title keys and three prompt keys; targets; walkthroughs; draft kinds
with field schemas; tool names as plain phrases in four languages (never `point_at` on screen). A test checks
that a component carries every registered target. DOM contract: `data-assist-target`, `-value`, `-fields`,
`-ui`, `-sheet`, `-origin`, `-pointer`, and `data-snap`.

### 4.3 Tools (`src/lib/assistant/tools/*`, one dispatch `assistTool()`)

| Tool | Input (zod) | Calls | Guard |
|---|---|---|---|
| `get_case_item` | `{ collection: z.enum(COLLECTIONS), id }` | this turn's snapshot (pattern: `strategist/tools.ts` `getItem`) | masked; `fileKey` dropped; an unknown id is `not_in_case` |
| `get_letter` | `{ document_id }` | `sourceLetter`, `letterSnapshot`, `savedLetterDrafts`, `authorityForLetter` | incoming letters of this case only; never the file |
| `count_deadline` | `{ document_id, delivery }` (`letterDeliverySchema`) | `computeAuthorityDeadline` (`legal/letter-deadline.ts`); a preview, no write | period and rule are resolved as `recordDelivery` resolves them (`taxEvidence`, `deadlineEvidence`, `storedLetterRule`), never from the arguments; the date must be in the person's own words or on the letter |
| `compute_deadline` | `{ engine: "kpa" \| "ordynacja", start_kind, date, amount: 1..1000, unit }` | `computeKpaDeadline`, `computeTaxDeadline` | a "what if" count, never saved; same date rule |
| `quote_article` | `{ act: "KPA" \| "UoC" \| "OP", article, paragraph? }` | `ARTICLES`, `quote` (`legal/articles.ts`), `TAX_ARTICLES` | held articles only, verbatim Polish with the source; a refusal lists what is held |
| `summons_rule` | `{ document_id }` | `summonsForLetterType`, `decisionClockNotice` (`legal/summons.ts`) | the consequence is the file's fixed sentence; never "the office is late" while the clock is suspended |
| `residence_status` | `{}` | `residence/{stage,checklist,dates,stay-proof}.ts`, `nextStep` | facts and counts only |
| `search_official` | `{ question ≤ 300 }` | `model/anthropic-search.ts` (allowed official domains) | existing caps (5 a day per account, 40 overall); no source means "no official source found" |
| `app_guide` | `{ topic? }` | registry | lists features and targets with `on_page` and `reachable` |
| `point_at` | `{ target }` | registry | registered, and on the page or reachable; the refusal lists valid ids |
| `navigate` | `{ page, tab?, entity? }` | registry, snapshot | the entity must be in this case; from `/app/chat` only for where-is and show-me asks |
| `start_walkthrough` | `{ id: z.enum(WALKTHROUGH_IDS) }` | registry | loose names map to one id or are refused with the list (lesson 11) |
| `draft_start` | `{ kind, fields?, document_id?, look_id? }` | `ChatStore.createDraft` | writes only `chat_drafts`; ids re-read from the case |
| `draft_update`, `draft_discard` | `{ draft_id, fields? }` | `ChatStore` | this chat only |

Saving is never a tool. `POST /api/assistant/drafts/:id/commit` is the person's tap; it runs the operation in §3.7
and writes `saved_ref` in the same DO transaction as the case write, so a repeated Save returns the same record
(a reply draft keeps its stable document id). While route chips are offered the server refuses `navigate`,
`point_at`, `start_walkthrough` and `draft_start` (lesson 21). Refusals are logged by reason with key names and
shape classes only, never values (lesson 23).

### 4.4 Storage

**Chat content: the person's CaseDO** (`worker/case-do.ts`), in a new `ChatStore` (`src/lib/assistant/store.ts`)
over the same `SqlLike`, routed under `/chat/*` by `handleCaseRequest` before its collection switch. Reasons: the
object is addressed by `caseKey(account, person)`, so no query can cross people; removing a person or deleting
the account already erases it (`deleteCaseData`); a draft's Save and the case write are one transaction; the
object is single-threaded, so the version guard is simple. `snapshot()` and the MCP's `get_case` stay chat-free.

```sql
CREATE TABLE IF NOT EXISTS chat_threads (
  id TEXT PRIMARY KEY, title TEXT NOT NULL DEFAULT '', pinned INTEGER NOT NULL DEFAULT 0,
  origin TEXT NOT NULL CHECK (origin IN ('page','sheet','call')), origin_page TEXT,       -- json
  version INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, archived_at INTEGER);
CREATE INDEX IF NOT EXISTS chat_threads_recent ON chat_threads (archived_at, pinned DESC, updated_at DESC);
CREATE TABLE IF NOT EXISTS chat_messages (
  id TEXT PRIMARY KEY, thread_id TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('user','assistant')),
  content TEXT NOT NULL, page TEXT, created_at INTEGER NOT NULL);    -- content json: text, blocks, refs, ui_actions…
CREATE INDEX IF NOT EXISTS chat_messages_thread ON chat_messages (thread_id, created_at, id);
CREATE TABLE IF NOT EXISTS chat_drafts (
  id TEXT PRIMARY KEY, thread_id TEXT NOT NULL, kind TEXT NOT NULL, fields TEXT NOT NULL, saved_ref TEXT,
  status TEXT NOT NULL CHECK (status IN ('collecting','ready','saved','discarded')),
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, CHECK ((status = 'saved') = (saved_ref IS NOT NULL)));
```

Migration: none to run. `ChatStore`'s constructor creates the tables, as `CaseStore` does; CaseDO is already a
SQLite class (wrangler tag `v2`). Deleting a chat deletes its messages and drafts in one transaction, without
relying on cascades. Limits: 200 chats a person, 400 messages a chat, messages paged 50 by cursor.
**D1 (content-free only):** `migrations/0019_assistant.sql` adds
`assistant_progress (account_id, walkthrough_id, completed_at, PRIMARY KEY (account_id, walkthrough_id))`, also
added to `src/lib/account/rows.ts` and `account-delete-rows.test.ts`. Usage goes to the existing `runs` table
(`recordRun(…, "assistant")`, one row per provider attempt); allowances go to `budgets` with two new kinds,
`assistant_turns` (scope `user:<account>`) and `assistant_usd` (scope `global`).
**Browser:** conveniences only (panel width, the eye, the open chat id for two hours), each read in try/catch.
With the flag on, `dossierly:chat:v1` is ignored; the rail offers "Bring in my earlier chat from this device"
once, for the holder's own case, and removes the key on import or dismissal.

### 4.5 Reply guards (`src/lib/assistant/guards/*`, deterministic, run on the whole reply)

Ray's guards match English grammar. Dossierly answers in four languages, so the first line of defence is
structural: facts that matter never travel as model prose. Dates, counts, law text and amounts reach the screen
as server-built blocks from the ledger, and inside prose as tokens the server renders (`{{date:d3}}`,
`{{days:d3}}`, `{{law:kpa57.1}}`) in the reader's locale, as the masker already does with `[PESEL_1]`.

| Guard | Removes or replaces |
|---|---|
| G1 dates | finds every date in the text (ISO, numeric, and month names for en, hi, uk, ta and pl from `Intl`, with Devanagari and Tamil digits normalised). A date in the ledger is kept and reformatted; any other date removes its sentence and adds the fixed line "I can only give dates counted from your letters." The ledger holds: engine results from this turn, this case's saved deadlines, appointments and facts, the letter's printed dates, today, and dates the person typed |
| G2 advice and prediction | fixed phrase lists per language ("you should appeal, sign, pay, refuse", "I recommend", "your chances", "will be approved", "it is legal for you") remove the sentence and add the boundary line once. A flagged question (`guardUserUtterance`) always gets the boundary line and the three things Mila can do instead |
| G3 claims | "sent", "filed", "submitted", "paid", "logged in", "I called the office": always removed. "saved", "added", "marked": only with a `saved_ref` from this turn |
| G4 screen claims | "on your screen", "I'm pointing at": only when the reply carries that block or action; otherwise replaced by where to find it |
| G5 leaks and narration | rule talk, tool, target and walkthrough ids, self-narration, content-free openers; whole sentences only, by a fixed grammar; a sentence holding a name, figure or date is never touched (lesson 13) |
| G6 law | an article reference must match a `quote_article` result or the case's stored rule; else the sentence goes |
| G7 money | a zł amount must be in the ledger (fees data, the letter's fields, plan prices from `billing/plans.ts`) |
| G8 other people and placeholders | only this turn's masker is restored; a leftover or unknown placeholder is cut |
| G9 step answers and refusals | a pointer-only reply during a step becomes the step's own words; a failed point becomes one plain sentence with no invented path (lessons 14, 17) |

Each trim logs a content-free stage with the guard's id; if nothing is left, the reply is one fixed line. Every
guard is tested both ways in all four languages: the leak goes, a true sentence quoting the letter stays.

### 4.6 Model and cost per turn

List prices in `src/lib/config.ts`. A typical turn is two rounds: about 15,000 input tokens in total (rules 900,
case 1,200 to 2,500, page 600, tool schemas 2,200, history 2,000, tool results 1,500) and 350 output tokens.

| Job | Model | Cost |
|---|---|---|
| A chat or sheet turn | Claude Haiku 5.5, thinking off | about US$0.0017 (each call reserves about US$0.0015, then settles) |
| The same turn on Sonnet 5.5 low | not the default | about US$0.034 |
| A turn that reads an attached letter | plus Look on Sonnet 5.5 (`vision`) | plus about US$0.049 a letter (measured, `docs/models.md`) |
| Saving a reply draft | plus `writeDrafts` on Sonnet 5.5 (`draft`) | plus about US$0.012 |
| A turn that searches official pages | plus Claude web search | plus about US$0.03 to 0.05 (estimate, not measured) |
| A voice turn | unchanged (`interpret`, Haiku) plus chain STT minutes and TTS audio | speech is the cost, not the model |

`assistant_turn` is a new `ModelTask` under role `agent`, pinned to Haiku in `USER_TASK_MODEL`. Every call
reserves then settles (`reserveModelSpend`, `settleModelSpend`), obeys `MODELS_DISABLED` and writes a `runs` row.
Caps per turn: 6 rounds, 8 tool calls, 1,500 output tokens a round, a 25 s provider timeout, 24 KB a tool result
(whole items dropped, never a fact cut). **Unmeasured:** Haiku's tool use and wording in hi, uk and ta; S1
compares both models before any real account sees Mila. Prompt caching waits for S5 (Haiku's cache-read price
is unverified in `config.ts`).

### 4.7 Limits by plan (defaults to build with; the numbers are pricing, so they are Gabriel's, §7)

| | Free | One case | Household year |
|---|---|---|---|
| Questions a day, per account | 10 | 60 | 120, shared by the four people |
| Burst | 6 a minute | 12 a minute | 12 a minute |
| Letters read through Mila | the 3 lifetime free letters | unlimited (30 looks an hour) | unlimited |
| Official-page searches | 2 a day | 5 a day | 5 a day |
| Drafts, pointing, walkthroughs | yes | yes | yes |
| Calls with visuals | off | when voice is back | when voice is back |

Burst uses `rateLimit` in the account's UserDO, as `/api/chat` does. The daily allowance is reserved in `budgets`
before the model is called and returned if the turn fails first. Mila's model spend also counts against
`assistant_usd`, default US$1.50 of the US$5 daily cap (`ASSISTANT_DAILY_USD_CAP`), so chat cannot use up letter
reading; when it is reached Mila shows "back tomorrow" and every other feature keeps working.

### 4.8 Voice (S4)

`AgentMode` (`src/lib/voice/server/modes/agent.ts`) keeps its streamed line protocol and gains three fields:
`SHOW: deadline|<id>`, `SHOW: law|<articleId>` or `SHOW: checklist|<appointmentId>`; `POINT: <targetId>`; and
`GUIDE: <walkthroughId>`. VoiceDO validates each id against the snapshot or the registry, builds the block with
the chat's own builders, and emits a new `ServerEvent` `{ t: "visual", block, label }`
(`src/lib/voice/protocol.ts`). Before a sentence goes to text to speech it passes G1, G2 and G3 synchronously
(no added latency): live voice has no guard today (`docs/safety.md`). `TASK:` and `DEADLINE:` stop writing to
the case; they become `chat_drafts` shown as cards with Save. The page in view and each page change reach the
session through a new `ClientEvent` `{ t: "page", context }`. Call state moves from the route into a
provider in `AppShell`, so the call survives navigation. The call's chat is created only after `ready` (lesson
27); on hang-up VoiceDO appends one `call` message to it, keyed by the session id, so a retry cannot double it.

### 4.9 Flag, files, tests

- **Flag:** `ASSISTANT_MODE` = `off` (default), `allow` or `on`, with `ASSISTANT_ALLOW` (a secret: exact emails
  or `+tag` fragments, so tagged test accounts see Mila on the live site while nobody else does). `AppLayout`
  resolves it on the server and passes one boolean to `AppShell`. `?assistant=off` hides it for a tab; the client
  can never turn it on. Off means `/api/assistant/*` answers 404 and `/api/chat` with `AgentChat` serve as today.
- **Files:** routes in `src/app/api/assistant/{turn,threads,threads/[id],drafts/[id],drafts/[id]/commit,progress}`;
  UI in `src/components/app/assistant/{provider,sheet/*,chat/*,blocks/*,guide/*,call/*}` with `assistant.css`;
  copy in a new `assistant` namespace under `src/messages/<locale>/` (index from `scripts/gen-messages-index.py`).
- **Tests:** `tests/unit/assistant-*.test.ts`, each importing `tests/unit/assistant-nolive.ts` first (a `fetch`
  that throws, as `tax-test-guard.ts` does); the provider is scripted through the `fetch` seam `anthropicToolChat`
  takes. UI logic (snap choice, done probes, the runner, pointer timing) lives in pure modules tested in node;
  markup is checked with `renderToStaticMarkup` as `tests/journeys/screens.tsx` does. Every browser-found bug
  becomes a scripted test replaying the exact tool arguments (lesson 36).

## 5. ReUI: how it enters

The MCP is available; I called `get_agent_skill`, `search` and `get_block`. The references that fit (the
pointer, step card, snapping sheet and call window are custom in Ray too; ReUI has nothing for them):

| Surface | ReUI reference | Take from it |
|---|---|---|
| Sheet | `sheet-10` (assistant drawer: prompt chips, pinned composer with attach, voice and send) | composer and chip layout, header actions |
| Sheet behaviour | `ai-chat-13` (non-modal window with history and attachable page context) | history list, context chip, minimise and expand |
| Page | `ai-chat-1` (thread switcher over pinned and recent, starter view, removable context chips) | rail, empty state, transcript rhythm |
| Answer cards, calls | `ai-chat-8` (voice panel whose answer takes a shape per question) | card shapes, the citation chip row |
| Reply states | free `c-message-7` (thinking, typing, settled), `c-message-5` (files in a message) | the working and attachment rows |
| Law quote, sources | free `c-trace-6` (numbered citations that open their source) | the `law_quote` block and the sources row |

**Recommendation: (b), ReUI as the reference, rebuilt in Dossierly's primitives.**
- Each block needs about twenty shadcn parts (button, sheet, tooltip, input-group, scroll-area and more) plus
  Base UI or Radix: a second primitive set beside `src/components/ui`, whose README forbids parallel primitives.
- ReUI's own skill says the installed style owns radius, height, padding and shadow and must not be restyled;
  Dossierly's 52 px inputs, 10/14/20 radii and hairline rings would need exactly that.
- shadcn's `Sheet` is modal (Ray could not use it for the panel either), and Dossierly already ships the
  composer, bubbles, `Markdown`, `Pill`, `Sheet`, `usePopover` and the orb.

**The trial that would settle it** (two hours, branch `spike/reui-tw`, only if Opus doubts (b) after building the
composer): build the sheet's footer (page chip, three prompt chips, composer with attach, mic and send, one
attachment chip) twice on the preview-only `/kit` page: once in Dossierly's primitives, once from
`npx shadcn@latest add @reui/sheet-10` in a scoped folder with Tailwind v4 without preflight and ReUI's tokens
mapped to `--canvas`, `--card`, `--ink*`, `--agent-*` (licence key by name through `secrets run`). (a) wins only
if it matches its `/kit` neighbours at 390, 820 and 1440, changes no existing primitive by a pixel, grows the
`next build` client by under 25 KB gzipped, and passes `no-native-controls.test.ts`. **Undo:** delete the branch;
had (a) shipped, remove `components.json`, the Tailwind dependency and the scoped folder.

## 6. Build plan

Everything is behind `ASSISTANT_MODE`. One owner session (Opus) integrates; Codex gets complete contracts for
the backend and tests; a different agent verifies each slice: Codex for command checks, a Claude verifier with
agent-browser at 390, 820 and 1440 for live steps and per-person isolation (security checks never go to Codex).
Checks go on the Hub card as pending; only the verifier records results. Live steps run on dossierly.larinova.com
with tagged test accounts in `ASSISTANT_ALLOW`, deleted afterwards. A slice ships only when its round has no P1
or P2 left (lesson 35).

### S1. Saved chats, the sheet, page context, guards

| Codex | Opus |
|---|---|
| `ChatStore` and `/chat/*` in the DO; `assistant/{turn,schema,ledger,page-context,prompt,limits}.ts`; the page registry; tools `get_case_item`, `get_letter`, `quote_article`, `residence_status`; guards G1 to G8 with phrase lists as data files; routes `turn`, `threads`, `threads/[id]`; the flag; the `effort` argument; `0019_assistant.sql`; all tests | name, avatar and nav glyph; provider and sheet (snaps, dock, resize, keys); `ChatSection`, rail, transcript, composer; page chip and prompts; `useAssistPage` on Home, Case, letter, deadline, Waiting and People; container-query reflow; all copy in four languages, including the guard phrase lists and fixed lines |

Checks, commands:
1. `npm run typecheck && npm run lint && npm run test` pass.
2. `npx vitest run tests/unit/assistant-isolation.test.ts`: a chat made as (A, me) is 404 for (A, p1) and (B, me);
   a forged `thread_id` or page entity id gets the same code and sentence as an unknown one; D1 has no chat table.
3. `npx vitest run tests/unit/assistant-guards.test.ts`: in en, hi, uk and ta a non-ledger date is removed and a
   ledger date kept; advice and "I have sent it" are removed; a sentence quoting the letter's figure stays.
4. `npx vitest run tests/unit/assistant-turn.test.ts` (scripted provider): Claude receives placeholders, not the
   name or PESEL; history comes from the store; a capped turn returns the summary; a concurrent one fails.
5. `npx vitest run tests/unit/assistant-flag.test.ts tests/unit/model-gate-callsites.test.ts`: mode `off` gives
   404 and no `data-assist-sheet` in the shell markup; no turn reaches a Meta URL.
6. `no-native-controls.test.ts` and `account-delete-rows.test.ts` pass; `gitleaks detect --redact` reports 0.

Checks, live:
1. On a letter, open Mila (orb tab at 390; sidebar item and Ctrl+J at 1440). The chip names that letter. "What
   does this letter want?" answers from it. The request body holds ids and targets only: no page text, no history.
2. Reload: the sheet reopens the same chat. `/app/chat?t=<id>` opens it, "This page" lists it, "From: Letter …".
3. Household account: add a person and switch. None of the first person's chats show; `?t=<their chat>` says
   the chat is not in this case. Remove the person, add them again: zero chats.
4. On a deadline page, "When is my reply due?" gives the card's exact date. "Should I appeal?" in each of the
   four languages gives the boundary line and no advice (transcripts kept as evidence).
5. `/app/counter/live`, `/app/rehearse/live`, `/app/call` and the Look camera show no sheet and ignore Ctrl+J.
   `?assistant=off`: no trace; the orb tab opens today's chat; `/api/assistant/threads` is 404.
6. At 1024, 1280 and 1440 the page reflows beside the panel; at 390 and 820 nothing overflows sideways;
   `elementFromPoint` at Send and at the page's primary button hits them.
7. A read-only query of D1 `runs` on the larinova database (as `scripts/latency-report.ts` runs one) shows
   feature `assistant` on `claude-haiku-5-5`, mean cost at most US$0.004.
8. The hi, uk and ta name strings and guard lines were read by a native reader, or the report says they were not.

Model comparison (needs the spend in §7): `eval/run.ts` gains an `assistant` suite, 24 asks in each of the four
languages on the fictional sample case, on Haiku and on Sonnet, reporting tool accuracy, guard trims and cost.

### S2. Pointing, the guide, "Count a deadline"

| Codex | Opus |
|---|---|
| registry targets, walkthroughs and labels, with the coverage test; `app_guide`, `point_at`, `navigate`, `start_walkthrough` with hint normalising and refusal reasons; the location and how-to matchers and the route-choice gate; `count_deadline`, `draft_start`, `draft_update`, `draft_discard`; the commit route for `confirm_delivery`; `progress` route | pointer, ring and caption placement; step card and its four placements; the engine (arrive, point, wait, wrong turn); sheet yielding on phones; the draft card and in-chat form with `TaxDeliveryForm`; route chips; `data-assist-*` and `assistEvent` in `LetterDelivery.tsx`, `TaxDelivery.tsx`, `DatePicker.tsx`, `CaseScreen.tsx`, `DocumentDetail.tsx`; step copy |

Checks: scripted tests for every refusal reason, `[navigate, point]` from Case to a letter, the route-choice
gate, `count_deadline` refusing a date the person never gave, and a twice-pressed Save returning one deadline.
Live: "Where do I put the date the letter reached me?" from Home navigates and rings the date field (a 150 ms
watcher on `data-assist-pointer`; `elementFromPoint` hits the target at all three widths; the sheet lowers at
390). The walkthrough completes with every click made by the tester; the step card's date equals the app's card
and the Dates tab; "Do the rest for me" opens the draft with the letter filled in; no request carries a date the
tester did not type. "How do I count my deadline?" gives three chips and moves nothing until one is chosen.

### S3. "Answer a summons", more drafts, attached letters, limits

| Codex | Opus |
|---|---|
| `reply_draft`, `mark_answered`, `add_task` commits; attachments (`look_id` → `loadLook`, matches, `from_look` prefill through `commitLook`); `summons_rule`, `compute_deadline`; plan allowances and `assistant_usd`; the one-time import of the old device chat; removal of `/api/chat`, `src/lib/chat/*`, `AgentChat.tsx`, `useAgentChat.ts` once the round is clean | attach button, drop overlay and chips; `letter`, `countdown`, `law_quote` and `reply_text` blocks; the summons walkthrough with attributes in `DraftReply.tsx`, `LetterSummary.tsx`, `DeadlineDone.tsx`; limit states and the plan card; sample-case notice |

Checks: scripted tests for each commit (idempotent, never "saved" without a `saved_ref`, a draft cannot move
between chats or people), free-tier counting (an attached letter spends one of the three; the fourth returns 402
while the question is still answered), and allowances per plan. Live: attach the sample summons, accept "Count
the deadline", Save, and see the same date in the card, on the letter and in Case; run the summons walkthrough
to the Polish draft and copy it; confirm no outbound request other than to Dossierly's own API; use up a free
account's ten questions and see the limit card while Look and the deadline pages still work.

### S4. Call visuals (blocked until voice is back, §7)

| Codex | Opus |
|---|---|
| `SHOW`, `POINT`, `GUIDE` parsing and validation in `AgentMode`; `visual` and `page` events; voice guards before speech; drafts instead of direct writes; the idempotent call message; `mode: "voice"` turns for hold to talk | call provider above the pages; the visual stack; the floating window; hold-to-talk screen; the saved call card; countdown card motion |

Checks: scripted tests for every `SHOW` kind, an invalid id (no card, the screen sentence not spoken), a
non-ledger date in a sentence (not spoken) and a doubled hang-up (one message). Live, with a synthetic
microphone: "When is my reply due?" shows the card with the deadline page's date and the quoted article; moving
to Case keeps the call in the window; "bye" ends after the audio; with speech off, hold to talk returns text.

### S5. Remaining walkthroughs, search, readiness

Codex: `search_official`, `add_person` and `change_notice` drafts, the admin usage row, prompt caching if its
price is confirmed. Opus: the four later walkthroughs, their targets and copy. Then a readiness round on the live
site (every P0 and P1 flow, its states, a stranger reaching a counted deadline) before `ASSISTANT_MODE=on`.

## 7. Risks, and what needs Gabriel

| Risk | Handling |
|---|---|
| Guards in four languages miss a phrasing | facts travel as blocks and tokens, so a missed phrase cannot carry a wrong date or article; phrase lists are data, tested both ways, and each live miss becomes a test |
| A person's chat reaching another person | content only in the person's DO; isolation tests and a live step in S1; a Claude verifier, not Codex |
| Haiku is weak at tools or wording in hi, uk, ta | measured in S1 before any real account; one config line moves turns to Sonnet |
| Mila slides into advice during "answer a summons" | the draft stays on the existing route and its `TAX_NO_ADVICE` rule; G2 and the flagged-question path ship in S1, before any walkthrough |
| The reflow breaks a page at some width | container queries on a dozen rules, checked at five widths; undo is the float class |
| Chat spend starves letter reading | `assistant_usd` sub-cap and per-account allowances |
| Voice budget | OpenAI carries speech first (prepaid credit, small); ElevenLabs' 4,000-character daily cap now only limits it as a fallback; S4 is built last |

**Needs Gabriel (spend and pricing only):**
1. **Pricing.** The allowances in §4.7 (10, 60 and 120 questions a day; free users' attached letters counting
   toward their three). The build uses them behind the flag; nothing public changes until he confirms.
2. **Turning Mila on for everyone** (`ASSISTANT_MODE=on`). It changes what real users see and starts real spend.
   Until then only tagged test accounts see her.
3. **One model comparison, up to US$5**, to choose Haiku or Sonnet for turns (S1). If he prefers Sonnet without
   a test, a turn costs about US$0.034 instead of US$0.0017 and the US$5 daily cap would need to rise.
4. **Voice.** Settled 30 Nov 2026: OpenAI first, then Gemini, ElevenLabs and Sarvam as fallbacks. S4 no longer
   waits on the ElevenLabs invoice; OpenAI credit (US$10 on 30 Nov) is the limit to watch.

Checked before asking: `docs/models.md`, `src/lib/config.ts`, `src/lib/billing/plans.ts`, the Foundation brief of
30 Nov (the open ElevenLabs ask). Everything else is decided, with its undo in §0.

## Appendix: what today's code does that this plan changes

- `dossierly:chat:v1` (`useAgentChat.ts`) is one browser key for every account and person, so one person's Ask
  thread shows while another person's case is open on the same device. S1 replaces it with server chats.
- `/api/chat` sends the case context to the model unmasked (`src/lib/chat/stream.ts` bypasses `runModel`), trusts
  the history the client sends, and streams the answer unguarded. S1's turn masks, loads history itself and guards.
- Talk writes model-typed dates to the case (`AgentMode.actions`, the `DEADLINE:` line) and speaks with no guard.
  S4 changes both; if voice returns before S4, the owner session should bring that one change forward.
- `/api/agent/*` and `src/lib/agent` are the onboarding ask queue, which is why this work is named `assistant`.
- `wrangler.jsonc`'s default environment is dossierly.cosmiclan.com; the named target is `--env larinova` only.
