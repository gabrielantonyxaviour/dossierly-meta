"use client";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/reui/badge";
import { Button } from "@/components/admin-ui/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/admin-ui/ui/tabs";
import { Textarea } from "@/components/admin-ui/ui/textarea";
import { friendlyError } from "@/lib/client/api";
import { consoleApi, PLAN_LABEL, when, type ThreadStatus, type ThreadSummary } from "./api";
import { EmptyRow, ErrorRow, LinesSkeleton, Panel, useLoad } from "./parts";
import { SupportHoursPanel } from "./SupportHours";

type Filter = ThreadStatus | "all";
const STATUS: Record<ThreadStatus, { label: string; variant: "warning-light" | "success-light" | "secondary" }> = {
  open: { label: "Waiting", variant: "warning-light" },
  answered: { label: "Answered", variant: "success-light" },
  closed: { label: "Closed", variant: "secondary" },
};

/** "Talk to a person": every conversation, newest first, with the reply box beside it. */
export function SupportTab({ me }: { me: string }) {
  const [filter, setFilter] = useState<Filter>("open");
  const [openId, setOpenId] = useState<string | null>(null);
  const list = useLoad(() => consoleApi.threads(filter), [filter]);
  useEffect(() => {
    const t = setInterval(() => void list.reload(), 30_000);
    return () => clearInterval(t);
  }, [list.reload]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
        <div className="min-w-0 lg:col-span-2">
          <Panel title="Conversations" description="People who asked to talk to a person"
            actions={<Button size="sm" variant="outline" onClick={() => void list.reload()}>Refresh</Button>}>
            <Tabs value={filter} onValueChange={(v) => setFilter(v as Filter)}>
              <TabsList>
                <TabsTrigger value="open">Waiting</TabsTrigger>
                <TabsTrigger value="answered">Answered</TabsTrigger>
                <TabsTrigger value="closed">Closed</TabsTrigger>
                <TabsTrigger value="all">All</TabsTrigger>
              </TabsList>
            </Tabs>
            {list.error && !list.data && <ErrorRow message={list.error} onRetry={() => void list.reload()} />}
            {list.loading && !list.data && <LinesSkeleton rows={4} />}
            {list.data && list.data.threads.length === 0 && (
              <EmptyRow title={filter === "open" ? "Nobody is waiting" : "No conversations here"}
                description="New messages also arrive by email to every admin." />
            )}
            {list.data && list.data.threads.length > 0 && (
              <ul className="-mx-1 flex flex-col">
                {list.data.threads.map((t) => <ThreadRow key={t.id} t={t} active={t.id === openId} onOpen={() => setOpenId(t.id)} />)}
              </ul>
            )}
          </Panel>
        </div>
        <div className="min-w-0 lg:col-span-3">
          {openId
            ? <ThreadView id={openId} me={me} onChanged={() => void list.reload()} />
            : <Panel title="Conversation"><EmptyRow title="Pick a conversation" description="Its messages and the reply box open here." /></Panel>}
        </div>
      </div>
      <SupportHoursPanel />
    </div>
  );
}

function ThreadRow({ t, active, onOpen }: { t: ThreadSummary; active: boolean; onOpen: () => void }) {
  return (
    <li>
      <button type="button" onClick={onOpen} aria-current={active || undefined}
        className={`flex w-full flex-col gap-1 rounded-md px-2 py-2.5 text-left transition-colors hover:bg-accent ${active ? "bg-accent" : ""}`}>
        <span className="flex items-center justify-between gap-2">
          <span className="truncate text-sm font-medium">{t.email ?? "Account without email"}</span>
          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{when(t.updatedAt)}</span>
        </span>
        <span className="line-clamp-2 text-sm text-muted-foreground">{t.preview}</span>
        <span className="flex flex-wrap items-center gap-1.5">
          <Badge variant={STATUS[t.status].variant}>{STATUS[t.status].label}</Badge>
          <Badge variant="secondary">{PLAN_LABEL[t.plan]}</Badge>
          {t.adminUnread > 0 && <Badge variant="info-light">{t.adminUnread} new</Badge>}
        </span>
      </button>
    </li>
  );
}

function ThreadView({ id, me, onChanged }: { id: string; me: string; onChanged: () => void }) {
  const { data, error, loading, reload, setData } = useLoad(() => consoleApi.thread(id), [id]);
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { setReply(""); }, [id]);

  const send = async () => {
    const body = reply.trim();
    if (!body) return;
    setBusy(true);
    const r = await consoleApi.reply(id, body);
    setBusy(false);
    if (!r.ok) { toast.error(friendlyError(r)); return; }
    setData(r.data); setReply(""); toast.success("Reply sent"); onChanged();
  };
  const setStatus = async (action: "close" | "reopen") => {
    const r = await consoleApi.setStatus(id, action);
    if (!r.ok) { toast.error(friendlyError(r)); return; }
    setData(r.data); toast.success(action === "close" ? "Conversation closed" : "Conversation reopened"); onChanged();
  };

  if (error && !data) return <Panel title="Conversation"><ErrorRow message={error} onRetry={() => void reload()} /></Panel>;
  if (loading && !data) return <Panel title="Conversation"><LinesSkeleton rows={5} /></Panel>;
  if (!data) return null;
  const closed = data.status === "closed";
  return (
    <Panel title={data.email ?? "Account without email"} description={`${PLAN_LABEL[data.plan]} · started ${when(data.createdAt)}`}
      actions={<Button size="sm" variant="outline" onClick={() => void setStatus(closed ? "reopen" : "close")}>{closed ? "Reopen" : "Close"}</Button>}>
      <ol className="flex max-h-[28rem] flex-col gap-3 overflow-y-auto pr-1">
        {data.messages.map((m) => (
          <li key={m.id} className={`flex flex-col gap-1 ${m.author === "admin" ? "items-end" : "items-start"}`}>
            <div className={`max-w-[85%] whitespace-pre-wrap rounded-lg px-3 py-2 text-sm ${m.author === "admin" ? "bg-primary text-primary-foreground" : "bg-muted"}`}>
              {m.body}
            </div>
            <span className="text-xs text-muted-foreground tabular-nums">
              {m.author === "admin" ? (m.adminEmail === me ? "You" : m.adminEmail ?? "Team") : "Them"} · {when(m.createdAt)}
            </span>
          </li>
        ))}
      </ol>
      {!closed && (
        <div className="flex flex-col gap-2">
          <Textarea id="support-reply" aria-label="Reply" value={reply} onChange={(e) => setReply(e.target.value)} maxLength={2000} rows={4}
            placeholder="Write a reply. They see it in Dossierly under Talk to a person."
            onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void send(); }} />
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">⌘ Enter to send</span>
            <Button size="sm" disabled={!reply.trim() || busy} onClick={() => void send()}>{busy ? "Sending…" : "Send reply"}</Button>
          </div>
        </div>
      )}
    </Panel>
  );
}
