"use client";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/admin-ui/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/admin-ui/ui/tabs";
import { adminApi } from "@/components/admin/types";
import { AccessTab, AuditTab } from "./AccessTab";
import { AnalyticsTab } from "./AnalyticsTab";
import { OverviewTab } from "./OverviewTab";
import { useLoad } from "./parts";
import { SupportTab } from "./SupportTab";
import { UsageTab } from "./UsageTab";

/* Dossierly's admin console for Gabriel and Gokul: one header, six views as horizontal tabs, each view in the URL hash. */

const TABS = [
  ["overview", "Overview"], ["support", "Support"], ["usage", "AI usage"],
  ["access", "Trials & access"], ["analytics", "Analytics"], ["audit", "Audit log"],
] as const;
type Tab = (typeof TABS)[number][0];
const isTab = (v: string): v is Tab => TABS.some(([k]) => k === v);

export function AdminConsole({ me }: { me: string }) {
  const [tab, setTab] = useState<Tab>("overview");
  const summary = useLoad(adminApi.summary);
  useEffect(() => {
    const read = () => { const h = window.location.hash.slice(1); if (isTab(h)) setTab(h); };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  const go = useCallback((t: string) => {
    if (!isTab(t)) return;
    setTab(t);
    history.replaceState(null, "", `#${t}`);
  }, []);

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 sm:px-6 lg:py-8">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h1 className="text-xl font-semibold tracking-tight">Dossierly admin</h1>
          <p className="text-sm text-muted-foreground">Signed in as {me}. Every change is written to the audit log.</p>
        </div>
        <Button variant="outline" size="sm" nativeButton={false} render={<a href="/app" />}>Back to the app</Button>
      </header>
      <Tabs value={tab} onValueChange={(v) => go(String(v))} className="flex flex-col gap-6">
        <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <TabsList>
            {TABS.map(([k, label]) => <TabsTrigger key={k} value={k}>{label}</TabsTrigger>)}
          </TabsList>
        </div>
        <TabsContent value="overview"><OverviewTab go={go} /></TabsContent>
        <TabsContent value="support"><SupportTab me={me} /></TabsContent>
        <TabsContent value="usage"><UsageTab /></TabsContent>
        <TabsContent value="access"><AccessTab s={summary} /></TabsContent>
        <TabsContent value="analytics"><AnalyticsTab /></TabsContent>
        <TabsContent value="audit"><AuditTab s={summary} /></TabsContent>
      </Tabs>
    </div>
  );
}
