import { incomingTitle } from "../case/letter-title";
import { caseClient, CaseClientError } from "../case/client";
import { canReceive } from "../inbound/eligibility";
import type { DraftLetter } from "../legal/tax/evidence";
import type { CaseSnapshot } from "../case/types";
import { commitFindings, letterIdFor, sourceFields } from "../onboarding/commit";
import { isolateLetterFacts, type Finding } from "../onboarding/findings";
import { ApiError } from "../server/http";
import type { ConnectionsEnv } from "../server/connections/types";
import { claimCall, claimMessage, finishMessage, recordCall } from "./state";
import { asksOf, deadlineOf, deadlinePatch, draftDoc, eventId, isActionable, letterDoc, stableDocId, urgency, type Draft } from "./letter";
import { upsert } from "./write";
import type { Deps, WatchItem } from "./types";
import { reviewAfterNewLetter } from "@/lib/strategist";

export type AccountCtx = {
  accountId: string; userId: string; personId?: string; since: number; demo: boolean; email: string | null;
};

const code = (e: unknown) => (e instanceof ApiError || e instanceof CaseClientError ? (e.code ?? `http_${e.status}`) : e instanceof Error && "code" in e ? String((e as { code: unknown }).code) : "internal").slice(0, 60);

/** Claim, read, write the case, then (only then) notify. Returns null when the message belongs to another run or is not new. */
export async function processMessage(env: ConnectionsEnv, deps: Deps, a: AccountCtx, messageId: string): Promise<WatchItem | null> {
  const attempt = await claimMessage(env, a.accountId, messageId, deps.now(), a.personId);
  if (attempt === null) return null;
  const item: WatchItem = { messageId, subject: "", letterDocId: null, deadlineId: null, draftIds: [], called: false };
  try {
    const msg = await deps.read(env, a.accountId, messageId);
    item.subject = msg.subject;
    const receivedMs = Date.parse(msg.receivedAt);
    if (receivedMs < a.since) {
      await finishMessage(env, a.accountId, messageId, deps.now(),
        { status: "skipped", receivedAt: receivedMs }, a.personId);
      return null;
    }
    const c = caseClient(a.userId, env);
    const before = await c.snapshot();
    if (attempt === 1 && before.events.some((e) => e.id === eventId(messageId))) {
      await finishMessage(env, a.accountId, messageId, deps.now(),
        { status: "skipped", receivedAt: receivedMs }, a.personId);
      return null;
    }
    const reading = await deps.readMail(env, a.userId, msg, { fullName: before.profile.fullName, language: before.profile.preferredLanguage });
    if (!reading.relevant) {
      await finishMessage(env, a.accountId, messageId, deps.now(), { status: "done", receivedAt: receivedMs }, a.personId);
      return null;
    }
    // Reading and drafting can outlast a deletion. Recheck before writing either result.
    if (!(await canReceive(env, a.accountId, a.personId))) return null;
    const findings = isolateLetterFacts(reading.findings);
    const sourceId = letterIdFor(messageId);
    const filedSource = findings.some((f) => f.kind === "document" && f.id === sourceId);
    const letterId = filedSource ? sourceId : await stableDocId("ltr", messageId);
    await commitWithCalendar(env, deps, a, findings, letterId);
    const asks = asksOf(findings);
    const snap = await c.snapshot();
    const filed = snap.documents.find((d) => d.id === letterId);
    const ownSource = findings[0]?.source;
    const fields = {
      ...(filed?.extractedFields ?? (ownSource ? sourceFields(ownSource) : {})),
      sender: reading.sender || msg.from,
    };
    const title = ownSource ? incomingTitle(ownSource) : msg.subject;
    const letter = { ...filed, title, extractedFields: { ...fields, asks } };
    const out = await draftsFor(env, deps, a, msg, snap, asks, isActionable(findings), letter);
    if (!(await canReceive(env, a.accountId, a.personId))) return null;
    const now = new Date(deps.now());
    const dl = deadlineOf(findings);
    const document = letterDoc({
      id: letterId, title, msg, sender: reading.sender, asks,
      fields: { ...fields, ...(dl?.quote ? { deadlineQuote: dl.quote } : {}) },
    });
    await upsert(c, "documents", { ...document,
      ...(ownSource?.deadlineEvidence && !filed?.taxEvidence && !filed?.deadlineEvidence
        ? { deadlineEvidence: ownSource.deadlineEvidence } : {}) });
    if (dl) {
      await c.patch("deadlines", dl.id, deadlinePatch(letterId, now, a.demo));
      item.deadlineId = dl.id;
    }
    for (const d of out.drafts) {
      const id = await stableDocId("drf", messageId, d.kind);
      await upsert(c, "documents", draftDoc(id, d, letterId));
      item.draftIds.push(id);
    }
    const refs = [letterId, ...(dl ? [dl.id] : []), ...item.draftIds, ...findings.filter((f) => f !== dl).map((f) => f.id)].slice(0, 20);
    await upsert(c, "events", { id: eventId(messageId), type: "email_received", at: msg.receivedAt, summary: (reading.summary || `New letter from ${reading.sender || msg.from}: ${msg.subject}`).slice(0, 600), refs });
    item.letterDocId = letterId;
    await finishMessage(env, a.accountId, messageId, deps.now(),
      { status: "done", receivedAt: receivedMs, letterDocId: letterId }, a.personId);
    await notify(env, deps, a, item, { title, asks, sender: reading.sender || msg.from, findings, drafts: out.drafts, now });
    await reviewAfterNewLetter(env as never, a.userId);
    return item;
  } catch (e) {
    item.error = code(e);
    await finishMessage(env, a.accountId, messageId, deps.now(), { status: "failed", error: item.error }, a.personId)
      .catch(() => undefined);
    return item;
  }
}

