import { expect } from "vitest";
import { POST as look } from "@/app/api/look/route";
import { POST as commit } from "@/app/api/look/commit/route";
import { GET as image } from "@/app/api/look/[lookId]/image/route";
import { POST as draft } from "@/app/api/letters/draft/route";
import type { CommitRequest, CommitResult, LookEvent } from "@/lib/look/types";
import { currentStage } from "@/lib/residence/stage";
import type { DraftOut } from "@/lib/watch/drafts";
import { draftReply, imageRequest, lookReply, summons, type LetterKind } from "./correspondence-fixtures";
import { forwardLetter } from "./correspondence-inbound";
import { inputText, jsonBlocks, streamEvents, withClaude } from "./correspondence-model";
import { json, type JourneySession } from "./session";

async function scan(session: JourneySession, kind: LetterKind, delivery?: CommitRequest["delivery"]) {
  const body = imageRequest(kind);
  const events = await withClaude((call) => lookReply(kind, call), async () =>
    streamEvents<LookEvent>(await look(session.req("/api/look", "POST", body))),
  );
  const read = events.find((e) => e.type === "read")?.read;
  if (!read) throw new Error("The photo route returned no reading");
  expect(read.letter?.dateOnLetter).toBe(summons[kind].date);
  expect(read.items.map((item) => item.text)).toEqual([summons[kind].quote]);
  expect(events.at(-1)).toMatchObject({ type: "stage", stage: "done" });
  const { lookId } = read;
  const bytes = await image(session.req(`/api/look/${lookId}/image`), { params: Promise.resolve({ lookId }) });
  expect(bytes.status).toBe(200);
  expect(Buffer.from(await bytes.arrayBuffer()).toString("base64")).toBe(body.image.split(",")[1]);
  const result = await json<CommitResult>(await commit(session.req("/api/look/commit", "POST", { lookId, delivery })));
  const snap = await session.snapshot();
  expect(snap.documents.find((doc) => doc.id === result.documentId)).toMatchObject({
    source: "scan", kind: "letter", extractedFields: { requested: summons[kind].ask },
  });
  expect(snap.tasks.filter((task) => result.taskIds.includes(task.id))).toMatchObject([
    { title: summons[kind].ask, dueDeadlineId: result.deadline?.id ?? null },
  ]);
  return result;
}

async function reply(session: JourneySession, kind: "formal" | "evidence", documentId: string) {
  const f = summons[kind];
  const response = await withClaude((call) => {
    expect(call.system).toContain("ready-to-send drafts");
    const asks = inputText(call).split("Asks (already extracted): ")[1]?.split("\n")[0];
    expect(asks).toBe(f.ask);
    return jsonBlocks(draftReply(f.enclosed, f.title, "Wydział Spraw Cudzoziemców"));
  }, async () => json<DraftOut>(await draft(session.req("/api/letters/draft", "POST", { documentId }))));
  expect(response.drafts).toHaveLength(1);
  expect(response.drafts[0]).toMatchObject({ kind: "reply", language: "pl", body: expect.stringContaining(f.enclosed) });
  const saved = (await session.snapshot()).documents.filter((d) => d.extractedFields.triggeredBy === documentId);
  expect(saved).toHaveLength(1);
  expect(saved[0]).toMatchObject({
    source: "agent", extractedFields: { language: "pl", draft: response.drafts[0].body },
  });
  const recursive = await draft(session.req("/api/letters/draft", "POST", { documentId: saved[0].id }));
  expect(recursive.status).toBe(404);
}

export async function readCorrespondence(session: JourneySession, extras = false) {
  const formal = await scan(session, "formal", extras
    ? { kind: "notice", firstNoticeDate: "2026-12-03" } : { kind: "delivered", date: "2026-12-03" });
  if (!formal.deadline || !formal.documentId) throw new Error("Missing formal summons deadline or scan");
  expect(formal.deadline).toMatchObject(extras
    ? { startDate: "2026-12-17", dueDate: "2026-12-28" } : { startDate: "2026-12-03", dueDate: "2026-12-10" });
  expect(currentStage(await session.snapshot())).toBe("letter");
  const documentIds = [formal.documentId];
  const deadlineIds = [formal.deadline.id];
  if (extras) {
    const evidence = await scan(session, "evidence", { kind: "electronic_unopened", arrivalDate: "2026-12-08" });
    if (!evidence.deadline || !evidence.documentId) throw new Error("Missing evidence summons deadline or scan");
    expect(evidence.deadline).toMatchObject({ startDate: "2026-12-23", dueDate: "2027-01-07" });
    expect(evidence.deadline.rule).toContain("42");
    const serviceSource = "https://eli.gov.pl/api/acts/DU/2026/3/text.pdf";
    expect(evidence.deadline.citations[0]).toMatchObject({
      label: expect.stringContaining("art. 42 ust. 2"), url: serviceSource,
    });
    expect((await session.snapshot()).deadlines).toEqual(expect.arrayContaining([
      expect.objectContaining({ triggeredBy: formal.documentId, dueDate: "2026-12-28" }),
      expect.objectContaining({
        triggeredBy: evidence.documentId, dueDate: "2027-01-07",
        computation: expect.objectContaining({ legalRefUrl: serviceSource }),
      }),
    ]));
    await reply(session, "evidence", evidence.documentId);
    const mail = await forwardLetter(session);
    documentIds.push(evidence.documentId, mail.documentId);
    deadlineIds.push(evidence.deadline.id, mail.deadlineId);
  }
  await reply(session, "formal", formal.documentId);
  const summonsToVisit = await scan(session, "visit");
  if (!summonsToVisit.appointmentId || !summonsToVisit.documentId) throw new Error("Missing fingerprint appointment");
  expect(summonsToVisit.deadline).toBeNull();
  expect((await session.snapshot()).appointments).toContainEqual(expect.objectContaining({
    id: summonsToVisit.appointmentId, at: "2027-01-12T09:30:00.000Z", prepTaskIds: summonsToVisit.taskIds,
  }));
  documentIds.push(summonsToVisit.documentId);
  return { appointmentId: summonsToVisit.appointmentId, documentIds, deadlineIds };
}
