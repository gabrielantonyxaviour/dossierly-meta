import "./tax-test-guard";
import { expect, it } from "vitest";
import { letterDeadlineTitle } from "@/lib/case/letter-title";
import { caseClient } from "@/lib/case/client";
import { taxDraft } from "@/lib/legal/tax/draft";
import { isDocumentRequest } from "@/lib/legal/tax/requests";

it.each(["złożenie wyjaśnień", "stawiennictwo", "uzupełnienie", "wyjaśnienie", "podpisanie umowy",
  "osobiste stawiennictwo", "złożenie pisemnych wyjaśnień dotyczących deklaracji PIT", "Sign the agreement",
])("includes the requested action in the draft body: %s", async (ask) => {
  expect(isDocumentRequest(ask)).toBe(false);
  const snap = await caseClient(crypto.randomUUID()).snapshot();
  const { drafts } = taxDraft({ title: "Request", extractedFields: { asks: ask, office: "Urząd Skarbowy" } }, snap);
  expect(drafts[0].body).toContain(ask);
  expect(drafts[0].body).not.toContain("Załączniki:");
  expect(drafts[0].title).toContain("Urząd Skarbowy");
});

it.each(["zaświadczenie", "umowa", "odpis", "wyciąg", "kopia", "PIT-37", "deklaracja", "akt notarialny",
  "Przedłożenie kopii paszportu", "Złożenie deklaracji PIT", "odpis aktu małżeństwa", "Certified translation",
])("recognizes a document requested as an attachment: %s", (ask) => {
  expect(isDocumentRequest(ask)).toBe(true);
});

it("keeps both the substantive request and sender in a short deadline title", () => {
  const sender = "Mazowiecki Urząd Wojewódzki";
  const title = letterDeadlineTitle({ subject: "Summons", sender: `${sender} ${"Wydział ".repeat(20)}`,
    ask: `Give explanations about ${"income ".repeat(30)}` });
  expect(title).toContain(sender);
  expect(title).toContain("Give explanations about");
  expect(title.length).toBeLessThan(80);
});
