import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { LetterStage } from "@/components/app/residence/LetterStage";
import { shortDate } from "@/components/app/residence/format";
import { CaseStore } from "@/lib/case/store";
import { memorySql } from "@/lib/case/memory-sql";
import { DRAFT_TITLES } from "@/lib/case/letter-drafts";
import { openLetterDeadline } from "@/lib/residence/stage";
import { letterPicker } from "@/lib/residence/letters";

vi.mock("@/components/app/shell/case-data", () => ({ useCaseData: () => ({ patchItem: vi.fn() }) }));

function screen(store: CaseStore) {
  return renderToStaticMarkup(createElement(LetterStage, { c: store.snapshot() }));
}

function incoming(store: CaseStore, id: string, fields: Record<string, string> = {}) {
  return store.create("documents", {
    id, kind: "letter", source: "email", title: id, extractedFields: fields,
  });
}

function deadline(store: CaseStore, source: string, dueDate: string, status = "open") {
  return store.create("deadlines", { title: "Reply to the office", triggeredBy: source, status, dueDate });
}

describe("residence letter screens", () => {
  it("selects the original with the earliest open deadline, even when that original also has a closed date", () => {
    const store = new CaseStore(memorySql());
    const first = incoming(store, "summons", { office: "Pomorski Urząd Wojewódzki" });
    const second = incoming(store, "correction");
    const tax = incoming(store, "tax", { authorityFamily: "tax" });
    incoming(store, "imported_reply", { draft: "Drafted last week" });
    store.create("documents", { id: "notice", source: "agent", kind: "letter", title: "Address change notice" });
    deadline(store, first.id, "2027-01-01", "done");
    deadline(store, second.id, "2027-01-29");
    const soon = deadline(store, first.id, "2027-01-15");
    for (const id of [tax.id, "imported_reply", "notice"]) deadline(store, id, "2027-01-02");
    const c = store.snapshot();
    expect(openLetterDeadline(c)?.id).toBe(soon.id);
    expect(letterPicker(c).map((d) => d.id)).toEqual([first.id, second.id]);
    const html = screen(store);
    expect(html).toContain("Pomorski Urząd Wojewódzki");
    expect(html).toContain(shortDate(soon.dueDate));
    expect(html).not.toContain(shortDate("2027-01-01"));
  });

  it("shows the forwarded sender, receipt date, asks and linked tasks while delivery is unknown", () => {
    const store = new CaseStore(memorySql());
    incoming(store, "forward", {
      office: "Mazowiecki Urząd Wojewódzki", sender: "Office correspondence desk",
      received: "2026-12-08", asks: "Send a stamped insurance certificate",
    });
    store.create("tasks", { letterId: "forward", title: "Confirm the insurer's reference", origin: "email" });
    const html = screen(store);
    expect(html).toContain("Office correspondence desk");
    expect(html).toContain(`Received ${shortDate("2026-12-08")}`);
    expect(html).toContain("Send a stamped insurance certificate");
    expect(html).toContain("Confirm the insurer");
    expect(html).toContain("Add the day this letter reached you and Dossierly counts the deadline.");
    expect(html).not.toContain(">Done<");
  });

  it("reads both saved drafts on reload and excludes other letters' replies", () => {
    const store = new CaseStore(memorySql());
    incoming(store, "scan");
    incoming(store, "other");
    deadline(store, "scan", "2027-01-07");
    for (const [id, kind, body] of [
      ["scan", "reply", "Załączam zaświadczenie."], ["scan", "institution", "Please issue a transcript."],
      ["other", "reply", "Different letter body."],
    ] as const) {
      store.create("documents", {
        kind: "letter", source: "agent", title: DRAFT_TITLES[kind],
        extractedFields: { triggeredBy: id, draft: body, to: "Correspondence office", subject: "Certificate" },
      });
    }
    const html = screen(store);
    expect(html).toContain("Załączam zaświadczenie.");
    expect(html).toContain("Please issue a transcript.");
    expect(html).toContain("Request to the institution");
    expect(html).not.toContain("Different letter body.");
    expect(html).not.toContain("Draft my reply");
    expect(letterPicker(store.snapshot())).toHaveLength(2);
  });
});
