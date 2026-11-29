# Dossierly residence journeys

**The largest demo blockers affect families, official letters and business applicants.**
The Mehtas cannot open linked case files from their household.
Olena cannot enter the service information for unopened electronic mail or confirm that she sent her reply.
Nadia cannot select a business ground, and the summary shows 0 zł when the fee is unknown.

The nine scenario blocks live in [residence-journeys.test.ts](../tests/unit/residence-journeys.test.ts).
They use real email challenges, signed cookies, route handlers, the case and user Durable Object stand-ins,
and D1 migrations on Node SQLite. The email binding captures the one-time code. Fixture HTTP responses stand in
for Anthropic and Dodo. The tests reject unexpected fetches and check the provider and model for every model call.

A **Pass** below means a local route/readback or server-rendered check passed. A **Fail** identifies a
product gap that still affects the person. The tests can exercise a server action even when a screen lacks its control.
Screen checks use server rendering and source inspection. Browser interaction, live providers and government filing
are outside this run. Dates in the cases are Europe/Warsaw calendar days. Names, letters and decisions are fictional.

## 1. Ravi Shankar Iyer · first work permit in Kraków

| Step | Result | Observation |
|---|---|---|
| Email and setup | Pass | Nine steps resume. His Indian passport, visa and first application are recorded in his note. |
| Plan | Pass | 440 zł stamp duty + 100 zł card. Ravi pays both. File by Sat 20 Feb 2027. Start Sat 26 Dec 2026. |
| Prepare and file | Pass | Contract and employer annex ticked. The 1 Dec filing and case number persist. |
| Waiting | Fail | The waiting screen treats his unexpired visa as a residence card when describing travel. |
| Letter and reply | Pass | Delivered 3 Dec. Seven days gives 10 Dec. The Polish reply is linked to this scan. |
| Visit | Pass | Completing the deadline through the API reveals the 12 Jan appointment and its saved bring-list. |
| Decision and after | Pass | Approved 18 Jan, card collected 22 Jan. Home and After agree on the renewal date. |
| Delete | Pass | Cookie replay gets 401. Case items, personal D1 rows and uploaded scans are gone. |

## 2. Priya Natarajan · same-employer renewal in Warszawa

| Step | Result | Observation |
|---|---|---|
| Email and setup | Pass | Her renewal, unchanged job, employer and HR payment responsibility survive sign-in and setup. |
| Plan | Pass | File by 15 Jan 2027. Start 20 Nov 2026. Two transfers, 440 zł and 100 zł, with distinct recipients. |
| Prepare and file | Pass | Employer payment leaves both receipts on her checklist. Filing records 1 Dec. |
| Waiting, letter, reply | Pass | Waiting advances to Letter. The 3 Dec summons gives a 10 Dec deadline and Polish reply. |
| Visit | Pass | The January fingerprint notice opens Visit after the reply deadline is closed through the API. |
| Decision and after | Pass | Collection requires approval. Both dates and the work-reporting copy were checked. |
| Delete | Pass | Billing read count was two. Account, receipts, case and uploads were erased. |

## 3. Arjun, Kavya and Vihaan Mehta · family in Wrocław

| Step | Result | Observation |
|---|---|---|
| Sign up and set up | Pass | Three verified email accounts own three distinct case files. Arjun lists his wife and son. |
| Household fees | Pass | Arjun 440 + 100, Kavya 340 + 100, Vihaan 340 + 50. Six transfers total 1,370 zł. |
| Income and plan | Pass | Three people at 823 zł gives 2,469 zł/month. File by 1 Mar 2027. Start 4 Jan. |
| Age on son's own case | Fail | The API accepts under-16 and calculates 390 zł. His own setup summary still shows 440 zł. |
| Link the cases | Fail | A signed 399 zł Household year purchase creates roster slots. The slots contain names only. |
| Prepare and file | Pass | Sponsor has civil-status, translation and income items. Each case stores its own filing. |
| Waiting, letters, replies | Pass | All three independently receive a summons, a counted deadline and a Polish draft. |
| Visits | Pass | Each case has its own appointment and preparation tasks. |
| Decisions and after | Pass | Three approvals, three collections and three independent snapshots. |
| Delete | Pass | Erasing Arjun removes the billing roster. The other two cases still run and delete separately. |

