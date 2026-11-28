import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";

/*
 * Gabriel, 18 Nov 2026: no native browser UI anywhere. This parses every .tsx/.ts file under src and fails on:
 * native date/time, select, checkbox, radio, file, number, range and colour inputs; title= tooltips on DOM
 * elements and <title> inside SVG; alert/confirm/prompt. The only allowed exceptions are listed below, each a
 * visually hidden input behind a themed control.
 */

const ROOT = join(__dirname, "../../src");
const BANNED_TYPES = new Set(["date", "datetime-local", "time", "month", "week", "checkbox", "radio", "file", "number", "range", "color"]);
/** Themed components that wrap a visually hidden native input for keyboard and screen-reader support. */
const WRAPPERS = new Set(["components/ui/Checkbox.tsx", "components/ui/Radio.tsx"]);
const TOOLTIP_OK = new Set(["iframe"]); // an iframe's title is its accessible name; browsers show no tooltip for it

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return files(p);
    return /\.(tsx|ts)$/.test(n) && !n.endsWith(".d.ts") ? [p] : [];
  });
}

const attr = (el: ts.JsxOpeningLikeElement, name: string) =>
  el.attributes.properties.find((a): a is ts.JsxAttribute => ts.isJsxAttribute(a) && a.name.getText() === name);
const literal = (a: ts.JsxAttribute | undefined) => {
  const init = a?.initializer;
  if (!init) return undefined;
  if (ts.isStringLiteral(init)) return init.text;
  if (ts.isJsxExpression(init) && init.expression && ts.isStringLiteralLike(init.expression)) return init.expression.text;
  return "(dynamic)";
};

export function scan(path: string, text: string): string[] {
  const rel = relative(ROOT, path);
  const src = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: string[] = [];
  const at = (n: ts.Node) => `${rel}:${src.getLineAndCharacterOfPosition(n.getStart()).line + 1}`;
  const visit = (n: ts.Node, inSvg: boolean) => {
    let svg = inSvg;
    if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
      const tag = n.tagName.getText();
      if (tag === "svg") svg = true;
      if (tag === "Link" && attr(n, "title")) out.push(`${at(n)} title= tooltip on <Link>`);
      if (/^[a-z]/.test(tag)) {
        if (tag === "select") out.push(`${at(n)} native <select>`);
        if (tag === "input") {
          const type = literal(attr(n, "type"));
          const hidden = !!attr(n, "hidden");
          if (type && BANNED_TYPES.has(type) && !WRAPPERS.has(rel) && !(type === "file" && hidden)) out.push(`${at(n)} native <input type="${type}">`);
          if (type === "(dynamic)") out.push(`${at(n)} <input> with a computed type`);
        }
        if (tag === "title" && inSvg) out.push(`${at(n)} <title> tooltip inside an SVG`);
        if (attr(n, "title") && !TOOLTIP_OK.has(tag)) out.push(`${at(n)} title= tooltip on <${tag}>`);
      }
    }
    if (ts.isCallExpression(n)) {
      const e = n.expression;
      const name = ts.isIdentifier(e) ? e.text : ts.isPropertyAccessExpression(e) && /^(window|globalThis|self)$/.test(e.expression.getText()) ? e.name.text : "";
      if (["alert", "confirm", "prompt"].includes(name)) out.push(`${at(n)} browser ${name}()`);
    }
    // children of an opening element are siblings of it in the AST, so carry the SVG flag through the JsxElement
    if (ts.isJsxElement(n) && n.openingElement.tagName.getText() === "svg") svg = true;
    ts.forEachChild(n, (c) => visit(c, svg));
  };
  visit(src, false);
  return out;
}

describe("no native browser controls in the UI", () => {
  it("finds none in src", () => {
    const found = files(ROOT).flatMap((p) => scan(p, readFileSync(p, "utf8")));
    expect(found.length, `\n${found.join("\n")}\n`).toBe(0);
  });

  it("catches each kind it is meant to catch", () => {
    const sample = [
      'const a = <input type="date" />;',
      'const b = <select><option /></select>;',
      'const c = <button title="Copy">x</button>;',
      'const d = <svg><title>Hi</title></svg>;',
      'window.confirm("Sure?");',
      'const e = <input type="file" />;',
      'const ok1 = <input type="file" hidden />;',
      'const ok2 = <iframe title="Letter" />;',
      'const ok3 = <TopBar title="Fine" />;',
    ].join("\n");
    const found = scan(join(ROOT, "sample.tsx"), sample);
    expect(found).toHaveLength(6);
    expect(found.join("\n")).toMatch(/date[\s\S]*select[\s\S]*button[\s\S]*SVG[\s\S]*confirm[\s\S]*file/);
  });
});
