"use client";

import { Segmented } from "@/components/ui";
import { DatePicker } from "@/components/ui/DatePicker";
import type { TaxDeliveryState, TaxRoute } from "@/lib/legal/delivery-request";
export type { TaxDeliveryState, TaxInbox, TaxRoute } from "@/lib/legal/delivery-request";
export { residenceDeliveryRequest, taxDeliveryRequest } from "@/lib/legal/delivery-request";
import { useT } from "@/lib/i18n/client";
import { warsawToday } from "./CitedDeadline";
import { useState } from "react";
import { assist } from "../assistant/guide/assist";
import { assistEvent } from "../assistant/guide/events";

/*
 * How a tax-office letter reached the person. The Tax Ordinance counts delivery differently from the KPA: an awizo
 * that was collected counts on the day it was collected, one that was not counts 14 days after the first notice, and
 * an online letter that was never opened counts 14 days (e-Urząd Skarbowy) or 15 days (e-Doręczenia) after it arrived.
 * So the questions are: which route, then collected or opened, then one date.
 */

export const initialTaxDelivery = (): TaxDeliveryState => ({ route: "hand", done: true, inbox: "e_urzad_skarbowy", date: warsawToday() });

export function TaxDeliveryForm({ value, onChange, tax = true }: { value: TaxDeliveryState; onChange(v: TaxDeliveryState): void; tax?: boolean }) {
  const t = useT("look");
  const set = (p: Partial<TaxDeliveryState>) => onChange({ ...value, ...p });
  // Mila's guide: which controls the person changed here. A pre-filled answer is never theirs (contract §3.2).
  const [touched, setTouched] = useState<ReadonlySet<string>>(() => new Set());
  const tap = (field: "route" | "inbox" | "done" | "date") => {
    setTouched((s) => (s.has(field) ? s : new Set(s).add(field)));
    assistEvent(`delivery.${field}`);
  };
  const TARGET = { route: "letter.delivery.route", inbox: "letter.delivery.inbox", done: "letter.delivery.done",
    date: "letter.delivery.date" } as const;
  const mark = (field: keyof typeof TARGET, v: string) => ({ ...assist(TARGET[field], { value: v, touched: touched.has(field) }),
    onClickCapture: field === "date" ? undefined : () => tap(field) });
  const routes: { value: TaxRoute; label: string }[] = [
    { value: "hand", label: t("taxViaHand") }, { value: "awizo", label: t("taxViaAwizo") }, { value: "online", label: t("taxViaOnline") },
  ];
  const yesNo = (yes: string, no: string) => [{ value: "yes", label: yes }, { value: "no", label: no }] as { value: "yes" | "no"; label: string }[];
  const dateLabel = value.route === "hand" ? t("taxDateHand")
    : value.route === "awizo" ? (value.done ? t("taxDateCollected") : t("dateNotice"))
      : value.done ? t("taxDateOpened") : t("taxDateArrived");
  const help = value.route === "hand" ? t("taxHelpHand")
    : value.route === "awizo" ? (value.done ? t("taxHelpCollected") : t("taxHelpNotCollected"))
      : value.done ? t("taxHelpOpened") : t(!tax || value.inbox === "e_doreczenia" ? "taxHelpUnopenedEd" : "taxHelpUnopenedEus");
  return (
    <div className="lk-via stack" style={{ ["--gap" as string]: "12px" }}>
      <p className="label" style={{ margin: 0 }}>{t("viaQuestion")}</p>
      <div {...mark("route", value.route)}>
        <Segmented value={value.route} onChange={(route) => set({ route, done: true })} options={routes} label={t("viaLabel")} />
      </div>
      {tax && value.route === "online" && (
        <div {...mark("inbox", value.inbox)}>
          <Segmented value={value.inbox} onChange={(inbox) => set({ inbox })} label={t("taxInboxLabel")}
            options={[{ value: "e_urzad_skarbowy", label: "e-Urząd Skarbowy" }, { value: "e_doreczenia", label: "e-Doręczenia" }]} />
        </div>
      )}
      {value.route !== "hand" && (
        <div {...mark("done", value.done ? "yes" : "no")}>
          <Segmented value={value.done ? "yes" : "no"} onChange={(v) => set({ done: v === "yes" })}
            label={value.route === "awizo" ? t("taxCollectedLabel") : t("taxOpenedLabel")}
            options={value.route === "awizo" ? yesNo(t("taxCollectedYes"), t("taxCollectedNo")) : yesNo(t("taxOpenedYes"), t("taxOpenedNo"))} />
        </div>
      )}
      <p className="small muted" style={{ margin: 0 }}>{help}</p>
      <div {...mark("date", value.date)}>
        <DatePicker value={value.date} onChange={(date) => { set({ date }); tap("date"); }} max={warsawToday()} ariaLabel={dateLabel} />
      </div>
    </div>
  );
}
