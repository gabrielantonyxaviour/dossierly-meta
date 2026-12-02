"use client";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/admin-ui/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/admin-ui/ui/dialog";
import { Input } from "@/components/admin-ui/ui/input";
import { Label } from "@/components/admin-ui/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/admin-ui/ui/tabs";
import { adminApi, type Grant } from "@/components/admin/types";
import { friendlyError } from "@/lib/client/api";

/* The three ways to give access: a 3-day trial, a whitelist grant for one email, and a promo code. */

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
type FormProps = { open: boolean; onOpenChange: (o: boolean) => void; onDone: () => void };

function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return <div className="flex min-w-0 flex-col gap-1.5"><Label htmlFor={id}>{label}</Label>{children}</div>;
}

function Shell({ open, onOpenChange, title, description, error, busy, valid, submit, cta, children }: FormProps & {
  title: string; description: string; error: string | null; busy: boolean; valid: boolean; submit: () => void; cta: string; children: ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>
        <div className="flex flex-col gap-4">{children}</div>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!valid || busy} onClick={submit}>{busy ? "Saving…" : cta}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function TrialForm(p: FormProps) {
  const [kind, setKind] = useState<"email" | "link">("email");
  const [email, setEmail] = useState(""); const [maxUses, setMaxUses] = useState("");
  const [ends, setEnds] = useState(""); const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const valid = kind === "link" ? maxUses === "" || +maxUses >= 1 : EMAIL.test(email.trim());
  const submit = async () => {
    setBusy(true); setErr(null);
    const n = note.trim() ? { note: note.trim() } : {};
    const r = kind === "email"
      ? await adminApi.addTrial({ kind, email: email.trim(), ...n })
      : await adminApi.addTrial({ kind, ...(maxUses ? { maxUses: Number(maxUses) } : {}), ...(ends ? { entryExpiresAt: ends } : {}), ...n });
    setBusy(false);
    if (!r.ok) { setErr(r.code === "trial_exists" ? "That email already has a trial. Remove it first to give a new one." : friendlyError(r)); return; }
    if (r.data.kind === "link" && r.data.path) {
      const url = `${window.location.origin}${r.data.path}`;
      try { await navigator.clipboard.writeText(url); toast.success("Link created and copied"); } catch { toast.success("Link created"); }
    } else toast.success(r.data.lastUsedAt ? `Trial started for ${r.data.email}` : `Added ${r.data.email}. It starts at their first sign-in.`);
    setEmail(""); setMaxUses(""); setEnds(""); setNote(""); p.onOpenChange(false); p.onDone();
  };
  return (
    <Shell {...p} title="Give a 3-day trial" cta={kind === "email" ? "Give trial" : "Create link"} error={err} busy={busy} valid={valid}
      submit={() => void submit()} description="Every feature for 72 hours with light caps (15 letter readings, 40 questions a day). Never goes through billing.">
      <Tabs value={kind} onValueChange={(v) => setKind(v as "email" | "link")}>
        <TabsList><TabsTrigger value="email">To an email</TabsTrigger><TabsTrigger value="link">As a share link</TabsTrigger></TabsList>
      </Tabs>
      {kind === "email"
        ? <Field id="trial-email" label="Email"><Input id="trial-email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" autoComplete="off" /></Field>
        : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field id="trial-max" label="How many people (optional)">
              <Input id="trial-max" inputMode="numeric" value={maxUses} placeholder="No limit" onChange={(e) => setMaxUses(e.target.value.replace(/\D/g, "").slice(0, 5))} /></Field>
            <Field id="trial-ends" label="Link works until (optional)"><Input id="trial-ends" type="date" value={ends} onChange={(e) => setEnds(e.target.value)} /></Field>
          </div>
        )}
      <Field id="trial-note" label="Note"><Input id="trial-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Who and why" maxLength={200} /></Field>
    </Shell>
  );
}

