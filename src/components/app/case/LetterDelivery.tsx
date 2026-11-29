"use client";
import { useEffect, useState } from "react";
import { Button, InlineError } from "@/components/ui";
import type { CitedDeadline as Deadline } from "@/lib/look/types";
import { useT } from "@/lib/i18n/client";
import { Block } from "@/components/residence/parts";
import { CitedDeadline } from "../look/CitedDeadline";
import { initialTaxDelivery, residenceDeliveryRequest, TaxDeliveryForm, taxDeliveryRequest, type TaxDeliveryState } from "../look/TaxDelivery";
import "../look/look.css";
import { assist } from "../assistant/guide/assist";
import { assistEvent } from "../assistant/guide/events";

/*
 * A letter that arrived by email or forward has no delivery date, so its deadline cannot be counted yet. The person
 * says how and when it reached them; the server counts it with the letter's own law (KPA or the Tax Ordinance).
 */
export function LetterDelivery({ documentId, tax }: { documentId: string; tax: boolean }) {
  const t = useT("case");
  const [value, setValue] = useState<TaxDeliveryState>(initialTaxDelivery);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deadline, setDeadline] = useState<(Deadline & { id: string }) | null>(null);
  /* The rest of the app learns about the new deadline when the person leaves; refreshing now would hide this result. */
  useEffect(() => () => { if (deadline) window.dispatchEvent(new Event("dossierly:case-changed")); }, [deadline]);
  const save = async () => {
    setBusy(true); setError(null);
    const delivery = tax ? taxDeliveryRequest(value) : residenceDeliveryRequest(value);
    const res = await fetch("/api/letters/delivery", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ documentId, delivery }),
    }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as { deadline?: Deadline & { id: string }; code?: string } | null;
    setBusy(false);
    if (res?.ok && body?.deadline) {
      setDeadline(body.deadline);
      assistEvent("saved", { kind: "confirm_delivery", ref: { collection: "deadlines", id: body.deadline.id },
        dueDate: body.deadline.dueDate, rule: body.deadline.rule ?? null });
      return;
    }
    setError(body?.code === "no_deadline_rule" ? t("deliveryNoRule") : t("deliveryFailed"));
  };
  if (deadline) return <div {...assist("letter.deadline_card")}><CitedDeadline deadline={deadline} /></div>;
  return (
    <Block title={t("deliveryTitle")}>
      <div data-assist-fields={JSON.stringify({ document_id: documentId })} className="stack" style={{ ["--gap" as string]: "12px" }}>
      <p className="rp-note">{t("deliveryIntro")}</p>
      <TaxDeliveryForm value={value} onChange={setValue} tax={tax} />
      {error && <InlineError message={error} />}
      <Button variant="primary" loading={busy} onClick={() => void save()} {...assist("letter.delivery.count")}>
        {t("deliveryCount")}
      </Button>
      </div>
    </Block>
  );
}
