import type { Metadata } from "next";
import { getT } from "@/lib/i18n/server";
import { ShowStay } from "@/components/app/residence/ShowStay";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("residence");
  return { title: t("stayTitle") };
}

/** /app/stay: the Polish "show this" page about legal stay while the case runs. */
export default function Page() {
  return <ShowStay />;
}
