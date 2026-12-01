"use client";
import { useState } from "react";
import { Button, Card, InlineError, Pill, Section, Segmented, type useToast } from "@/components/ui";
import { CopyButton } from "@/components/CopyButton";
import { DatePicker } from "@/components/ui/DatePicker";
import { friendlyError } from "@/lib/client/api";
import { adminApi, day, type TrialOffer } from "./types";

type Toast = ReturnType<typeof useToast>["toast"];
const origin = () => (typeof window === "undefined" ? "" : window.location.origin);

/** 3-day free trials: to one email (applies now if the account exists, else at first sign-in), or a share link. */
export function TrialSection({ trials, onDone, toast }: { trials: TrialOffer[]; onDone: () => Promise<void>; toast: Toast }) {
  return (
    <Section title="3-day free trials">
      <TrialForm onDone={onDone} toast={toast} />
      <Card flush className="ad-list">
        {trials.length === 0 && <p className="ad-empty">No trials yet.</p>}
        {trials.map((o) => <TrialRow key={o.id} o={o} onDone={onDone} toast={toast} />)}
      </Card>
    </Section>
  );
}

function TrialRow({ o, onDone, toast }: { o: TrialOffer; onDone: () => Promise<void>; toast: Toast }) {
  const url = o.path ? `${origin()}${o.path}` : "";
  const used = o.kind === "email"
    ? (o.lastUsedAt ? `Started ${day(o.lastUsedAt)}` : "Not started yet")
    : `${o.uses}${o.maxUses ? `/${o.maxUses}` : ""} started`;
  const remove = async () => {
    const r = await adminApi.removeTrial(o.id);
    if (r.ok) { toast(o.kind === "email" ? "Removed" : "Link switched off"); void onDone(); } else toast(friendlyError(r), { tone: "error" });
  };
  return (
    <div className="ad-row ad-row--trial">
      <span className="ad-main">
        <b className={o.kind === "link" ? "ad-code ad-link" : undefined}>{o.kind === "email" ? o.email : url}</b>
        <span>{o.kind === "email" ? "By email" : "Share link"} · {used}{o.entryExpiresAt ? ` · link ends ${day(o.entryExpiresAt)}` : ""}{o.note ? ` · ${o.note}` : ""}</span>
      </span>
      <Pill tone={o.active ? "ok" : "neutral"}>{o.active ? "Active" : "Off"}</Pill>
      {o.kind === "link" && o.active && <CopyButton text={url} label="Copy link" />}
      {o.active && <Button size="sm" variant="ghost" onClick={() => void remove()}>{o.kind === "email" ? "Remove" : "Switch off"}</Button>}
    </div>
  );
}

function TrialForm({ onDone, toast }: { onDone: () => Promise<void>; toast: Toast }) {
  const [kind, setKind] = useState<"email" | "link">("email");
  const [email, setEmail] = useState("");
  const [maxUses, setMaxUses] = useState("");
  const [ends, setEnds] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const valid = kind === "link" ? maxUses === "" || +maxUses >= 1 : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const add = async () => {
    setBusy(true); setErr(null);
    const n = note.trim() ? { note: note.trim() } : {};
    const r = kind === "email"
      ? await adminApi.addTrial({ kind, email: email.trim(), ...n })
      : await adminApi.addTrial({ kind, ...(maxUses ? { maxUses: Number(maxUses) } : {}), ...(ends ? { entryExpiresAt: ends } : {}), ...n });
    setBusy(false);
    if (!r.ok) { setErr(r.code === "trial_exists" ? "That email already has a trial. Remove it first to give a new one." : friendlyError(r)); return; }
    if (r.data.kind === "link" && r.data.path) {
      const url = `${origin()}${r.data.path}`;
      try { await navigator.clipboard.writeText(url); toast("Link created and copied"); } catch { toast("Link created"); }
    } else toast(r.data.lastUsedAt ? `Trial started for ${r.data.email}` : `Added ${r.data.email}. It starts at their first sign-in.`);
    setEmail(""); setMaxUses(""); setNote(""); void onDone();
  };
  return (
    <Card className="ad-form">
      <p className="ad-hint">Every feature for 72 hours, with a light cap (15 letter readings, 40 questions to Mila a day). One trial per account from links.</p>
      <Segmented<"email" | "link"> label="Give it" value={kind} onChange={setKind} options={[{ value: "email", label: "To an email" }, { value: "link", label: "As a share link" }]} />
      {kind === "email" ? (
        <label className="ui-field"><span className="ui-meta">Email</span><input className="ui-input" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" autoComplete="off" /></label>
      ) : (
        <div className="ad-two">
          <label className="ui-field"><span className="ui-meta">How many people (optional)</span><input className="ui-input" inputMode="numeric" value={maxUses} onChange={(e) => setMaxUses(e.target.value.replace(/\D/g, "").slice(0, 5))} placeholder="No limit" /></label>
          <div className="ui-field"><span className="ui-meta">Link works until (optional)</span><DatePicker value={ends ?? ""} onChange={(d) => setEnds(d || null)} ariaLabel="Link works until" yearPicks={[2026, 2027, 2028]} /></div>
        </div>
      )}
      <label className="ui-field"><span className="ui-meta">Note</span><input className="ui-input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Who and why" maxLength={200} /></label>
      {err && <InlineError message={err} />}
      <Button variant="primary" disabled={!valid || busy} loading={busy} onClick={() => void add()}>{kind === "email" ? "Give a 3-day trial" : "Create share link"}</Button>
    </Card>
  );
}
