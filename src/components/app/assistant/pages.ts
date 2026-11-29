/* Which page id a route is, for the chip and prompts when the screen itself registers nothing more specific. */
const ROUTES: [RegExp, string][] = [
  [/^\/app\/?$/, "home"],
  [/^\/app\/case\/documents\/[^/]+/, "letter"],
  [/^\/app\/case\/deadlines\/[^/]+/, "deadline"],
  [/^\/app\/case(\/|$)/, "case"],
  [/^\/app\/residence\/[^/]+/, "residence"],
  [/^\/app\/people/, "people"],
  [/^\/app\/(look|letters)(\/|$)/, "look"],
  [/^\/app\/stay/, "stay"],
  [/^\/app\/plan/, "plan"],
  [/^\/app\/(settings|connections)/, "settings"],
  [/^\/app\/notifications/, "notifications"],
  [/^\/app\/help/, "help"],
];

export function routePage(path: string): string {
  return ROUTES.find(([re]) => re.test(path))?.[1] ?? "other";
}

/** Routes where Mila never appears: the call, the live counter and rehearsal, and the full chat page itself. */
export const NO_SHEET = ["/app/chat", "/app/call", "/app/counter/live", "/app/rehearse/live"];
export const noSheet = (path: string) => NO_SHEET.some((r) => path === r || path.startsWith(`${r}/`));
