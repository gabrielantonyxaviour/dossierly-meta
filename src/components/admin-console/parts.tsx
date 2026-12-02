"use client";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Frame, FrameDescription, FrameHeader, FramePanel, FrameTitle } from "@/components/reui/frame";
import { Button } from "@/components/admin-ui/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/admin-ui/ui/empty";
import { Skeleton } from "@/components/admin-ui/ui/skeleton";
import { friendlyError, type ApiResult } from "@/lib/client/api";

/* Shared pieces: one Frame per region, each region owning its loading, empty and error states. */

export function useLoad<T>(fetcher: () => Promise<ApiResult<T>>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const load = useCallback(async () => {
    setLoading(true);
    const r = await fetcher();
    if (r.ok) { setData(r.data); setError(null); } else setError(friendlyError(r));
    setLoading(false);
  }, deps);
  useEffect(() => { void load(); }, [load]);
  return { data, error, loading, reload: load, setData };
}

export function Panel({ title, description, actions, children, flush }: {
  title: string; description?: string; actions?: ReactNode; children: ReactNode; flush?: boolean;
}) {
  return (
    <Frame>
      <FrameHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <FrameTitle>{title}</FrameTitle>
          {description && <FrameDescription>{description}</FrameDescription>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </FrameHeader>
      <FramePanel className={flush ? "p-0" : "flex min-w-0 flex-col gap-4"}>{children}</FramePanel>
    </Frame>
  );
}

export function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "ok" | "warn" | "bad" }) {
  const color = tone === "ok" ? "text-success" : tone === "warn" ? "text-warning" : tone === "bad" ? "text-destructive" : "text-foreground";
  return (
    <Frame>
      <FramePanel className="flex flex-col gap-2">
        <span className="text-sm font-medium text-muted-foreground">{label}</span>
        <span className={`text-2xl font-medium tracking-tight tabular-nums ${color}`}>{value}</span>
        {sub && <span className="text-xs text-muted-foreground tabular-nums">{sub}</span>}
      </FramePanel>
    </Frame>
  );
}

export function KpiRow({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">{children}</div>;
}

export function KpiSkeleton({ n = 4 }: { n?: number }) {
  return (
    <KpiRow>
      {Array.from({ length: n }, (_, i) => (
        <Frame key={i}><FramePanel className="flex flex-col gap-3"><Skeleton className="h-4 w-24" /><Skeleton className="h-7 w-20" /></FramePanel></Frame>
      ))}
    </KpiRow>
  );
}

export function ErrorRow({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2">
      <span className="text-sm text-destructive">{message}</span>
      <Button size="sm" variant="outline" onClick={onRetry}>Retry</Button>
    </div>
  );
}

export function EmptyRow({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
      {action}
    </Empty>
  );
}

export function LinesSkeleton({ rows = 5 }: { rows?: number }) {
  return <div className="flex flex-col gap-2">{Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-9 w-full" />)}</div>;
}
