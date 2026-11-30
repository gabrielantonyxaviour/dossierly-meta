"use client";
import Link from "next/link";
import { useId, useState } from "react";
import { Button, InlineError, Sheet } from "@/components/ui";
import { Select } from "@/components/ui/Select";
import { useT } from "@/lib/i18n/client";
import type { PermitType } from "@/lib/case/types";
import type { Relation } from "./usePeople";

const RELATIONS: Exclude<Relation, "self">[] = ["spouse", "child", "parent", "friend", "client"];
const PERMITS: PermitType[] = [
  "temporary_residence_work", "temporary_residence_family", "temporary_residence_study",
  "temporary_residence_blue_card", "temporary_residence_business", "other",
];

/** Adds a person with a case of their own. A second person needs the Household year; the server says so with 402. */
export function AddPerson({ open, onClose, onAdded }: { open: boolean; onClose(): void; onAdded(id: string): void }) {
  const t = useT("people");
  const ids = { name: useId(), relation: useId(), permit: useId() };
  const [name, setName] = useState("");
  const [relation, setRelation] = useState<string>("spouse");
  const [permit, setPermit] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; plan?: boolean } | null>(null);
  const close = () => { if (busy) return; setError(null); onClose(); };
  const save = async () => {
    if (!name.trim()) { setError({ text: t("nameNeeded") }); return; }
    setBusy(true); setError(null);
    const res = await fetch("/api/people", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: name.trim(), relation, ...(permit ? { permitType: permit } : {}) }),
    }).catch(() => null);
    setBusy(false);
    if (res?.ok) {
      const { person } = (await res.json()) as { person: { id: string } };
      setName(""); setPermit("");
      window.dispatchEvent(new Event("dossierly:people-changed"));
      onAdded(person.id);
      return;
    }
    const body = (await res?.json().catch(() => null)) as { code?: string } | null;
    if (res?.status === 402) setError({ text: t("needsHousehold"), plan: true });
    else if (body?.code === "household_full" || res?.status === 409) setError({ text: t("full") });
    else setError({ text: t("addFailed") });
  };
  return (
    <Sheet open={open} onClose={close} title={t("addTitle")}
      footer={<><Button onClick={close} disabled={busy}>{t("cancel")}</Button><Button variant="primary" loading={busy} onClick={() => void save()}>{t("add")}</Button></>}>
      <div className="pp-form">
        <p className="ui-meta">{t("addSub")}</p>
        <label className="pp-field" htmlFor={ids.name}>
          <span>{t("name")}</span>
          <input id={ids.name} className="ui-input" value={name} onChange={(e) => setName(e.target.value)} placeholder={t("namePlaceholder")} autoComplete="off" maxLength={120} />
        </label>
        <div className="pp-field">
          <span id={ids.relation}>{t("relation")}</span>
          <Select value={relation} onChange={setRelation} labelledBy={ids.relation} options={RELATIONS.map((r) => ({ value: r, label: t(`rel_${r}`) }))} />
        </div>
        <div className="pp-field">
          <span id={ids.permit}>{t("permit")}</span>
          <Select value={permit} onChange={setPermit} labelledBy={ids.permit} placeholder={t("permitLater")}
            options={PERMITS.map((p) => ({ value: p, label: t(`permit_${p}`) }))} />
        </div>
        {error && (
          <div className="stack" style={{ ["--gap" as string]: "8px" }}>
            <InlineError message={error.text} />
            {error.plan && <Link href="/plan" className="ui-btn ui-btn--sm">{t("seePlans")}</Link>}
          </div>
        )}
      </div>
    </Sheet>
  );
}
