"use client";
import { useMemo, useState } from "react";
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { useTable, type ColumnDef } from "@tanstack/react-table";
import { Badge } from "@/components/reui/badge";
import { DataGrid, DataGridContainer, dataGridFeatures, type DataGridFeatures } from "@/components/reui/data-grid/data-grid";
import { DataGridColumnHeader } from "@/components/reui/data-grid/data-grid-column-header";
import { DataGridPagination } from "@/components/reui/data-grid/data-grid-pagination";
import { DataGridTable } from "@/components/reui/data-grid/data-grid-table";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/admin-ui/ui/chart";
import { Tabs, TabsList, TabsTrigger } from "@/components/admin-ui/ui/tabs";
import { consoleApi, count, PLAN_LABEL, shortDay, usd, when, type UsageUser } from "./api";
import { ErrorRow, Kpi, KpiRow, KpiSkeleton, LinesSkeleton, Panel, useLoad } from "./parts";
import { AiCapsPanel } from "./SupportHours";

type Range = 7 | 30 | 90;
const chart = { usd: { label: "AI spend", color: "var(--chart-1)" } } satisfies ChartConfig;

function capBadge(pct: number) {
  if (pct >= 100) return <Badge variant="destructive-light">At cap</Badge>;
  if (pct >= 80) return <Badge variant="warning-light">{Math.round(pct)}%</Badge>;
  return <Badge variant="secondary">{Math.round(pct)}%</Badge>;
}

const columns: ColumnDef<DataGridFeatures, UsageUser>[] = [
  { id: "email", accessorFn: (u) => u.email ?? u.accountId, header: ({ column }) => <DataGridColumnHeader column={column} title="Person" />,
    cell: ({ row }) => <span className="truncate font-medium">{row.original.email ?? "No email"}</span>, size: 240 },
  { accessorKey: "plan", header: ({ column }) => <DataGridColumnHeader column={column} title="Plan" />,
    cell: ({ row }) => PLAN_LABEL[row.original.plan], size: 130 },
  { accessorKey: "usd", header: ({ column }) => <DataGridColumnHeader column={column} title="Spend in range" />,
    cell: ({ row }) => <span className="tabular-nums">{usd(row.original.usd)}</span>, size: 130 },
  { accessorKey: "calls", header: ({ column }) => <DataGridColumnHeader column={column} title="AI calls" />,
    cell: ({ row }) => <span className="tabular-nums">{count(row.original.calls)}</span>, size: 100 },
  { accessorKey: "pctOfCap", header: ({ column }) => <DataGridColumnHeader column={column} title="This month vs cap" />,
    cell: ({ row }) => (
      <span className="flex items-center gap-2 tabular-nums">
        {usd(row.original.monthUsd)} of {usd(row.original.capUsd)} {capBadge(row.original.pctOfCap)}
      </span>
    ), size: 220 },
  { accessorKey: "lastAt", header: ({ column }) => <DataGridColumnHeader column={column} title="Last used" />,
    cell: ({ row }) => <span className="text-muted-foreground tabular-nums">{when(row.original.lastAt)}</span>, size: 150 },
];

/** What AI costs, per day, per feature and per person, against each person's monthly cap. */
export function UsageTab() {
  const [days, setDays] = useState<Range>(30);
  const { data, error, loading, reload } = useLoad(() => consoleApi.usage(days), [days]);
  const users = useMemo(() => data?.users ?? [], [data]);
  const table = useTable({
    features: dataGridFeatures, data: users, columns, getRowId: (u) => u.accountId,
    initialState: { sorting: [{ id: "usd", desc: true }], pagination: { pageIndex: 0, pageSize: 20 } },
  });
  const atCap = users.filter((u) => u.pctOfCap >= 100).length;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={String(days)} onValueChange={(v) => setDays(Number(v) as Range)}>
          <TabsList>
            <TabsTrigger value="7">7 days</TabsTrigger>
            <TabsTrigger value="30">30 days</TabsTrigger>
            <TabsTrigger value="90">90 days</TabsTrigger>
          </TabsList>
        </Tabs>
        <span className="text-xs text-muted-foreground">Measured per call at the providers' list prices. Test accounts included.</span>
      </div>
      {error && !data && <ErrorRow message={error} onRetry={() => void reload()} />}
      {loading && !data && <KpiSkeleton />}
      {data && (
        <KpiRow>
          <Kpi label="AI spend" value={usd(data.totals.usd)} sub={`last ${days} days`} />
          <Kpi label="AI calls" value={count(data.totals.calls)} sub={`${count(data.totals.tokensIn + data.totals.tokensOut)} tokens`} />
          <Kpi label="People using AI" value={count(users.length)} sub="with at least one call" />
          <Kpi label="At their cap" value={count(atCap)} tone={atCap ? "warn" : "ok"} sub="this calendar month" />
        </KpiRow>
      )}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="min-w-0 lg:col-span-2">
          <Panel title="Spend per day" description="US dollars">
            {loading && !data && <LinesSkeleton rows={5} />}
            {data && (data.daily.length === 0 ? <p className="text-sm text-muted-foreground">No AI use in this range.</p> : (
              <ChartContainer config={chart} className="aspect-auto h-56 w-full">
                <AreaChart data={data.daily} margin={{ left: 0, right: 8 }}>
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="day" tickLine={false} axisLine={false} tickMargin={8} minTickGap={24} tickFormatter={shortDay} />
                  <YAxis tickLine={false} axisLine={false} width={44} tickFormatter={(v) => `$${Number(v).toFixed(2)}`} />
                  <ChartTooltip content={<ChartTooltipContent labelFormatter={(v) => shortDay(String(v))} />} />
                  <Area dataKey="usd" type="linear" stroke="var(--color-usd)" fill="var(--color-usd)" fillOpacity={0.15} />
                </AreaChart>
              </ChartContainer>
            ))}
          </Panel>
        </div>
        <Panel title="By feature" description="Where the spend goes">
          {loading && !data && <LinesSkeleton rows={4} />}
          {data && (data.byFeature.length === 0 ? <p className="text-sm text-muted-foreground">Nothing yet.</p> : (
            <ul className="flex flex-col gap-2">
              {data.byFeature.slice(0, 8).map((f) => (
                <li key={f.feature} className="flex items-center justify-between gap-3 text-sm">
                  <span className="truncate">{f.feature || "other"}</span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">{usd(f.usd)} · {count(f.calls)}</span>
                </li>
              ))}
            </ul>
          ))}
        </Panel>
      </div>
      <Panel title="People" description="Sorted by spend; click a column to sort" flush>
        <DataGrid table={table} recordCount={users.length} isLoading={loading && !data}
          emptyMessage="No one has used AI in this range." tableLayout={{ dense: true, headerBackground: true }}>
          <DataGridContainer>
            <DataGridTable />
          </DataGridContainer>
          <DataGridPagination />
        </DataGrid>
      </Panel>
      <AiCapsPanel />
    </div>
  );
}
