"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, IconButton, Skeleton } from "@/components/ui";
import { Icon } from "@/components/Icon";
import { useT } from "@/lib/i18n/client";
import { ago } from "../format";
import { useActivePerson } from "../people/usePeople";
import { assistantApi, type Thread } from "./api";
import { mila, useMila } from "./store";
import { usePageLabel } from "./usePrompts";

function useThreads(q: string, page?: string) {
  const person = useActivePerson();
  const [threads, setThreads] = useState<Thread[] | null>(null);
  const [failed, setFailed] = useState(false);
  const seq = useRef(0);
  const [seenPerson, setSeenPerson] = useState(person);
  if (seenPerson !== person) { setSeenPerson(person); setThreads(null); setFailed(false); }
  const load = useCallback(() => {
    const mine = ++seq.current; // only the latest answer counts (search typing, a person switch)
    assistantApi.threads({ q: q.trim() || undefined, page })
      .then((r) => { if (seq.current === mine) { setThreads(r.threads); setFailed(false); } })
      .catch(() => { if (seq.current === mine) setFailed(true); });
  }, [q, page]);
  useEffect(() => {
    const id = setTimeout(load, q ? 250 : 0);
    window.addEventListener("dossierly:mila-threads", load);
    return () => { clearTimeout(id); window.removeEventListener("dossierly:mila-threads", load); };
  }, [load, q, person]);
  return { threads, failed, reload: load };
}

function Row({ th, active, onPick, reload }: { th: Thread; active: boolean; onPick: () => void; reload: () => void }) {
  const t = useT("assistant");
  const label = usePageLabel();
  const [mode, setMode] = useState<"idle" | "menu" | "rename" | "delete">("idle");
  const [title, setTitle] = useState(th.title);
  const act = (p: Promise<unknown>) => p.then(() => { setMode("idle"); reload(); }).catch(() => setMode("idle"));
  const name = th.title || t("untitled");
  const op = th.originPage;
  // The server stores an English page title as the label; only an item's own title is worth showing.
  const origin = op && (op.entity && op.entity.kind !== "stage" ? op : { page: op.page });
  return (
    <li className={`as-row${active ? " is-active" : ""}`}>
      {mode === "rename" ? (
        <form className="as-row-edit" onSubmit={(e) => { e.preventDefault(); void act(assistantApi.patch(th.id, { title: title.trim().slice(0, 80) })); }}>
          <input value={title} maxLength={80} autoFocus aria-label={t("renameAria")} onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setMode("idle"); } }} />
          <Button size="sm" variant="primary" type="submit">{t("save")}</Button>
        </form>
      ) : (
        <div className="as-row-main">
          <button type="button" className="as-row-pick" onClick={onPick} aria-current={active ? "true" : undefined}>
            <span className="as-row-title">{th.pinned && <Icon name="pin" size={13} />}{name}</span>
            <small>{[origin ? label(origin) : null, ago(new Date(th.updatedAt).toISOString())].filter(Boolean).join(" · ")}</small>
          </button>
          <IconButton small icon="dots" label={t("chatActions", { title: name })} onClick={() => setMode(mode === "menu" ? "idle" : "menu")} />
        </div>
      )}
      {mode === "menu" && (
        <div className="as-row-menu">
          <button type="button" onClick={() => setMode("rename")}>{t("rename")}</button>
          <button type="button" onClick={() => void act(assistantApi.patch(th.id, { pinned: !th.pinned }))}>{th.pinned ? t("unpin") : t("pin")}</button>
          <button type="button" onClick={() => void act(assistantApi.patch(th.id, { archived: true }).then(() => active && mila.setThread(null)))}>{t("archive")}</button>
          <button type="button" className="is-danger" onClick={() => setMode("delete")}>{t("delete")}</button>
        </div>
      )}
      {mode === "delete" && (
        <div className="as-row-confirm" role="alert">
          <span>{t("deleteConfirm")}</span>
          <Button size="sm" variant="secondary" onClick={() => setMode("idle")}>{t("cancel")}</Button>
          <Button size="sm" variant="danger" onClick={() => void act(assistantApi.remove(th.id).then(() => active && mila.setThread(null)))}>{t("delete")}</Button>
        </div>
      )}
    </li>
  );
}

/** The active person's chats: search, pinned first, then recent. Used by the sheet's Chats view and the page rail. */
export function ThreadList({ compact, onPick, page }: { compact?: boolean; onPick: (id: string) => void; page?: string }) {
  const t = useT("assistant");
  const current = useMila((s) => s.threadId);
  const [q, setQ] = useState("");
  const { threads, failed, reload } = useThreads(q, page);
  const pinned = threads?.filter((x) => x.pinned) ?? [];
  const recent = threads?.filter((x) => !x.pinned) ?? [];
  const group = (title: string, list: Thread[]) => list.length > 0 && (
    <section><h3 className="ui-meta">{title}</h3><ul>{list.map((th) => (
      <Row key={th.id} th={th} active={th.id === current} onPick={() => onPick(th.id)} reload={reload} />))}</ul></section>
  );
  return (
    <div className={`as-list${compact ? " as-list--compact" : ""}`}>
      <label className="as-search">
        <input type="text" enterKeyHint="search" value={q} placeholder={t("searchChats")} aria-label={t("searchChats")} onChange={(e) => setQ(e.target.value)} />
      </label>
      {failed && <p className="as-note">{t("chatsFailed")} <button type="button" onClick={reload}>{t("retry")}</button></p>}
      {!threads && !failed && <div className="as-list-skel"><Skeleton h={44} /><Skeleton h={44} /><Skeleton h={44} /></div>}
      {threads?.length === 0 && <p className="as-note">{q ? t("noMatch") : t("noChats")}</p>}
      {group(t("pinned"), pinned)}
      {group(t("recent"), recent)}
    </div>
  );
}
