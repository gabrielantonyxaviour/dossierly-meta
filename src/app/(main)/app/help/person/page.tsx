import type { Metadata } from "next";
import { PersonChat } from "@/components/app/support/PersonChat";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("support");
  return { title: t("metaTitle") };
}

export default function TalkToAPerson() {
  return <PersonChat />;
}
