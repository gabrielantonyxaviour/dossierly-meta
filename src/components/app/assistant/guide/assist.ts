import type { TargetId } from "@/lib/assistant/registry/targets";

/*
 * The only way Mila addresses the page: data attributes on registered controls (docs/mila-s2-contracts.md §1.4).
 * A screen spreads `{...assist("letter.delivery.count")}`; the UI kit never imports the assistant.
 */
export type AssistProps = {
  "data-assist-target": TargetId;
  "data-assist-value"?: string;
  "data-assist-touched"?: "";
};

export function assist(id: TargetId, opts: { value?: string | null; touched?: boolean } = {}): AssistProps {
  const p: AssistProps = { "data-assist-target": id };
  if (opts.value) p["data-assist-value"] = opts.value;
  if (opts.touched) p["data-assist-touched"] = "";
  return p;
}
