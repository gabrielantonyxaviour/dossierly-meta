# Tax letters: engine contract and checks

The pure functions in `src/lib/legal/tax/index.ts` port Duly's non-UI tax engine.
They read no clock, make no network requests, and do not generate PDFs or ZIPs.
`computeTaxDeadline` accepts a delivery/start, an explicit day/week/month period or a fixed printed date,
the source clause, and optional letter/today dates. It returns dates, steps, citations, warnings,
remaining days (only with a supplied today), and posting text. A missing period or start yields no due date.
The shared calendar and holiday modules are reused, including Christmas Eve from 2025.

`buildCoverLetter` returns `{ pl, en, subject }`; `SEND_STEPS` covers post, e-US and in-person filing.
It lists supplied enclosures, without admissions or arguments about joint PIT eligibility, foreign marriages,
property regimes, correcting returns, appeals or payments. The issuing authority is kept as supplied:
an IAS director is not renamed a Naczelnik. Missing personal facts use placeholders.

`buildAdviserPack` accepts case people, tracked documents/statuses, timeline, open questions, source letters,
already masked letter text, source-file references and deadline inputs. It returns `{ data, summary }`.
Deadline calculations are recomputed from evidence. Original files are neither fetched nor included.
The caller remains responsible for masking `maskedText`; masking is not performed or verified by this builder.

## Routing and compatibility

New photo and email reads emit `authorityFamily`: `residence`, `tax`, or `other`.
Issuing headers recognise wojewoda/UdSC/WSC versus urząd skarbowy/IAS/KAS/e-US.
Tax letter types include explanations, documents, return corrections, opening proceedings, assessments,
checking activities and audits. Existing type fields are optional only to read old records and fixtures.
Records with no classification preserve the legacy residence default; new unidentified reads explicitly emit `other`.
An `other` issuer citing KPA uses KPA counting while retaining its `other` family. Recognised issuing headers override a mistaken model label.

Look commit uses `computeAuthorityDeadline`: residence uses the unchanged KPA engine; tax uses the new engine.
The old features day-count helper retains residence dates and translated step text, and routes tax to the new engine.
Tax family/type metadata is also saved with letter documents. New commit delivery variants include signed,
picked-up, not-collected, electronically opened and electronically unopened (with optional channel).
Unopened delivery uses `arrivalDate` for both engines. Residence defaults to e-Doręczenia and accepts only that
channel. Tax defaults to e-US. Older stored tax evidence with `sentDate` is read as `arrivalDate`.

Forwarded mail goes through `onboarding/extract.ts` and `buildFindings`, the same path used by inbound mail.
The forwarding timestamp is not treated as tax delivery. Without original delivery evidence, a period from
delivery creates a task to confirm the deadline details rather than a guessed deadline. A printed fixed date
or period from a known letter date can be calculated independently. Forwarded residence letters also retain their printed rule for later service confirmation.
Existing `runModel` calls and the content-origin/provider gate remain the only model path.

## Case UI contract

The endpoints use the authenticated case. They accept the ID of an incoming letter. An unknown ID,
a draft ID or another user's document returns HTTP 404 with `{ error, code: "letter_not_found" }`.
The draft and adviser-pack routes return HTTP 400 with `{ error, code: "invalid_request" }` for invalid input.

`POST /api/letters/delivery` accepts `{ documentId, delivery }`. Delivery uses the Look commit union, including
`delivered` and `electronic` with `date`, `notice` with `firstNoticeDate`, and the five receipt variants below.
The successful response is `{ deadline: { id, dueDate, startDate, steps, rule, citations } }`.
The case writes the receipt, linked deadline and completion of that letter’s delivery-confirmation task together.
Corrections reuse the deadline ID. Invalid input returns HTTP 400 with code `invalid_delivery`.
An absent or unusable rule returns HTTP 400 with code `no_deadline_rule`.

`POST /api/letters/draft` takes a JSON body `{ documentId: string }`. The tax success response is

```ts
type TaxDraft = {
  letterTitle: string
  drafts: [{ kind: "reply", title: string, to: string, subject: string, body: string, language: "pl" }]
  authority: "tax"
  sendSteps: string[]
}
```

The Polish reply uses the issuing office and reference on the letter. It numbers the office’s requests using their stored Polish wording when available and uses placeholders for missing facts. Sending instructions are in English.
Residence drafts retain their existing response and use the existing gated model call.

`GET /api/letters/adviser-pack?documentId=...` returns HTTP 400 with `{ error, code: "not_tax_letter" }`
for another issuer. Its JSON success response is

