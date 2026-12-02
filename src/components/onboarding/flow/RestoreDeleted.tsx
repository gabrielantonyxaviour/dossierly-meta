"use client";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui";
import { resetActivePerson } from "@/lib/client/person";
import { useLocale, useT } from "@/lib/i18n/client";
import { LOCALE_TAGS } from "@/lib/i18n/locales";

type Archive = { id: string; personId: string; name: string | null; archivedAt: number; purgeAt: number };

/** After "Delete this case and start again", the first setup screen offers the way back (Settings needs a case). */
export function RestoreDeleted() {
  const t = useT("settings");
  const tag = LOCALE_TAGS[useLocale()];
  const [archive, setArchive] = useState<Archive | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    fetch("/api/cases/archived", { cache: "no-store" }).then((r) => (r.ok ? r.json() : { archives: [] }))
      .then((j: { archives: Archive[] }) => { if (live) setArchive(j.archives.find((a) => a.personId === "me") ?? null); })
      .catch(() => undefined);
    return () => { live = false; };
  }, []);
  if (!archive) return null;
  const day = (ms: number) => new Intl.DateTimeFormat(tag, { day: "numeric", month: "long" }).format(new Date(ms));
  const restore = async () => {
    setBusy(true); setFailed(false);
    const r = await fetch(`/api/cases/archived/${encodeURIComponent(archive.id)}/restore`, { method: "POST" }).catch(() => null);
    if (!r?.ok) { setBusy(false); setFailed(true); return; }
    resetActivePerson();
    window.location.assign("/app");
  };
  return (
    <div className="ob-restore" role="note">
      <p className="ui-meta">{failed ? t("archiveFailed")
        : t("archiveRestoreBanner", { deleted: day(archive.archivedAt), erased: day(archive.purgeAt) })}</p>
      <Button size="sm" variant="soft" icon="refresh" loading={busy} onClick={() => void restore()}>{t("archiveRestoreBack")}</Button>
    </div>
  );
}