## 4. Oksana Melnyk · full-time student in Poznań

| Step | Result | Observation |
|---|---|---|
| Email and setup | Pass | Uniwersytet im. Adama Mickiewicza persists. The note records full-time enrolment. |
| Plan | Pass | 340 zł stamp duty + 50 zł student card = 390 zł. File by 28 Feb 2027. Start 3 Jan. |
| Checklist | Pass | Insurance, housing, university and means. A generic certificate cannot auto-complete Annex 5. |
| File walkthrough | Fail | File skips the university's electronic signature. The MOS study sheet describes Annex 5. |
| Waiting, letter, reply | Pass | The case proceeds from filing to the 10 Dec deadline and a Polish reply. |
| Visit | Pass | The appointment and missing passport bring-task survive readback. |
| Decision and after | Pass | Approval leads to card collection and the non-work purpose-change guidance. |
| Delete | Pass | Two reads before erasure. The authenticated case and its personal data are gone. |

## 5. Karthik Subramanian · EU Blue Card renewal in Gdańsk

| Step | Result | Observation |
|---|---|---|
| Email and setup | Pass | The Blue Card, Pomorskie office, organisation and uncertain fee payer persist. |
| Plan | Pass | File by 12 Feb 2027. Start 18 Dec 2026. Two transfers, 440 zł and 100 zł. |
| Prepare and file | Pass | Qualifications, contract and employer annex appear. Filing puts the case in Waiting. |
| Letter and reply | Pass | Formal defect period, source scan and Polish reply remain linked. |
| Visit | Pass | Search uses the Gdańsk case and the appointment's 2027 year. Missing items save to the appointment. |
| Decision and after | Pass | Decision, collection and renewal-preparation date persist. |
| Delete | Pass | Personal case, reads and blobs are erased. |

