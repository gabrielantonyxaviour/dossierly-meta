"use client";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { Badge } from "@/components/reui/badge";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/admin-ui/ui/chart";
import { consoleApi, count, PLAN_LABEL, shortDay, usd, zl, type Plan } from "./api";
import { ErrorRow, Kpi, KpiRow, KpiSkeleton, LinesSkeleton, Panel, useLoad } from "./parts";

const chart = { count: { label: "Sign-ups", color: "var(--chart-1)" } } satisfies ChartConfig;

/** The day at a glance: people, plans, money, AI spend and what waits in support. */
export function OverviewTab({ go }: { go: (tab: string) => void }) {
  const { data, error, loading, reload } = useLoad(consoleApi.overview);
  if (error && !data) return <ErrorRow message={error} onRetry={() => void reload()} />;
  if (loading && !data) return <div className="flex flex-col gap-6"><KpiSkeleton /><LinesSkeleton rows={6} /></div>;
  if (!data) return null;
  const waiting = data.support.open;
  return (
    <div className="flex flex-col gap-6">
      <KpiRow>
        <Kpi label="People" value={count(data.users.total)} sub={`+${count(data.users.new7d)} this week · +${count(data.users.new30d)} in 30 days`} />
        <Kpi label="Paid" value={zl(data.purchases.paidPln)} sub={`${count(data.purchases.paidCount)} payments · ${zl(data.purchases.last30dPln)} in 30 days`} />
        <Kpi label="AI spend, 30 days" value={usd(data.ai.d30Usd)} sub={`${usd(data.ai.todayUsd)} today · ${usd(data.ai.d7Usd)} this week`} />
        <Kpi label="Support waiting" value={count(waiting)} tone={waiting ? "warn" : "ok"}
          sub={waiting ? `${count(data.support.unreadForAdmins)} unread messages` : "Nothing waiting"} />
      </KpiRow>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="min-w-0 lg:col-span-2">
          <Panel title="Sign-ups" description="New accounts per day, last 30 days">
            {data.signupsDaily.length === 0
              ? <p className="text-sm text-muted-foreground">No sign-ups in the last 30 days.</p>
              : (
                <ChartContainer config={chart} className="aspect-auto h-56 w-full">
                  <BarChart data={data.signupsDaily} margin={{ left: 0, right: 8 }}>
                    <CartesianGrid vertical={false} />
                    <XAxis dataKey="day" tickLine={false} axisLine={false} tickMargin={8} minTickGap={24} tickFormatter={shortDay} />
                    <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={28} />
                    <ChartTooltip content={<ChartTooltipContent labelFormatter={(v) => shortDay(String(v))} />} />
                    <Bar dataKey="count" fill="var(--color-count)" radius={4} />
                  </BarChart>
                </ChartContainer>
              )}
          </Panel>
        </div>
        <Panel title="Plans" description="Accounts on each plan now">
          <ul className="flex flex-col gap-2">
            {(Object.keys(PLAN_LABEL) as Plan[]).map((p) => (
              <li key={p} className="flex items-center justify-between gap-3 text-sm">
                <span>{PLAN_LABEL[p]}</span>
                <span className="tabular-nums text-muted-foreground">{count(data.plans[p] ?? 0)}</span>
              </li>
            ))}
            <li className="flex items-center justify-between gap-3 border-t border-border pt-2 text-sm">
              <span>Trials running</span>
              <Badge variant={data.trialsActive ? "info-light" : "secondary"}>{count(data.trialsActive)}</Badge>
            </li>
            {data.purchases.refundedCount > 0 && (
              <li className="flex items-center justify-between gap-3 text-sm">
                <span>Refunded payments</span><span className="tabular-nums text-muted-foreground">{count(data.purchases.refundedCount)}</span>
              </li>
            )}
          </ul>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="text-sm underline underline-offset-4" onClick={() => go("access")}>Give a trial</button>
            <button type="button" className="text-sm underline underline-offset-4" onClick={() => go("support")}>Open support</button>
          </div>
        </Panel>
      </div>
    </div>
  );
}
