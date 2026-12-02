"use client";
import { Button, ButtonLink, Pill, Sheet } from "@/components/ui";
import { askMila } from "@/components/app/assistant/MilaProvider";
import type { CheckItem } from "@/lib/residence/checklist";
import { useT } from "@/lib/i18n/client";

/*
 * One checklist item, explained: what it is, why the application needs it, how to get it, and (for the accounts)
 * what to do without it. Ticking happens here, with an explicit button, so a tap on the list never ticks by accident.
 * Text lives in the "explain" namespace as <key>_what, <key>_why, <key>_how (one step per line) and <key>_none.
 */

const ACCOUNT_KEYS = new Set(["pesel", "trusted", "edelivery"]);

export function CheckSheet({ item, title, sub, vars, busy, onClose, onTick }: {
  item: CheckItem | null; title: string; sub: string; vars: Record<string, string | number>; busy: boolean;
  onClose: () => void; onTick: (done: boolean) => void;
}) {
  const t = useT("residence");
  const te = useT("explain");
  if (!item) return null;
  const text = (part: string) => {
    const key = `${item.key.replace(/For$/, "")}_${part}`; // the per-person fee rows share their explanation
    const s = te(key, vars);
    return s === key ? null : s;
  };
  const what = text("what");
  const why = text("why");
  const how = text("how")?.split("\n").map((s) => s.trim()).filter(Boolean) ?? [];
  const none = !item.done && ACCOUNT_KEYS.has(item.key) ? text("none") : null;
  const ask = () => {
    onClose();
    askMila(t(none ? "askItemDraftNone" : "askItemDraft", { title }));
  };
  const footer = (
    <>
      <Button variant="secondary" icon="mila" onClick={ask}>{t("askItem")}</Button>
      {!item.auto && (
        <Button variant={item.done ? "secondary" : "primary"} icon={item.done ? undefined : "check"} disabled={busy} loading={busy}
          onClick={() => onTick(!item.done)}>
          {item.done ? t("markNotDone") : t("markDone")}
        </Button>
      )}
    </>
  );
  return (
    <Sheet open onClose={onClose} title={title} footer={footer}>
      <div className="rs-explain">
        <p className="rs-explain-lead">
          <Pill tone={item.done ? "ok" : "neutral"}>{item.done ? t("stateDone") : t("stateTodo")}</Pill>
          <span>{item.auto ? t("autoTicked") : sub}</span>
        </p>
        {what && <section><h3>{t("explainWhat")}</h3><p>{what}</p></section>}
        {why && <section><h3>{t("explainWhy")}</h3><p>{why}</p></section>}
        {how.length > 0 && (
          <section><h3>{t("explainHow")}</h3><ol>{how.map((s) => <li key={s}>{s}</li>)}</ol></section>
        )}
        {none && <section className="rs-explain-none"><h3>{t("explainNone")}</h3><p>{none}</p></section>}
        {item.href && !item.done && (
          <ButtonLink href={item.href} size="sm" variant="secondary" icon="camera">{t("checkPhoto")}</ButtonLink>
        )}
      </div>
    </Sheet>
  );
}
