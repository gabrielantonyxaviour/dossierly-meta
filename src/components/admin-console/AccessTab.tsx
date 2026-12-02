"use client";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/reui/badge";
import { Button } from "@/components/admin-ui/ui/button";
import { adminApi, day, grantLabel, type Summary } from "@/components/admin/types";
import { friendlyError, type ApiResult } from "@/lib/client/api";
import { GrantForm, PromoForm, TrialForm } from "./AccessForms";
import { EmptyRow, ErrorRow, LinesSkeleton, Panel } from "./parts";

type Load = { data: Summary | null; error: string | null; loading: boolean; reload: () => Promise<void> };

function Row({ main, sub, badge, actions }: { main: ReactNode; sub: string; badge: ReactNode; actions?: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center gap-3 border-b border-border py-2.5 last:border-b-0">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-sm font-medium">{main}</span>
        <span className="text-xs text-muted-foreground">{sub}</span>
      </div>
      {badge}
      {actions}
    </li>
  );
}

function States({ s, empty, children }: { s: Load; empty: boolean; children: ReactNode }) {
  if (s.error && !s.data) return <ErrorRow message={s.error} onRetry={() => void s.reload()} />;
  if (s.loading && !s.data) return <LinesSkeleton rows={3} />;
  if (empty) return <EmptyRow title="Nothing here yet" description="Use the button above to add the first one." />;
  return <ul className="flex flex-col">{children}</ul>;
}

/** Who gets in free or cheaper: trials, whitelist grants and promo codes. Every change lands in the audit log. */
export function AccessTab({ s }: { s: Load }) {
  const [form, setForm] = useState<"trial" | "grant" | "promo" | null>(null);
  const act = async (p: Promise<ApiResult<unknown>>, done: string) => {
    const r = await p;
    if (r.ok) { toast.success(done); void s.reload(); } else toast.error(friendlyError(r));
  };
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const d = s.data;
  return (
    <div className="flex flex-col gap-6">
      <Panel title="3-day trials" description="To one email, or a share link with a use limit"
        actions={<Button size="sm" onClick={() => setForm("trial")}>Give a trial</Button>}>
        <States s={s} empty={!!d && d.trials.length === 0}>
          {d?.trials.map((o) => {
            const url = o.path ? `${origin}${o.path}` : "";
            const used = o.kind === "email" ? (o.lastUsedAt ? `Started ${day(o.lastUsedAt)}` : "Not started yet")
              : `${o.uses}${o.maxUses ? `/${o.maxUses}` : ""} started`;
            return (
              <Row key={o.id} main={o.kind === "email" ? o.email : <span className="font-mono text-xs">{url}</span>}
                sub={`${o.kind === "email" ? "By email" : "Share link"} · ${used}${o.entryExpiresAt ? ` · link ends ${day(o.entryExpiresAt)}` : ""}${o.note ? ` · ${o.note}` : ""}`}
                badge={<Badge variant={o.active ? "success-light" : "secondary"}>{o.active ? "Active" : "Off"}</Badge>}
                actions={o.active && (
                  <span className="flex gap-1">
                    {o.kind === "link" && <Button size="sm" variant="ghost" onClick={() => void navigator.clipboard.writeText(url).then(() => toast.success("Link copied"), () => toast.error("Copy failed"))}>Copy</Button>}
                    <Button size="sm" variant="ghost" onClick={() => void act(adminApi.removeTrial(o.id), o.kind === "email" ? "Removed" : "Link switched off")}>
                      {o.kind === "email" ? "Remove" : "Switch off"}</Button>
                  </span>
                )} />
            );
          })}
        </States>
      </Panel>
      <Panel title="Free access and discounts" description="Whitelist grants for a single email"
        actions={<Button size="sm" variant="outline" onClick={() => setForm("grant")}>Add email</Button>}>
        <States s={s} empty={!!d && d.whitelist.length === 0}>
          {d?.whitelist.map((e) => (
            <Row key={e.id} main={e.email}
              sub={`${grantLabel(e.grant)} · access ends ${day(e.grantExpiresAt)} · offer ends ${day(e.entryExpiresAt)}${e.note ? ` · ${e.note}` : ""}`}
              badge={<Badge variant={e.usedAt ? "success-light" : "secondary"}>{e.usedAt ? `Used ${day(e.usedAt)}` : "Not used yet"}</Badge>}
              actions={<Button size="sm" variant="ghost" onClick={() => void act(adminApi.removeEntry(e.id), "Removed")}>Remove</Button>} />
          ))}
        </States>
      </Panel>
      <Panel title="Promo codes" description="Typed at checkout; synced to Dodo"
        actions={<Button size="sm" variant="outline" onClick={() => setForm("promo")}>Create code</Button>}>
        <States s={s} empty={!!d && d.promos.length === 0}>
          {d?.promos.map((p) => (
            <Row key={p.id} main={<span className="font-mono">{p.code}</span>}
              sub={`${p.percent}% off · ${p.plans.join(", ")} · ${p.uses}${p.maxUses ? `/${p.maxUses}` : ""} used · ends ${day(p.expiresAt)}${p.note ? ` · ${p.note}` : ""}`}
              badge={<Badge variant={p.active ? "success-light" : "secondary"}>{p.active ? "Active" : "Disabled"}</Badge>}
              actions={p.active && <Button size="sm" variant="ghost" onClick={() => void act(adminApi.disablePromo(p.id), "Disabled")}>Disable</Button>} />
          ))}
        </States>
      </Panel>
      <TrialForm open={form === "trial"} onOpenChange={(o) => setForm(o ? "trial" : null)} onDone={() => void s.reload()} />
      <GrantForm open={form === "grant"} onOpenChange={(o) => setForm(o ? "grant" : null)} onDone={() => void s.reload()} />
      <PromoForm open={form === "promo"} onOpenChange={(o) => setForm(o ? "promo" : null)} onDone={() => void s.reload()} />
    </div>
  );
}

/** Every admin change, newest first. */
export function AuditTab({ s }: { s: Load }) {
  const d = s.data;
  return (
    <Panel title="Audit log" description="Every admin change and refused access, newest first">
      <States s={s} empty={!!d && d.audit.length === 0}>
        {d?.audit.map((a) => (
          <Row key={a.id} main={a.action} sub={`${a.subject} · ${a.actor}${a.detail ? ` · ${a.detail}` : ""}`}
            badge={<span className="shrink-0 text-xs text-muted-foreground tabular-nums">
              {new Date(a.at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>} />
        ))}
      </States>
    </Panel>
  );
}