/** Case writes always land; a calendar problem is retried once without the calendar and never blocks them. */
async function commitWithCalendar(
  env: ConnectionsEnv, deps: Deps, a: AccountCtx, findings: Finding[], letterId: string,
): Promise<void> {
  const ids = { userId: a.userId, accountId: a.accountId };
  const base = { findings, summaries: [] as never[] };
  let calendar = false;
  try {
    calendar = await deps.hasCalendar(env, a.accountId);
  } catch {
    /* no calendar information: write the case only */
  }
  try {
    await commitFindings(env, ids, { ...base, addToCalendar: calendar }, letterId);
  } catch (e) {
    if (!calendar || e instanceof CaseClientError) throw e;
    await commitFindings(env, ids, { ...base, addToCalendar: false }, letterId);
  }
}

async function draftsFor(env: ConnectionsEnv, deps: Deps, a: AccountCtx, msg: Parameters<Deps["draft"]>[2], snap: CaseSnapshot, asks: string, actionable: boolean, letter: DraftLetter) {
  if (!actionable) return { letterTitle: "", drafts: [] as Draft[] };
  try {
    return await deps.draft(env, a.userId, msg, snap, asks, letter);
  } catch {
    return { letterTitle: "", drafts: [] as Draft[] };
  }
}

async function notify(env: ConnectionsEnv, deps: Deps, a: AccountCtx, item: WatchItem, n: { title: string; asks: string; sender: string; findings: Finding[]; drafts: Draft[]; now: Date }): Promise<void> {
  const u = urgency(n.findings, n.now);
  if (a.demo) {
    if (!u.urgent || !u.dueDate) return;
    // The claim is the gate: overlapping ticks and retries can never place a second call.
    if (!(await claimCall(env, a.accountId, item.messageId, deps.now(), a.personId))) return;
    try {
      const r = await deps.call(env, { accountId: a.accountId, userId: a.userId, letter: { title: n.title, sender: n.sender, asks: n.asks, dueDate: u.dueDate, ...(u.deadlineId ? { deadlineId: u.deadlineId } : {}), prepared: n.drafts.map((d) => `${d.title} (draft)`), ...(item.letterDocId ? { letterDocId: item.letterDocId } : {}), draftIds: item.draftIds } });
      item.called = true;
      await recordCall(env, a.accountId, item.messageId, { callSid: r.callSid }, a.personId);
    } catch (e) {
      item.error = `call_${code(e)}`;
      await recordCall(env, a.accountId, item.messageId, { error: item.error }, a.personId).catch(() => undefined);
    }
    return;
  }
  if (a.email) item.emailed = await deps.email(env, a.email, { title: n.title, dueDate: u.dueDate ?? deadlineOf(n.findings)?.dueDate ?? null }).catch(() => false);
}
