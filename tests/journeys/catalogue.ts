import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";
import { expect } from "vitest";
import { LOCALES } from "@/lib/i18n/locales";
import { MESSAGES } from "@/messages";
import { PERMIT_TYPES, RESIDENCE_STAGES, SITUATIONS, type CaseSnapshot } from "@/lib/case/types";
import { GROUP_ORDER, checklist } from "@/lib/residence/checklist";
import { LEGAL_HELP } from "@/lib/residence/model";

function literalKeys(expression: ts.Expression): string[] {
  if (ts.isStringLiteralLike(expression)) return [expression.text];
  return ts.isConditionalExpression(expression)
    ? [...literalKeys(expression.whenTrue), ...literalKeys(expression.whenFalse)] : [];
}

/** Independently check call sites. Catalogue parity alone misses a typo absent from English as well. */
export function checkStageKeys(snapshots: CaseSnapshot[]) {
  const keys = new Set<string>();
  const directory = resolve("src/components/app/residence");
  for (const file of readdirSync(directory, { recursive: true, encoding: "utf8" })) {
    if (!/\.tsx?$/.test(file)) continue;
    const source = ts.createSourceFile(file, readFileSync(resolve(directory, file), "utf8"),
      ts.ScriptTarget.Latest, false, ts.ScriptKind.TSX);
    function walk(n: ts.Node) {
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === "t" && n.arguments[0]) {
        for (const k of literalKeys(n.arguments[0])) keys.add(k);
      }
      ts.forEachChild(n, walk);
    }
    walk(source);
  }
  const dynamic = [
    "famCheckWork", "famCheckBlue", "famCheckOther",
    ...RESIDENCE_STAGES.map(s => `stage_${s}`),
    ...["start", "prepare", "file", "waiting", "after"].map(s => `title_${s}`),
    ...GROUP_ORDER.map(g => `group_${g}`),
    ...PERMIT_TYPES.map(g => `permitShort_${g}`),
    ...LEGAL_HELP.map(h => `help_${h.id}`),
    ...SITUATIONS.flatMap(s => ["", "Sub", "Short"].map(suffix => `sit${s[0].toUpperCase()}${s.slice(1)}${suffix}`)),
    ...["Work", "Blue", "Study", "Family"].flatMap(g => [`ground${g}`, `ground${g}Sub`]),
    ...["Formal", "Evidence", "Appear"].flatMap(k => [`kind${k}`, `kind${k}Body`]),
    ...["Keep", "First", "Study", "Family", "Other"].flatMap(k => [`work${k}`, `work${k}Sub`]),
    ...snapshots.flatMap(c => checklist(c).flatMap(i => [`check_${i.key}`, `check_${i.key}Sub`])),
  ];
  for (const key of dynamic) keys.add(key);
  for (const locale of LOCALES) {
    const messages: Record<string, string> = MESSAGES[locale].residence ?? {};
    expect([...keys].filter(key => !messages[key]?.trim()), `${locale} missing residence screen strings`).toEqual([]);
  }
}