The two Gdańsk accounts in the suite match the office's published transfer table.
[Gdańsk fees](https://wsc.gdansk.uw.gov.pl/pl/wskazowki/oplaty)

## 6. Olena Kovalenko · filed 3 September 2026 in Kraków

| Step | Result | Observation |
|---|---|---|
| Email and setup | Pass | Letter situation allows an unknown stay expiry. There is no invented file-by or start date. |
| Plan and filing | Pass | Work fee estimate is 540 zł. Recording her actual 3 Sep filing keeps the case in Waiting. |
| Paid access | Pass | Simulated One case checkout at the founding price of 99 zł. Signed webhook activates the plan. |
| Joint PIT for 2023 | Pass | Kraków tax office, awizo 4 Dec → service 18 Dec → due 4 Jan 2027 under Ordynacja. The residence reference, office and Waiting stage persist. The Polish reply, sending instructions and adviser pack refer to the tax letter. |
| Uncollected awizo | Pass | First notice 3 Dec → deemed service 17 Dec → nominal 24 Dec → due Mon 28 Dec. |
| Unopened e-Doręczenia | Pass | Arrived 8 Dec → service 23 Dec → nominal 6 Jan → due Thu 7 Jan. Article 42 persists. |
| Enter electronic service | Fail | Look asks only for inbox arrival and sends the mode for effective delivery. |
| Forwarded mail | Pass | MIME body states 8 Jan. Duplicate Message-ID creates one incoming original and one deadline. |
| Draft replies | Pass | Photo, insurance and fee receipt each have a Polish reply tied to the correct original. |
| Finish replying | Fail | Completing tasks leaves the deadline open. The route can close it, the detail screen cannot. |
| Visit | Pass | After API completion, the 12 Jan appointment takes priority. Its list and tasks persist. |
| Decision and delete | Pass | Approval, collection, After and erasure succeed. No original, reply or scan remains. |

The electronic calculation uses the day after the 14-day collection period. Paper notice uses the last storage day.
[Electronic Delivery Act, art. 42(2)](https://eli.gov.pl/api/acts/DU/2026/3/text/U/D20260003Lj.pdf)

## 7. Decisions · approval and refusal

| Step | Result | Observation |
|---|---|---|
| Sign up through visit | Pass | Two independent work cases repeat setup, fee checks, filing, letter, reply and visit. |
| Approved | Pass | Delivered 18 Jan 2027. Card collected 22 Jan. Reversed dates are rejected. |
| After | Pass | Card ends 28 Feb 2029. Home and After both show renewal preparation on 28 Nov 2028. |
| Record a job or address change | Fail | After displays 15-working-day and conditional 14-day guidance. No dated event entry. |
| Refused | Pass | 18 Jan service produces one open 1 Feb appeal. Home, Decision and the next-step route agree. |
| Retry and collect | Pass | A repeated refusal preserves a completed appeal. A refused applicant cannot collect a card. |
| After appeal expiry | Fail | Home clamps a negative day count to zero while Decision says the appeal period passed. |
| Delete | Pass | Both outcomes erase, including the refusal's deadline. |

## 8. Nadia Rahman · business activity

| Step | Result | Observation |
|---|---|---|
| Email and ground | Fail | Signup succeeds. GroundStep offers four choices. The test submits Other through the real API. |
| Plan inputs | Pass | The server retains Other, a business note, Kraków and the known expiry. |
| Fees and checklist | Pass | Unknown stamp duty has no transfer quote. No employment contract or employer annex appears. |
| Setup summary | Fail | PlanSummary formats the empty set of transfer lines as 0 zł. The actual cost is unknown. |
| File and wait | Pass | With an expiry of 20 Feb 2027, prep starts 26 Dec. Manual filing and Waiting work. |
| Letter, reply and visit | Pass | Generic case tools produce the deadline, Polish reply and fingerprint plan. |
| Decision and delete | Pass | Approval, card collection and deletion work for the stored Other ground. |

## 9. Interface languages · Ravi in Hindi, Ukrainian and Tamil

| Step | Result | Observation |
|---|---|---|
| Email and nine setup screens | Pass | Each email signup runs all nine steps with its locale cookie and preference. |
| Resume and display | Pass | Each step renders from saved D1 progress and the case profile with its translated heading. |
| Stage message keys | Pass | Literal call sites, computed keys, and lookup calls check raw en/hi/uk/ta catalogues. |
| Plan and file | Pass | Each gets 540 zł, the 20 Feb filing date and the same checklist. |
| Letter, visit, decision | Pass | Each locale repeats the scan, Polish reply, visit, approval and collection. |
| Delete | Pass | All three sessions fail replay after erasure. |

## Backend corrections

Paths below are relative to the repository. The journey assertions and focused regressions exercise these changes.

| File or files | Correction |
|---|---|
| `src/app/api/onboarding/route.ts` | A partially answered residence wizard could finish without its plan inputs. |
| `src/lib/residence/model.ts` | Count student and primary-child discounts. Return no quote for an unsupported ground. |
| `src/lib/residence/checklist.ts` | Stop assigning work documents to Other and auto-ticking Annex 5 from a certificate. |
| `src/lib/case/types.ts` | Store primary-applicant age eligibility and reject duplicate or reserved household IDs. |
| `src/lib/legal/mos-attachments.ts` | Align the study card amount and the two transfer recipients with Prepare. |
| `src/lib/residence/actions.ts` | Roster edits preserve the holder's fee ticks. Filing corrections preserve later stages. |
| `src/lib/residence/actions.ts` | Validate filing, decision and collection order. Preserve appeal status on retries. |
| `src/app/api/case/residence/route.ts`, `src/lib/case/{client,handler,store}.ts` | Apply an action in one DO transaction. |
| `worker/case-do.ts`, `src/lib/case/memory-sql.ts` | Roll back the decision if its appeal write fails. |
| `src/lib/residence/stage.ts` | A passport deadline no longer starts Letter. Sort appointments by the instant. |
| `src/lib/case/{next-step,warsaw}.ts` | Next-step hints follow File, Collection and After and use Warsaw dates. |
| `src/lib/legal/address-change.ts` | The address-change notice uses the case office or region instead of assuming Warszawa. |
| `src/lib/legal/deadlines.ts`, `src/lib/look/{types,commit}.ts` | Count and cite unopened electronic service. |
| `src/lib/look/commit.ts` | Link appointment tasks to the summons and keep later visit-plan tasks on recommit. |
| `src/lib/onboarding/findings.ts` | Request original service evidence for relative forward deadlines. Preserve stated dates. |
| `src/lib/onboarding/findings.ts` | An unreadable legal basis no longer labels every email summons a formal defect. |
| `src/lib/onboarding/commit.ts`, `src/lib/watch/process.ts` | Keep one incoming source and its Polish quote. |
| `src/lib/onboarding/commit.ts` | Save the Warsaw receipt date when an imported letter arrives after local midnight. |
| `src/app/api/letters/draft/route.ts` | Scope asks to the selected letter and save a linked draft. Reject drafts as inputs. |
| `src/app/api/visit-plan/route.ts`, `src/lib/visit/{plan,query}.ts` | Use Worker bindings, visit year and Warsaw visit day. |
| `src/app/api/{look,letters/read}/route.ts`, `src/lib/billing/letter-reads.ts` | Share the lifetime allowance and retry check. |
| `src/lib/look/{read,store}.ts` | Classify from the provider response. Remove partial or over-limit Look records. |
| `migrations/0014_letter_read_receipts.sql`, `src/lib/account/rows.ts` | Count accepted reads atomically and erase receipts. |

## Screen fixes for Claude

- **Family plan.** “Linked cases” opens one holder file. Distinguish a planning roster from access to a case.
  Use the profile household, billing roster and authenticated case ID to label each relationship.
- **Household After.** Dependants inherit the sponsor's renewal date. Show each confirmed expiry or “date unknown”.
  Each person's own decision.validUntil supplies the date.
- **Child's plan.** Standalone Vihaan is quoted 440 zł. Collect under-16 status and pass it into both fee
  calculations. Read from profile.under16 and feeLines.
- **Other ground.** Business cannot be selected. A stored Other shows 0 zł and zero transfers. Offer Other and show
  “confirm with office”. Map people by member ID. Read from permitType, stampDuty, feeLines.
- **Prepare fees.** “One transfer per person” contradicts the two fee rows. Both are presented as due before
  filing. Separate city stamp duty and card fee with office-specific timing. Read from FeeLine, FEE_ACCOUNTS, MOS
  attachment notes.
- **Study / File.** Paper certificate in Prepare. File omits the university step. MOS sheet opens study material on
  other grounds. Use permitType to show electronic Annex 5 from MOS_ATTACHMENTS_STUDY only for study permits.
- **MOS sheet.** Localized transfer text can override corrected recipients. Use city office for stamp, region for
  card. Read from mos locale attachment detail and MOS fee data.
- **Waiting.** Unexpired visa is described as a card, and the expiry day is excluded. Use the actual document and
  inclusive last day. Read from legalStayUntil plus document type, currently missing.
- **Look confirmation.** Unopened electronic mail is treated as received on arrival. Ask opened/unopened and submit
  service or arrival as appropriate. Read from delivery.kind and electronic_unopened.arrivalDate.
- **Letter picker and path.** Drafts count as incoming. Latest open letter may precede the earliest deadline. Open
  the earliest due original and distinguish replies. Read from triggeredBy, openLetterDeadline, document.source.
- **Forwarded letter.** Sender or asks can be missing. A letter without a calculated deadline can say “all done”.
  Use the letter's sender, asks and received fields to show its source, outstanding tasks and unconfirmed service.
- **Reply and deadline detail.** Ticking asks leaves Letter active. Draft generation starts over after reload.
  Reopen the saved draft and let the user confirm a sent reply. Read from draft.extractedFields.triggeredBy and
  deadline.status.
- **Home and case header.** An urgent non-letter can open Letter. The header omits file-by and UPO-only filing
  dates. Route to the actual item and label file-by separately from filed-on. Read from nextStep.kind,
  legalStayUntil, filedAt, upoReceivedAt.
- **Case path and setup.** Earlier optional steps appear completed. Reopening setup reads “Stage 0 of 7”. Mark only
  recorded events complete and label setup separately. Read from casePath, CasePath and StageFrame.
- **Home after refusal.** Overdue appeal shows “0 days left”. Compare ddl_appeal with today's date in Warsaw and show the same past deadline as Decision.
- **After.** A past card can still show “Valid”. Renewal text promises a reminder. Derive validity from expiry and
  show only scheduled reminders. Read from decision.validUntil, renewalPrepDate, deadlines.
- **After reporting.** Static duties cannot count a real job loss or address change. Capture the event and facts
  needed for the applicable deadline. This needs a dated reporting event and a linked case task.

## Unsupported and unverified paths

- A Household year records a holder and three name slots. It provides no enrolment, authorization or case switch for a
  spouse or child. Separate signups exercised each case in isolation. Linking them by name would be unsafe.
- Other supports the generic case lifecycle. Business-specific documents and a verified fee schedule are absent.
- The wizard captures nationality, unchanged employer and full-time enrolment only as free text. It cannot establish
  employment continuity, protection status, eligibility for a family permit or an individual reporting obligation.
- A forwarded body or image can be read. PDF-only forwarded letters lack a PDF content path here. A forwarded
  relative period needs original service evidence. The current UI has no way to supply it against the original email.
- Inbox watching is advertised with a paid case. Olena exercises a paid account. The inbound handler accepts a
  provisioned forwarding address without checking subscription status. Free-to-paid forwarding policy needs alignment.
- Generic deadline PATCH was used to confirm reply completion. Appointment time passing returns the case to Waiting.
  The app has no record of actual attendance, job-change submission, appeal filing or delivery of a reply to the office.
- The refusal and approval were entered by the applicant. The fake provider proves transport selection, parsing,
  persistence and computation. It does not measure OCR accuracy, human translation quality or live payment settlement.
- English, Hindi, Ukrainian and Tamil passed message-key checks. Server-only date formatters default to English
  while the setup sidebar uses the selected locale. Browser hydration and responsive layout were unverified.

## Verification

The calendar regressions use 14-day appeals. In 2026, nominal 1 Nov moves to 2 Nov, 11 Nov to 12 Nov,
and 24–26 Dec to 28 Dec. In 2027, 1 Jan moves to 4 Jan and 6 Jan to 7 Jan. The decision clock is suspended through 4 Mar 2027 inclusive.
The boundary test crosses midnight in Warsaw into 5 Mar. The filing-date test keeps Ravi's Saturday unchanged.

The three concurrent-write tests check simultaneous checklist ticks, identical refusals and recovery from a failed
appeal write. Government fees are separate from the simulated Dodo purchases. Migration 0014 ran only on local test
databases. The exact-image billing retry window is five minutes. Production settlement and migration were untested.

All nine scenario blocks ran, covering 14 complete applicant journeys and one incomplete-setup regression.
At the original journey checkpoint, all 1,110 tests passed. That local Vitest run began at 07:05:37 IST. Its final lines follow.

```text
 Test Files  99 passed (99)
      Tests  1110 passed (1110)
   Start at  07:05:37
   Duration  5.92s (tests 39%, import 37%, transform 23%, worker 1%)

    Isolate  99 workers spawned · ~120ms startup each (spawn + environment, per file)
             at least ~958ms faster with isolate: false — reuses workers across files instead of one per file
```

`npx tsc --noEmit -p .` exited 0 and produced no output. The separate Worker TypeScript project also exited 0
with no output. ESLint ran with `--max-warnings 0` on all 62 changed TypeScript and TSX files and exited 0
with no output.


### Local tax integration

Olena forwards the joint PIT letter with the original awizo date. The scenario checks the stored tax deadline,
the Polish reply and its sending instructions, and the adviser pack through her authenticated routes.
Her residence facts and Waiting stage are compared before and after the letter. The tax deadline stays open
through the move to Visit, then Olena marks it complete on 4 January. The remaining residence steps run to erasure.
