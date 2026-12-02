"use client";
import { useState } from "react";
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/admin-ui/ui/chart";
import { Tabs, TabsList, TabsTrigger } from "@/components/admin-ui/ui/tabs";
import { consoleApi, count, shortDay } from "./api";
import { EmptyRow, ErrorRow, Kpi, KpiRow, KpiSkeleton, LinesSkeleton, Panel, useLoad } from "./parts";

type Range = 7 | 30 | 90;
const chart = {
  pageviews: { label: "Page views", color: "var(--chart-2)" },
  visitors: { label: "Visitors", color: "var(--chart-1)" },
} satisfies ChartConfig;

const EVENT_LABEL: Record<string, string> = {
  signed_up: "Signed up", signed_in: "Signed in", trial_started: "Trial started", checkout_opened: "Checkout opened",
  case_created: "Case created", document_uploaded: "Letter uploaded", assistant_message: "Message to Mila",
  voice_call_started: "Voice call started",
};

/** Visits and product events from Larinova's own Umami (no cookies, no IP addresses). */
export function AnalyticsTab() {
  const [days, setDays] = useState<Range>(30);
  const { data, error, loading, reload } = useLoad(() => consoleApi.analytics(days), [days]);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={String(days)} onValueChange={(v) => setDays(Number(v) as Range)}>
          <TabsList><TabsTrigger value="7">7 days</TabsTrigger><TabsTrigger value="30">30 days</TabsTrigger><TabsTrigger value="90">90 days</TabsTrigger></TabsList>
        </Tabs>
        <a className="text-sm underline underline-offset-4" href="https://analytics.larinova.com" target="_blank" rel="noreferrer">Open Umami</a>
      </div>
      {error && !data && <ErrorRow message={error} onRetry={() => void reload()} />}
      {loading && !data && <KpiSkeleton />}
      {data && !data.configured && (
        <Panel title="Analytics"><EmptyRow title="Not connected yet" description="The read-only Umami login is being set up. Visits are already being counted." /></Panel>
      )}
      {data?.configured && data.stats && (
        <>
          <KpiRow>
            <Kpi label="Visitors" value={count(data.stats.visitors)} sub={`last ${days} days`} />
            <Kpi label="Visits" value={count(data.stats.visits)} sub={`${count(data.stats.pageviews)} page views`} />
            <Kpi label="Bounce rate" value={data.stats.visits ? `${Math.round((data.stats.bounces / data.stats.visits) * 100)}%` : "—"} sub="left after one page" />
            <Kpi label="Avg. visit" value={data.stats.visits ? `${Math.round(data.stats.totaltime / data.stats.visits / 60)} min` : "—"} sub="time on site" />
          </KpiRow>
          <Panel title="Visits per day">
            {(data.daily ?? []).length === 0 ? <p className="text-sm text-muted-foreground">No visits in this range.</p> : (
              <ChartContainer config={chart} className="aspect-auto h-56 w-full">
                <AreaChart data={data.daily} margin={{ left: 0, right: 8 }}>
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="day" tickLine={false} axisLine={false} tickMargin={8} minTickGap={24} tickFormatter={shortDay} />
                  <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={32} />
                  <ChartTooltip content={<ChartTooltipContent labelFormatter={(v) => shortDay(String(v))} />} />
                  <Area dataKey="pageviews" type="linear" stroke="var(--color-pageviews)" fill="var(--color-pageviews)" fillOpacity={0.12} />
                  <Area dataKey="visitors" type="linear" stroke="var(--color-visitors)" fill="var(--color-visitors)" fillOpacity={0.12} />
                </AreaChart>
              </ChartContainer>
            )}
          </Panel>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Panel title="Product events" description="What people did">
              <CountList rows={(data.events ?? []).map((e) => ({ key: e.name, label: EVENT_LABEL[e.name] ?? e.name, n: e.count }))} />
            </Panel>
            <Panel title="Top pages">
              <CountList rows={(data.pages ?? []).map((p) => ({ key: p.path, label: p.path, n: p.count }))} mono />
            </Panel>
          </div>
        </>
      )}
      {loading && data && <LinesSkeleton rows={1} />}
    </div>
  );
}

function CountList({ rows, mono }: { rows: { key: string; label: string; n: number }[]; mono?: boolean }) {
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">Nothing in this range.</p>;
  return (
    <ul className="flex flex-col gap-2">
      {rows.slice(0, 10).map((r) => (
        <li key={r.key} className="flex items-center justify-between gap-3 text-sm">
          <span className={`truncate ${mono ? "font-mono text-xs" : ""}`}>{r.label}</span>
          <span className="shrink-0 tabular-nums text-muted-foreground">{count(r.n)}</span>
        </li>
      ))}
    </ul>
  );
}
