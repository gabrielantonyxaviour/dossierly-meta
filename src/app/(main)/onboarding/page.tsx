import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentAccount } from "@/lib/server/account";
import { getEnv } from "@/lib/server/env";
import { freshFirstRun } from "@/lib/dev/fresh";
import { OnboardingEntry } from "@/components/onboarding/flow/OnboardingEntry";
import { getT } from "@/lib/i18n/server";
import "./flow.css";
import "./inbox.css";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("onboarding");
  return { title: t("metaTitle"), robots: { index: false, follow: false } };
}
export const dynamic = "force-dynamic";

/** New accounts onboard, unfinished setups resume at their step, completed ones go to their case. */
export default async function Page({ searchParams }: { searchParams: Promise<{ connection?: string; again?: string; fresh?: string }> }) {
  const account = await currentAccount();
  if (!account) redirect("/signin?next=%2Fonboarding");
  const env = getEnv();
  // Previews: ?fresh=1 is a true first run (empty case, Google disconnected). Production ignores it.
  if ((await searchParams).fresh === "1" && env.APP_ENV !== "production") {
    await freshFirstRun(env, account.accountId, { disconnect: true });
    redirect("/onboarding");
  }
  return <OnboardingEntry again={(await searchParams).again === "1"} />;
}
