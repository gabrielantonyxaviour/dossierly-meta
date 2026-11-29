import type { Metadata } from "next";
import { getT } from "@/lib/i18n/server";
import { Suspense } from "react";
import { AgentChat } from "@/components/app/chat/AgentChat";
import { MilaGate } from "@/components/app/assistant/MilaGate";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("chat");
  return { title: t("metaTitle") };
}

/** With Mila on for this account the page is hers; otherwise today's chat, unchanged. */
export default function Page() {
  return <Suspense><MilaGate fallback={<AgentChat />} /></Suspense>;
}
