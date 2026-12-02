import type { Metadata } from "next";
import { getT } from "@/lib/i18n/server";
import { PeopleScreen } from "@/components/app/people/PeopleScreen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("people");
  return { title: t("title") };
}

/** /app/people: everyone this account runs a case for, with every open deadline in one list. */
export default function Page() {
  return <PeopleScreen />;
}
