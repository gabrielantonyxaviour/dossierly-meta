"use client";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/admin-ui/ui/button";
import { Input } from "@/components/admin-ui/ui/input";
import { Label } from "@/components/admin-ui/ui/label";
import { Switch } from "@/components/admin-ui/ui/switch";
import { friendlyError } from "@/lib/client/api";
import { consoleApi, type Plan, type Settings } from "./api";
import { ErrorRow, LinesSkeleton, Panel, useLoad } from "./parts";

const DAYS = [[1, "Mon"], [2, "Tue"], [3, "Wed"], [4, "Thu"], [5, "Fri"], [6, "Sat"], [7, "Sun"]] as const;

function useSettings() {
  const s = useLoad(consoleApi.settings);
  const save = async (patch: Partial<Settings>, done: string) => {
    const r = await consoleApi.saveSettings(patch);
    if (!r.ok) { toast.error(friendlyError(r)); return false; }
    s.setData(r.data); toast.success(done); return true;
  };
  return { ...s, save };
}

/** When people are told a person will answer. Outside these hours they see when to expect a reply. */
export function SupportHoursPanel() {
  const { data, error, loading, reload, save } = useSettings();
  const [days, setDays] = useState<number[]>([]);
  const [start, setStart] = useState("10:00");
  const [end, setEnd] = useState("18:00");
  useEffect(() => {
    if (!data) return;
    setDays(data.supportHours.days); setStart(data.supportHours.start); setEnd(data.supportHours.end);
  }, [data]);
  const valid = days.length > 0 && start < end;
  return (
    <Panel title="Support hours" description="Polish time. Shown to people before they write.">
      {error && !data && <ErrorRow message={error} onRetry={() => void reload()} />}
      {loading && !data && <LinesSkeleton rows={2} />}
      {data && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap gap-4">
            {DAYS.map(([n, label]) => (
              <Label key={n} className="flex items-center gap-2 text-sm font-normal">
                <Switch checked={days.includes(n)} onCheckedChange={(on) => setDays((d) => (on ? [...d, n].sort() : d.filter((x) => x !== n)))} />
                {label}
              </Label>
            ))}
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex flex-col gap-1.5"><Label htmlFor="hours-start">From</Label>
              <Input id="hours-start" type="time" value={start} onChange={(e) => setStart(e.target.value)} className="w-32" /></div>
            <div className="flex flex-col gap-1.5"><Label htmlFor="hours-end">Until</Label>
              <Input id="hours-end" type="time" value={end} onChange={(e) => setEnd(e.target.value)} className="w-32" /></div>
            <Button size="sm" disabled={!valid}
              onClick={() => void save({ supportHours: { ...data.supportHours, days, start, end } }, "Support hours saved")}>Save hours</Button>
          </div>
        </div>
      )}
    </Panel>
  );
}

const CAP_PLANS: [Plan, string][] = [["free", "Free"], ["trial", "Trial"], ["one_case", "One case"], ["household_year", "Household year"]];

/** Each person's AI spending cap per calendar month, by plan. Mila stops politely at the cap until the 1st. */
export function AiCapsPanel() {
  const { data, error, loading, reload, save } = useSettings();
  const [caps, setCaps] = useState<Record<Plan, string>>({ free: "", trial: "", one_case: "", household_year: "" });
  useEffect(() => {
    if (!data) return;
    const c = data.aiCapsUsdPerMonth;
    setCaps({ free: String(c.free), trial: String(c.trial), one_case: String(c.one_case), household_year: String(c.household_year) });
  }, [data]);
  const parsed = Object.fromEntries(CAP_PLANS.map(([p]) => [p, Number(caps[p])])) as Record<Plan, number>;
  const valid = CAP_PLANS.every(([p]) => caps[p] !== "" && Number.isFinite(parsed[p]) && parsed[p] >= 0 && parsed[p] <= 100);
  return (
    <Panel title="AI caps" description="Most a person's AI use may cost each month, in US dollars">
      {error && !data && <ErrorRow message={error} onRetry={() => void reload()} />}
      {loading && !data && <LinesSkeleton rows={2} />}
      {data && (
        <div className="flex flex-wrap items-end gap-3">
          {CAP_PLANS.map(([p, label]) => (
            <div key={p} className="flex flex-col gap-1.5">
              <Label htmlFor={`cap-${p}`}>{label}</Label>
              <Input id={`cap-${p}`} inputMode="decimal" value={caps[p]} className="w-28 tabular-nums"
                onChange={(e) => setCaps((c) => ({ ...c, [p]: e.target.value.replace(/[^\d.]/g, "").slice(0, 6) }))} />
            </div>
          ))}
          <Button size="sm" disabled={!valid} onClick={() => void save({ aiCapsUsdPerMonth: parsed }, "AI caps saved")}>Save caps</Button>
        </div>
      )}
    </Panel>
  );
}
