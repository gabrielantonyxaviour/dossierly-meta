"use client";
import { Card } from "@/components/ui";
import type { CaseDocument } from "@/lib/case/types";
import { requestsOf } from "@/lib/legal/tax/evidence";
import { useT } from "@/lib/i18n/client";
import { dayLabel } from "../format";

/** The parts of an official letter a person reads first: who sent it, when, the reference, what it says and asks. */
export function LetterSummary({ d }: { d: CaseDocument }) {
  const t = useT("case");
  const f = d.extractedFields;
  const from = f.office || f.sender;
  const asks = requestsOf(d).map((a) => a.trim()).filter(Boolean);
  const rows = [
    from && { k: t("letterFrom"), v: from },
    f.dateOnLetter && { k: t("letterDated"), v: dayLabel(f.dateOnLetter.slice(0, 10)) },
    f.received && { k: t("letterReceived"), v: dayLabel(f.received.slice(0, 10)) },
    f.caseNumber && { k: t("letterRef"), v: f.caseNumber, mono: true },
  ].filter(Boolean) as { k: string; v: string; mono?: boolean }[];
  return (
    <Card className="dt-letter">
      {f.summary && <p className="ui-body dt-letter-summary">{f.summary}</p>}
      {rows.length > 0 && (
        <dl className="dt-letter-facts">
          {rows.map((r) => <div key={r.k}><dt>{r.k}</dt><dd className={r.mono ? "ui-num" : undefined}>{r.v}</dd></div>)}
        </dl>
      )}
      {asks.length > 0 && (
        <div className="dt-letter-asks">
          <p className="ui-meta">{t("letterAsks")}</p>
          <ul>{asks.map((a) => <li key={a}>{a}</li>)}</ul>
        </div>
      )}
    </Card>
  );
}
