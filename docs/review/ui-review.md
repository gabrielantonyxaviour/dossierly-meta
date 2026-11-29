Snapshot: working tree at 03:20 IST, including the owner's uncommitted edits up to 03:14. `npx tsc --noEmit` passes; nothing was run in a browser, so every finding is from reading the code. The block, ref, suggestion and timestamp shapes and the hi/uk/ta keys were fixed in those edits and are left out. Short paths are under `/Users/gabrielantonyxaviour/Documents/hackathons/dossierly-assistant/`.
**1. Correctness: a turn in flight is lost when the chat section unmounts, and the dead instance still writes to the store**
`/Users/gabrielantonyxaviour/Documents/hackathons/dossierly-assistant/src/components/app/assistant/useThread.ts:38-54, 71-84`; `MilaSheet.tsx:73, 100-102`; `MilaProvider.tsx:51`
- **What breaks:** turn state lives in the component and the hook has no unmount cleanup. Closing the sheet, opening "Your chats", navigating to a no-sheet route or opening a full-screen flow drops the working line and the reply. The orphaned closure still passes `gen.current !== mine` and calls `mila.setThread()`.
- **Scenario A:** at 390, ask in chat T1, close the sheet to see the letter, reopen two seconds later. The history reloads without the question (the server saves at the end) and the reply never appears. Asking again can return `thread_busy`.
- **Scenario B:** on Priya's case, ask in a new chat, close the sheet, tap "Back to mine". The late reply writes Priya's new thread id into the holder's store and sessionStorage, so the holder sees "That chat isn't in this case".
- **Fix:**
```ts
let settling: Promise<unknown> | null = null;            // module scope: a turn that outlived its section
useEffect(() => () => { gen.current += 1; }, []);        // a dead instance never touches the store
// load effect: read the saved chat only after that turn has saved
(settling ?? Promise.resolve()).then(() => assistantApi.thread(threadId)).then(/* as now */)
// send
const run = runTurn(/* … */); const done = run.then(() => null, () => null);
settling = done; void done.then(() => { if (settling === done) settling = null; });
const final = await run;
```
Also keep the section mounted while closed (`<aside hidden={!open}>` plus `.as-sheet[hidden]{display:none}`) so the working line survives a close.
**2. Correctness: skeleton stuck forever when returning to the chat that was on screen**
`/Users/gabrielantonyxaviour/Documents/hackathons/dossierly-assistant/src/components/app/assistant/useThread.ts:41-42`
- **What breaks:** `shown.current` still names T1 after its messages were cleared, so the effect returns without fetching.
- **Scenario:** T1 is open, click T2 in the rail, click T1 again before T2 loads (or after T2 fails or 404s). `shownId` is null, no fetch runs, and `loading` stays true.
- **Fix:**
```ts
if (shown.current === threadId) return;
shown.current = null;      // the earlier chat is off screen; coming back must read it again
```
**3. Correctness: a missing chat is a dead end**
`/Users/gabrielantonyxaviour/Documents/hackathons/dossierly-assistant/src/components/app/assistant/useThread.ts:51, 67`; `ChatSection.tsx:62, 107`
- **What breaks:** the note says "Start a new one below", but `send` still posts the missing `thread_id`. The server answers `not_in_case`, which has no Retry, and the restored draft fails again on every Enter.
- **Scenario:** S1 live check 3, `/app/chat?t=<the other person's chat>`, then type a question. The same happens for a chat deleted in another tab or a thread id restored from sessionStorage after an account change.
- **Fix:**
```ts
thread_id: missing ? undefined : threadId ?? undefined,     // :67, add `missing` to the deps
if (err.code === "not_in_case") setMissing(true);           // in the catch at :86
```
**4. Correctness: reloading while viewing another person's case wipes the open chat and rewrites `?t=`**
`/Users/gabrielantonyxaviour/Documents/hackathons/dossierly-assistant/src/components/app/assistant/MilaProvider.tsx:28-32`
- **What breaks:** during hydration `useActivePerson()` returns the server snapshot "me", so `last` is "me". The real selection then arrives, the effect reads it as a switch, and `resetForPerson()` clears and persists a null thread.
- **Scenario:** helper on Priya's case with the sheet on chat T reloads and gets an empty sheet. `/app/chat?t=T` becomes `/app/chat`. This fails live check 2 for any non-holder.
- **Fix:**
```ts
const last = useRef<string | null>(null);
useEffect(() => {
  const now = getActivePerson();        // the tab's real selection, not the hydration snapshot
  if (last.current !== null && last.current !== now) mila.resetForPerson();
  last.current = now;
}, [person]);
```
**5. Correctness: the chat list can show the previous person's chats**
`/Users/gabrielantonyxaviour/Documents/hackathons/dossierly-assistant/src/components/app/assistant/ThreadList.tsx:12-27`
- **What breaks:** `threads` is not cleared on a person change and responses have no sequence guard.
- **Scenario:** on `/app/chat` in Priya's case, tap "Back to mine". Priya's titles stay until the holder's list arrives. They stay for good if that request fails, or if Priya's in-flight response lands last. Search responses can also arrive out of order.
- **Fix:**
```ts
const seq = useRef(0);
const load = useCallback(() => { const mine = ++seq.current;
  assistantApi.threads({ q: q.trim() || undefined, page })
    .then((r) => { if (seq.current === mine) { setThreads(r.threads); setFailed(false); } })
    .catch(() => { if (seq.current === mine) setFailed(true); }); }, [q, page]);
const [seenPerson, setSeenPerson] = useState(person);
if (seenPerson !== person) { setSeenPerson(person); setThreads(null); setFailed(false); }
```
**6. Contract: Stop means "discard" on the client and "finish and save" on the server**
`/Users/gabrielantonyxaviour/Documents/hackathons/dossierly-assistant/src/components/app/assistant/useThread.ts:40, 85-97`; `src/app/api/assistant/turn/route.ts:35-56` (comment at :41); `src/lib/assistant/turn.ts:128`
- **What breaks:** an aborted or dropped turn can still be saved and charged on the server.
- **Scenario:** Stop, then Retry. The chat ends up with the question twice (seen after a reload), or the retry gets `thread_busy`. A stopped first message leaves an orphan chat, and two questions are spent.
- **Fix (server):**
```ts
let gone = false;                                   // route.ts
new ReadableStream({ async start(c) { /* runTurn({ …, cancelled: () => gone }, …) */ }, cancel() { gone = true; } });
if (deps.cancelled?.()) throw new TurnError("Stopped", "invalid", 499);   // turn.ts before save(); the catch refunds
```
On the client, also dispatch `dossierly:mila-threads` after `stopped`, `closed` and `offline`.
**7. Correctness: Retry leaves the restored question in the composer**
`/Users/gabrielantonyxaviour/Documents/hackathons/dossierly-assistant/src/components/app/assistant/ChatSection.tsx:88-92, 118`
- **Scenario:** a `rate_limited` failure puts the text back and shows Retry. Retry succeeds, the composer still holds the question, and Enter sends it a second time.
- **Fix:** `onRetry={() => { if (draft === chat.failure?.text) setDraft(""); chat.retry(context); }}`
**8. Correctness: the "Ask about this" question comes back on every remount**
`/Users/gabrielantonyxaviour/Documents/hackathons/dossierly-assistant/src/components/app/assistant/store.ts:64-71`; `ChatSection.tsx:81`
- **What breaks:** `draft` and `nonce` are never consumed, and the initialiser refills from them.
- **Scenario:** send the seeded question, close and reopen Mila (or go to Chats and back, or open `/app/chat`). The same question is typed again each time.
- **Fix:**
```ts
clearDraft() { if (state.draft) set({ draft: "" }); },          // store.ts; nonce stays
const [draft, setDraft] = useState(seed);                        // ChatSection.tsx
useEffect(() => { if (seed) mila.clearDraft(); }, [seed, nonce]);
```
**9. Correctness and spec §3.10: a failed open has no Retry and shows the empty state**
`/Users/gabrielantonyxaviour/Documents/hackathons/dossierly-assistant/src/components/app/assistant/useThread.ts:52`; `ChatSection.tsx:66, 101, 125`; `MilaPage.tsx:70`
- **What breaks:** the load failure carries `text: ""`, so the Retry button never renders and `retry()` does nothing. `fresh` turns true, so the greeting and prompts show over a saved chat. Prompts are also clickable while a chat loads.
- **Also:** server HTML for `/app/chat?t=…` shows the new-chat greeting until hydration, which lesson 32 rules out.
- **Fix:**
```ts
const [again, setAgain] = useState(0);                 // add to the load effect's deps
if (failure?.code === "load") { setFailure(null); setAgain((n) => n + 1); return; }   // first line of retry()
// ChatSection
const opening = booting || chat.loading || chat.failure?.code === "load";
const fresh = !opening && !chat.missing && chat.messages.length === 0 && !chat.pending;
{retryable && (f.text || f.code === "load") && <button …>}        prompts={fresh ? … : []}
// MilaPage: booting={!arrived && !!params.get("t")}, with `arrived` set in the seed effect
```
**10. Contract: the sample case's `thread_id: "sample"` is treated as a real chat**
`/Users/gabrielantonyxaviour/Documents/hackathons/dossierly-assistant/src/components/app/assistant/useThread.ts:78-80`; `src/lib/assistant/turn.ts:98`; `src/app/api/assistant/threads/[id]/route.ts:16`
- **Scenario:** in the sample case the first reply stores "sample" as the open chat (and `?t=sample`). Any remount or reload then fetches it, gets 404, and replaces the conversation with "That chat isn't in this case". The spec's "Sample case: chats here are not saved." line does not exist.
- **Fix:**
```ts
const tid = final.thread_id === "sample" ? threadId : final.thread_id;   // nothing was saved: keep it local
shown.current = tid; setShownId(tid); if (tid !== threadId) mila.setThread(tid);
```
**11. Contract: chat rows append the server's English or raw origin label**
`/Users/gabrielantonyxaviour/Documents/hackathons/dossierly-assistant/src/components/app/assistant/ThreadList.tsx:48`; `usePrompts.ts:24`; `src/lib/assistant/page-context.ts:39, 60`
- **What breaks:** the server stores the English page title, or the stage id, as `originPage.label`. Rows read "Permit stage · waiting", "Plans · Plan", "This screen · This page". In hi, uk and ta every non-entity row gets an English suffix.
- **Fix:** `const op = th.originPage; label(op && (op.entity && op.entity.kind !== "stage" ? op : { page: op.page }))`
**12. Contract: remaining mismatches**
`/Users/gabrielantonyxaviour/Documents/hackathons/dossierly-assistant/src/components/app/assistant/ChatSection.tsx:15-19`; `api.ts:72-73`; `pages.ts:2-19`; `src/lib/assistant/turn.ts:51-54`; `src/lib/assistant/store.ts:141`
- **Error codes:** `thread_busy`, `chat_full`, `invalid` and `model_error` have no entry. `chat_full` shows a Retry that can never succeed. `chat_limit` is not in `CODES`, so the 201st chat reads "Something went wrong on our side".
- **Error event:** `left_today` is dropped, and `final` is cast without `finalEventSchema.safeParse`.
- **Page ids:** all ids are valid, but `pages.ts` duplicates the registry. The client maps `/app/case/<anything>` to "case" and `/app/look/<anything>` to "look" where `pageForPath` says "other" (lesson 37).
- **Fix:**
```ts
thread_busy: "errBusy", chat_full: "errFull",       // new copy, a New chat button, not retryable
throw Object.assign(new Error(String(parsed.error)), { code: parsed.code, leftToday: parsed.left_today, status: 200 });
export { pageForPath as routePage } from "@/lib/assistant/registry/pages";
```
**13. Spec §3.10: `/api/assistant/status` is never called**
`/Users/gabrielantonyxaviour/Documents/hackathons/dossierly-assistant/src/components/app/assistant/api.ts:27`; `useThread.ts:24, 81`; `ChatSection.tsx:126`
- **What breaks:** "N questions left" is unknown until a turn completes on this mount. The locked card exists only while a `daily_limit` failure is on screen.
- **Scenario:** an account at zero opens Mila, sees a normal composer, types, fails. Switching chat or reopening unlocks it again.
- **Fix:**
```ts
useEffect(() => { let live = true;
  assistantApi.status().then((s) => { if (live) setLeftToday(s.leftToday); }).catch(() => {});
  return () => { live = false; }; }, [person]);
if (err.code === "daily_limit") setLeftToday(0);     // catch;  ChatSection: locked={chat.leftToday === 0}
```
**14. Spec, S1 live checks 2 and 5: three things the checks name are not built**
`/Users/gabrielantonyxaviour/Documents/hackathons/dossierly-assistant/src/components/app/assistant/ThreadList.tsx:73`; `MilaSheet.tsx:101`; `MilaPage.tsx:68, 74`; `useThread.ts:47`; `src/app/app/layout.tsx:35`
- **"This page" filter:** `ThreadList` takes `page`, but no caller passes it and there is no toggle.
- **"From: Letter … · Open the page":** the copy (`fromPage`, `openPage`) and `.as-page-origin` exist, but nothing renders them, and `r.thread.originPage` is discarded.
- **`?assistant=off`:** nothing reads the parameter.
- **Fix:**
```tsx
<ThreadList compact page={onlyHere ? here : undefined} … />    // plus a "This page" Pill toggle
setOrigin(r.thread.originPage);                                // useThread; ChatSection renders .as-page-origin
<MilaProvider enabled={assistant && !tabOff}>                  // tabOff: ?assistant=off read once, kept in sessionStorage
```
**15. Accessibility: closing loses focus, and Escape works only inside the textarea**
`/Users/gabrielantonyxaviour/Documents/hackathons/dossierly-assistant/src/components/app/assistant/store.ts:64-69`; `MilaComposer.tsx:85`; `MilaSheet.tsx:83`; `ThreadList.tsx:41`
- **Scenario:** press Escape with focus on a header button or the Chats search and nothing happens. After Close, focus drops to `<body>`. Spec §3.2 asks for both.
- **Fix:**
```ts
let opener: HTMLElement | null = null;
// open(): if (!state.open && typeof document !== "undefined") opener = document.activeElement as HTMLElement | null;
close() { set({ open: false }); persist(); if (opener?.isConnected) opener.focus(); opener = null; },
// <aside onKeyDown={(e) => { if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector(".ui-sheet-root")) mila.close(); }}>
// ThreadList.tsx:41: if (e.key === "Escape") { e.preventDefault(); setMode("idle"); }
```
**16. Accessibility: replies are not announced, and the grip and resize edge are pointer-only**
`/Users/gabrielantonyxaviour/Documents/hackathons/dossierly-assistant/src/components/app/assistant/ChatSection.tsx:52, 106`; `MilaSheet.tsx:36-58, 75-80, 88-89`
- **Live region:** `aria-live` is on a node inserted with its content and marked `aria-busy`, so it is not announced. The transcript has no live region.
- **Handles:** a keyboard user below 1024 cannot switch half and full. The separator has no `tabIndex`, value or arrow keys.
- **Resize robustness:** there is no pointer capture or `pointercancel`. Releasing outside the window keeps the panel resizing, and the drag selects page text.
- **Fix:**
```tsx
<div className="as-thread" role="log" aria-live="polite" aria-relevant="additions text">
<div className="as-bot" role="status">                         {/* drop aria-busy */}
<button type="button" className="as-grip" aria-label={…} onClick={(e) => { if (e.detail === 0) mila.setSnap(snap === "half" ? "full" : "half"); }} {...grip.handlers}>
<div className="as-resize" role="separator" tabIndex={0} aria-valuemin={PANEL_MIN} aria-valuemax={PANEL_MAX} aria-valuenow={clampWidth(width)}
  onKeyDown={(e) => { if (e.key === "ArrowLeft") mila.setWidth(width + 16); if (e.key === "ArrowRight") mila.setWidth(width - 16); }}
  onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); /* move, up, cancel on the element */ }} />
```
**17. Layout, 1024 to 1440: the float covers the page's primary action, and the dock has no container queries**
`/Users/gabrielantonyxaviour/Documents/hackathons/dossierly-assistant/src/components/app/assistant/assistant.css:5-7, 29-33`; `MilaSheet.tsx:84`; `home.css:4`; `case.css:108`; `ready.css:11`; `photo.css:28, 41`; `look.css:35, 114`; `plan.css:12`
- **Float, 1024 to 1279:** the panel is fixed over the page with no reflow. At 1024 it covers x 664 to 1024 and the right-aligned desktop primary button sits at about 788 to 988. At 1279 with the default width the button is still covered. Live check 6 expects reflow at 1024 and `elementFromPoint` to hit that button.
- **Dock, from 1280:** main is 456 to 616 px wide while those eight viewport rules still fire. The repo has no `@container` rule, so `container-type` on `.sh-main` does nothing useful.
- **Risk:** in engines where `container-type` still implies layout containment, a `Sheet` opened inside main while Mila is docked would anchor to main and paint under the panel. I did not test this.
- **Fix:**
```css
.sh-main { container: main / inline-size; }                    /* always, once rules use it */
@container main (min-width: 760px) { .hm-grid { grid-template-columns: minmax(0,1.15fr) minmax(0,1fr); gap: var(--s-7); } }
@container main (min-width: 768px) { .kc { … } .rd-top { … } .ph-spec { … } .ph-ticks { … } }
```
Then dock from 1024 as the spec says. If the float stays, remove `container-type` and change check 6.
**18. Layout: `/app/chat` overflows under the person bar and ignores the bottom safe area**
`/Users/gabrielantonyxaviour/Documents/hackathons/dossierly-assistant/src/components/app/assistant/assistant.css:108, 172`; `src/components/app/AppShell.tsx:127`
- **What breaks:** `.as-page` is `100dvh` below the sticky `PersonBar`. In someone else's case the page is about 40 px taller than the screen, the composer's foot is below the fold, and after scrolling the bar covers the page header.
- **Also:** on phones this route has no tab bar and the composer has no `env(safe-area-inset-bottom)`. The old `.ac-composer` had it.
- **Fix:**
```css
.sh-main:has(.as-page) { display: flex; flex-direction: column; height: 100dvh; }
.as-page { height: auto; flex: 1; min-height: 0; }
.as-page .as-composer { padding-bottom: calc(var(--s-3) + env(safe-area-inset-bottom)); }
```
**19. Layout, 390 and 820: the open sheet hides the action bar and tab bar, and there is no peek snap**
`/Users/gabrielantonyxaviour/Documents/hackathons/dossierly-assistant/src/components/app/assistant/assistant.css:17-22`; `MilaSheet.tsx:36-58`; `store.ts:8`
- **What breaks:** the sheet (z 60, 55dvh) sits over `.ui-actionbar` (35) and the tab bar (40). Main's bottom padding does not grow, so the last 55dvh of a page cannot scroll clear.
- **Scenario:** on a letter with Mila open, `elementFromPoint` at the primary button returns the sheet. Spec §3.2 lists peek and handle-only; only half and full exist.
- **Fix:**
```ts
export type Snap = "peek" | "half" | "full";   // down: full → half → peek → close; up: peek → half → full
```
```css
.as-sheet--peek { height: min(11rem, 40dvh); }
@media (max-width: 1023px) { .sh:has(.as-sheet) .sh-main { padding-bottom: calc(min(11rem, 40dvh) + 28px); }
  .sh:has(.as-sheet--peek) .ui-actionbar { bottom: min(11rem, 40dvh); } }
```
Also add `data-snap={snap}` on the aside (§4.2 DOM contract).
**20. Correctness, minor: the sidebar's Mila button toggles nothing on routes without a sheet, and the shortcut handler can throw**
`/Users/gabrielantonyxaviour/Documents/hackathons/dossierly-assistant/src/components/app/AppShell.tsx:60-67`; `src/components/app/assistant/MilaProvider.tsx:35`
- **Scenario:** at 1024 or wider on `/app/call`, `/app/counter/live` or `/app/rehearse/live`, clicking "Mila ⌘J" flips and persists `open` with `aria-expanded="true"` and no panel. The panel then pops open on leaving the route.
- **Also:** autofill keydown events have no `key`, so `e.key.toLowerCase()` throws in the window listener.
- **Fix:**
```tsx
if (!on || isActive(path, item) || noSheet(path)) return <SideLink … />;
if (e.key?.toLowerCase() !== "j" || …) return;
```
