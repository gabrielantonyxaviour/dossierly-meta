import { fixedLine } from "../../assistant/fixed-lines";
import { matchesAny } from "../../assistant/guards/phrases";
import { classifyAsk } from "../../assistant/guide/intent";
import { advanceScope, reach, scopeFor } from "../../assistant/guide/scope";
import { Ledger } from "../../assistant/ledger";
import { makeMasker } from "../../assistant/masking";
import { resolvePage, type ResolvedPage } from "../../assistant/page-context";
import { LIVE_TARGETS } from "../../assistant/registry/targets";
import { LIVE_WALKTHROUGH_IDS, walkthroughById } from "../../assistant/registry/walkthroughs";
import { uiActionsSchema, type PageContext } from "../../assistant/schema";
import { pointAt, startWalkthrough } from "../../assistant/tools/guide";
import type { ToolCtx } from "../../assistant/tools/types";
import type { CaseSnapshot } from "../../case/types";
import { warsawToday } from "../../case/warsaw";
import { isLocale } from "../../i18n/locales";

export class CallPage {
  private page: ResolvedPage | null = null;
  private invalidEntity = false;
  private version = 0;

  constructor(private snapshot: CaseSnapshot, private enabled: boolean, private lang: string, initial?: PageContext) {
    if (initial) this.update(initial);
  }

  update(context: PageContext) {
    this.page = resolvePage(context, this.snapshot);
    this.invalidEntity = !!context.entity && !this.page?.entity;
    this.version++;
    return `The person is now on ${this.page?.page ?? "an unknown page"}.`;
  }

  prompt() {
    if (!this.page) return "The current page is unavailable.";
    const { page, entity, rows } = this.page;
    const scope = scopeFor(this.page, this.snapshot);
    const locale = isLocale(this.lang) ? this.lang : "en";
    const description = `Current page: ${page}. Selected: ${entity?.id ?? "none"}. Visible rows: ${rows.join(", ")}.`;
    if (!this.enabled || this.invalidEntity) return description;
    const targets = LIVE_TARGETS.filter(t => !("reason" in reach(t, scope, this.snapshot)))
      .map(t => `${t.id} (${fixedLine(t.captionKey, locale)})`);
    return [
      description, "For a location request add POINT: <targetId>. Reachable controls: " + targets.join(", "),
      "For an explicitly requested walkthrough add GUIDE: <walkthroughId>. Live ids: " + LIVE_WALKTHROUGH_IDS.join(", "),
    ].join("\n");
  }

  /** Bind actions to the resolved page this reply saw. A page change during generation invalidates its controls. */
  forReply(text: string) {
    const version = this.version;
    const scope = scopeFor(this.page, this.snapshot);
    const locale = isLocale(this.lang) ? this.lang : "en";
    const intent = classifyAsk({ text, locale, mode: "chat", origin: "sheet" });
    const now = new Date();
    const ctx: ToolCtx = {
      snapshot: this.snapshot, ledger: new Ledger(warsawToday(now)), now, locale, scope,
      masker: makeMasker(this.snapshot),
      guide: { origin: "sheet", intent, hasPage: !!this.page, entityRefused: this.invalidEntity,
        actions: [], completed: new Set(), refusals: [], menu: null },
    };
    return (key: string, id: string) => {
      if (!this.enabled || !this.page || this.invalidEntity || version !== this.version) return [];
      let result;
      if (key === "POINT") result = pointAt({ target: id }, ctx);
      else if (key === "GUIDE" && walkthroughById(id)?.live) {
        // Spoken consent can refer to a walkthrough discussed in the preceding turn ("walk me through it").
        if (matchesAny(text, "choseShow") && !("walkthrough" in intent))
          ctx.guide.intent = { kind: "chosen", route: "show", walkthrough: id };
        if (ctx.guide.intent.kind !== "chosen" || ctx.guide.intent.walkthrough !== id) return [];
        result = startWalkthrough({ id }, ctx);
      }
      const actions = uiActionsSchema.safeParse(result?.actions).data ?? [];
      advanceScope(scope, actions);
      return actions;
    };
  }
}