```ts
type Day = string // YYYY-MM-DD
type Delivery =
  | { kind: "signed" | "picked_up", date: Day }
  | { kind: "not_collected", firstNoticeDate: Day }
  | { kind: "electronic_opened", date: Day, channel?: "e_urzad_skarbowy" | "e_doreczenia" }
  | { kind: "electronic_unopened", arrivalDate: Day, channel?: "e_urzad_skarbowy" | "e_doreczenia" }

type DeadlineEvidence = {
  period: { amount: number, unit: "days" | "weeks" | "months" } | null
  from: "delivery" | "letter_date" | null
  quote: string
  fixedDate: Day | null
  delivery: Delivery | null
}

type AdviserPack = {
  data: {
    generatedAt: string // ISO timestamp
    case: {
      id: string, title: string, office: string | null, caseReference: string | null
      people: { id: string, label: string }[]
      documents: {
        id: string, title: string, docType: string, status: "needed" | "requested" | "received"
        ownerId: string | null, dueDate: Day | null, note: string | null
      }[]
      timeline: { at: Day, label: string, letterId: string }[]
      openTasks: { id: string, letterId: string, title: string, detail: string }[]
      openQuestions: string[]
    }
    letters: {
      id: string, title: string, office: string | null, caseReference: string | null, letterDate: Day | null
      summary: string, asks: string[], maskedText: string
      files: { id: string, name: string, contentType: string }[]
      deadline: DeadlineEvidence
      recordedDeadline: { dueDate: Day, rule: string | null, steps: string[] } | null
      calculation: {
        dueDate: Day | null, startDate: Day | null, deliveryDate: Day | null, daysLeft: number | null
        steps: string[], warnings: string[], rule: string, postingRule: string
        citations: { label: string, url: string, quote: string }[]
      }
    }[]
  }
  summary: string // plain text
}
```

The selected letter comes first. Older letters without original inputs retain their saved calculation in
`recordedDeadline`. The recomputed dates stay null where evidence is missing.

Incoming snapshot letters expose `extractedFields.authorityFamily` (`"residence" | "tax" | "other"`),
`extractedFields.letterType` (one of the seven tax kinds or `"other"`), and, when known, `office`,
`caseNumber` and `dateOnLetter` in the same object. The legal basis is saved in `extractedFields.legalBasis`.
Residence letters store the original counting inputs in `deadlineEvidence`. New tax documents carry
`taxEvidence: { deadline: DeadlineEvidence, asks: string[], asksLocal?: string[], requestedDocumentIds: string[] }`.
Deadlines carry `engine?: "kpa" | "ordynacja"`. Older rows are enriched on snapshot reads when their
source or rule identifies the engine. Manual dates can omit it. Tasks may carry `letterId`, and
appointments may carry `authorityFamily`. All open deadlines participate in the home next step.

## Choices retained from Duly

- Awizo: first notice is day zero; deemed delivery is notice +14, with no weekend/holiday shift.
  This assumes valid notices and no earlier collection; its conservative status is shown as a warning.
- Unopened electronic delivery: e-US placement +14 by default; explicitly selected e-Doręczenia arrival +15.
  Neither presumed delivery date is shifted. Earlier actual receipt replaces a presumption.
- Fixed dates remain as printed. If on a Saturday/day off, a warning also gives the possible §5 rolled date.
- Periods from the letter's own date are counted as written and flagged; no statutory reply period is inferred.
- Week terms use art. 12 §2 (matching weekday); month terms use §3 (matching date, clamped if necessary),
  followed by the §5 deadline shift. Year terms remain unsupported.
- Art. 12 §6 is posting/sending information, including EU universal-service post, the non-EU receipt condition,
  e-Doręczenia proof of receipt and keeping e-US filing proof. It is not a new submission integration.
- Art. 162 is a procedural fact only: seven days after the cause ceased, absence of fault, and the missed action
  together with the restoration request. It is surfaced on passed calculations with a caller-supplied today.
- Duly's PDF, ZIP, billing and persistence contracts are not copied. No new dependencies or migrations.
  The draft endpoint includes post, e-US and e-Doręczenia sending instructions.

## Legal source limits

Article extracts are copied verbatim from Duly's `docs/legal/deadline-rules.md` snapshot of 18 November 2026,
which cites Dz.U. 2026 poz. 622 as amended by poz. 846. These are paragraph extracts, not complete articles.
The art. 150 §4 quote is an excerpt. Duly's abbreviated §6 text contains omissions, so it is deliberately
exposed as explanatory posting text rather than an invented complete quotation.
The 2026 ELI text endpoints returned no readable text; ISAP returned human verification during this port.
The imported article metadata therefore says `verified: false`. No fresh current-text verification is claimed.

The e-US day-14 wording also appears in the original
[2022 amending act, art. 19 inserting KAS art. 35e ust. 10](https://eli.gov.pl/api/acts/DU/2022/1301/text.html).
That historical source supports the distinction but does not verify all amendments in force in November 2026.
Duly's current-law caveat is retained in the electronic-delivery warning. Fresh statutory verification is
**unenforced**; the calculations encode the requested Duly snapshot and its conservative choices.

## Acceptance checks for independent verification

Acceptance criteria for the independent verifier (results are recorded separately):

- `npx vitest run`: all existing tests unchanged plus tax day counts, weeks/months, holidays, warnings,
  authority dispatch, feature/mail/Look commit integration, reply text, pack data and validation.
- `npx tsc --noEmit -p .`: clean output and exit 0.
- `npx eslint` on all changed TypeScript files: clean output and exit 0.
- `git diff --check`: clean; no UI files, dependencies, model providers or migrations changed.
- New tax tests install a fetch guard: they exercise synthetic data without network calls.

Undo: revert the `Tax letters:` commit(s). No remote changes, migration, deploy or data backfill is involved.
