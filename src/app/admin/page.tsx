import { redirect } from "next/navigation";
import { AdminConsole } from "@/components/admin-console/AdminConsole";
import { isAdminAccount, verifiedEmail } from "@/lib/admin/auth";
import { currentAccount } from "@/lib/server/account";
import { getEnv } from "@/lib/server/env";

export const dynamic = "force-dynamic";

/** Server-gated: no session goes to sign-in; a non-admin sees a plain 403 and no admin data is ever sent. */
export default async function AdminPage() {
  const account = await currentAccount();
  if (!account) redirect("/signin?next=/admin");
  const env = getEnv();
  if (!(await isAdminAccount(env, account.accountId))) {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-1 p-8 text-center">
        <h1 className="text-lg font-semibold tracking-tight">No access</h1>
        <p className="text-sm text-muted-foreground">This page is only for Dossierly's team.</p>
        <a className="mt-3 text-sm underline underline-offset-4" href="/app">Back to Dossierly</a>
      </main>
    );
  }
  return <AdminConsole me={(await verifiedEmail(env, account.accountId)) ?? ""} />;
}