export function GrantForm(p: FormProps) {
  const [email, setEmail] = useState(""); const [kind, setKind] = useState<Grant["kind"]>("one_case");
  const [pct, setPct] = useState("50"); const [grantEnds, setGrantEnds] = useState(""); const [entryEnds, setEntryEnds] = useState("");
  const [note, setNote] = useState(""); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const valid = EMAIL.test(email.trim()) && (kind !== "discount_percent" || (/^\d+$/.test(pct) && +pct >= 1 && +pct <= 99));
  const submit = async () => {
    setBusy(true); setErr(null);
    const grant: Grant = kind === "discount_percent" ? { kind, value: Number(pct) } : { kind };
    const r = await adminApi.addEntry({ email: email.trim(), grant, ...(grantEnds ? { grantExpiresAt: grantEnds } : {}),
      ...(entryEnds ? { entryExpiresAt: entryEnds } : {}), ...(note.trim() ? { note: note.trim() } : {}) });
    setBusy(false);
    if (!r.ok) { setErr(r.code === "whitelist_exists" ? "That email already has an entry." : friendlyError(r)); return; }
    toast.success(`Added ${r.data.email}`); setEmail(""); setNote(""); p.onOpenChange(false); p.onDone();
  };
  return (
    <Shell {...p} title="Give free access or a discount" cta="Add" error={err} busy={busy} valid={valid} submit={() => void submit()}
      description="Applies at once if the email already has an account, otherwise at their first sign-in.">
      <Field id="grant-email" label="Email"><Input id="grant-email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" autoComplete="off" /></Field>
      <Tabs value={kind} onValueChange={(v) => setKind(v as Grant["kind"])}>
        <TabsList><TabsTrigger value="one_case">One case free</TabsTrigger><TabsTrigger value="household_year">Household free</TabsTrigger>
          <TabsTrigger value="discount_percent">Discount</TabsTrigger></TabsList>
      </Tabs>
      {kind === "discount_percent" && <Field id="grant-pct" label="Discount, % (1–99)">
        <Input id="grant-pct" inputMode="numeric" value={pct} onChange={(e) => setPct(e.target.value.replace(/\D/g, "").slice(0, 2))} /></Field>}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field id="grant-ends" label="Access ends (optional)"><Input id="grant-ends" type="date" value={grantEnds} onChange={(e) => setGrantEnds(e.target.value)} /></Field>
        <Field id="grant-entry" label="Offer valid until (optional)"><Input id="grant-entry" type="date" value={entryEnds} onChange={(e) => setEntryEnds(e.target.value)} /></Field>
      </div>
      <Field id="grant-note" label="Note"><Input id="grant-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Who and why" maxLength={200} /></Field>
    </Shell>
  );
}

export function PromoForm(p: FormProps) {
  const [code, setCode] = useState(""); const [pct, setPct] = useState("100");
  const [plan, setPlan] = useState<"one_case" | "household_year" | "both">("one_case");
  const [maxUses, setMaxUses] = useState(""); const [ends, setEnds] = useState(""); const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const valid = /^[A-Z0-9-]{4,16}$/.test(code) && /^\d+$/.test(pct) && +pct >= 1 && +pct <= 100 && (maxUses === "" || +maxUses >= 1);
  const submit = async () => {
    setBusy(true); setErr(null);
    const plans = plan === "both" ? (["one_case", "household_year"] as const) : ([plan] as const);
    const r = await adminApi.addPromo({ code, percent: Number(pct), plans: [...plans], ...(maxUses ? { maxUses: Number(maxUses) } : {}),
      ...(ends ? { expiresAt: ends } : {}), ...(note.trim() ? { note: note.trim() } : {}) });
    setBusy(false);
    if (!r.ok) {
      setErr(r.code === "promo_exists" ? "That code already exists." : r.code === "promo_reserved" ? "That code is reserved."
        : r.code === "dodo_failed" ? "Dodo did not accept the code. Nothing was saved." : friendlyError(r));
      return;
    }
    toast.success(`Created ${r.data.code}`); setCode(""); setNote(""); p.onOpenChange(false); p.onDone();
  };
  return (
    <Shell {...p} title="Create a promo code" cta="Create code" error={err} busy={busy} valid={valid} submit={() => void submit()}
      description="People type it at checkout. 100% makes the plan free.">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field id="promo-code" label="Code (4–16 letters, digits, -)">
          <Input id="promo-code" className="font-mono" value={code} placeholder="WARSAW-2026" autoComplete="off"
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 16))} /></Field>
        <Field id="promo-pct" label="Discount, %"><Input id="promo-pct" inputMode="numeric" value={pct} onChange={(e) => setPct(e.target.value.replace(/\D/g, "").slice(0, 3))} /></Field>
      </div>
      <Tabs value={plan} onValueChange={(v) => setPlan(v as typeof plan)}>
        <TabsList><TabsTrigger value="one_case">One case</TabsTrigger><TabsTrigger value="household_year">Household</TabsTrigger><TabsTrigger value="both">Both</TabsTrigger></TabsList>
      </Tabs>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field id="promo-max" label="Max uses (optional)"><Input id="promo-max" inputMode="numeric" value={maxUses} onChange={(e) => setMaxUses(e.target.value.replace(/\D/g, "").slice(0, 5))} /></Field>
        <Field id="promo-ends" label="Valid until (optional)"><Input id="promo-ends" type="date" value={ends} onChange={(e) => setEnds(e.target.value)} /></Field>
      </div>
      <Field id="promo-note" label="Note"><Input id="promo-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Campaign or person" maxLength={200} /></Field>
    </Shell>
  );
}
