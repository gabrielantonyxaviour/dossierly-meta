"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AgentAvatar, Button, IconButton, IconLink, Sheet } from "@/components/ui";
import { useT } from "@/lib/i18n/client";
import { firstName } from "../format";
import { useCaseData } from "../shell/case-data";
import { ChatSection } from "./ChatSection";
import { CallView } from "./call/CallView";
import { useMilaCall } from "./call/MilaCallProvider";
import { mila, useMila } from "./store";
import { ThreadList } from "./ThreadList";

function PageEmpty() {
  const t = useT("assistant");
  const { holder } = useCaseData();
  return (
    <div className="as-empty">
      <AgentAvatar size={72} state="idle" />
      <h1>{t("pageHello", { name: firstName(holder?.name) })}</h1>
      <p className="ui-body as-empty-sub">{t("pageSub")}</p>
    </div>
  );
}

/** Mila's full page: the active person's chats in a rail (a sheet on phones), the open chat in the address. */
export function MilaPage() {
  const t = useT("assistant");
  const params = useSearchParams();
  const router = useRouter();
  const threadId = useMila((s) => s.threadId);
  const [rail, setRail] = useState(false);
  const wanted = params.get("t"); // until the store holds the chat in the address, show it opening, not a new chat
  const seeded = useRef(false);

  // The address wins on arrival (?t=<chat>, or ?q= from an "Ask about this" link); after that the chat drives it.
  useEffect(() => {
    if (seeded.current) return;
    seeded.current = true;
    const t0 = params.get("t");
    const q = params.get("q");
    if (t0) mila.setThread(t0);
    if (q) { mila.setThread(null); mila.seed(q); }
  }, [params]);
  const firstSync = useRef(true);
  useEffect(() => {
    if (firstSync.current) { firstSync.current = false; return; } // the store is still catching up with the address
    const want = threadId ? `/app/chat?t=${encodeURIComponent(threadId)}` : "/app/chat";
    const now = `${window.location.pathname}${window.location.search}`;
    if (now !== want) router.replace(want, { scroll: false });
  }, [threadId, router]);

  const call = useMilaCall();
  const pick = (id: string) => { mila.setThread(id); setRail(false); };
  const fresh = () => { mila.setThread(null); setRail(false); };
  return (
    <div className="as-page">
      <header className="as-page-bar">
        <IconLink href="/app" icon="back" label={t("backHome")} />
        <div className="as-page-title">
          <AgentAvatar size={26} state="still" />
          <span><b>{t("name")}</b><small>{t("pageBarSub")}</small></span>
        </div>
        <div className="as-page-actions">
          <IconButton className="as-page-menu" icon="chat" label={t("chatsMenu")} onClick={() => setRail(true)} />
          <IconButton icon="plus" label={t("newChat")} onClick={fresh} />
          {call && <IconButton icon="phone" label={call.active ? t("callOpen") : t("callStart")}
            onClick={() => (call.active ? call.showScreen(true) : call.open())} />}
        </div>
      </header>
      <div className="as-page-body">
        <aside className="as-rail" aria-label={t("chats")}>
          <Button className="as-rail-new" variant="secondary" icon="plus" onClick={fresh}>{t("newChat")}</Button>
          <ThreadList onPick={pick} />
        </aside>
        {call?.screen ? <div className="as-page-call"><CallView /></div>
          : <ChatSection origin="page" empty={<PageEmpty />} booting={!!wanted && wanted !== threadId} />}
      </div>
      <Sheet open={rail} onClose={() => setRail(false)} title={t("chats")}>
        <Button variant="secondary" icon="plus" block onClick={fresh}>{t("newChat")}</Button>
        <ThreadList onPick={pick} />
      </Sheet>
    </div>
  );
}
