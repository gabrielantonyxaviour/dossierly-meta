export function warsawToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Warsaw", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(now);
}

export function warsawDate(iso: string): string {
  return warsawToday(new Date(iso));
}

/** Wall-clock time in Warsaw ("10:30"), whatever offset the ISO timestamp was stored with. */
export function warsawTime(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Warsaw", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(new Date(iso));
}
