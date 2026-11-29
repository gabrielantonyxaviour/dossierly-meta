import type { ToolSpec } from "../../model/anthropic-tools";
import { CASE_TABS, NAV_PAGES } from "../registry/pages";
import { LIVE_WALKTHROUGH_IDS } from "../registry/walkthroughs";

const str = { type: "string" };
const entity = { type: "object", properties: { kind: str, id: str } };
const spec = (name: string, description: string, properties: Record<string, unknown>, required: string[]): ToolSpec =>
  ({ type: "function", function: { name, description, parameters: { type: "object", properties, required } } });

export const guideSpecs = [
  spec("app_guide", "Find registered places, their labels and available walkthroughs. Omit topic for this page.",
    { topic: str }, []),
  spec("point_at", "Point to a registered control. Use its id from ON SCREEN or app_guide.",
    { target: str, entity }, ["target"]),
  spec("navigate", "Open a registered page or Case tab. Pass the item's id on a detail page.",
    { page: { enum: NAV_PAGES }, tab: { enum: CASE_TABS }, entity }, ["page"]),
  spec("start_walkthrough", "Start the chosen guided steps. Live ids: " + LIVE_WALKTHROUGH_IDS.join(", "),
    { id: str, document_id: str }, ["id"]),
  spec("count_deadline", "Preview a letter deadline. Use only delivery answers the person gave and a calendar date " +
    "they typed or the letter states. Ask for missing answers. Nothing is saved.",
    { document_id: str, route: { enum: ["hand", "awizo", "online"] }, done: { type: "boolean" },
      inbox: { enum: ["e_urzad_skarbowy", "e_doreczenia"] }, date: str }, ["document_id", "route", "date"]),
];
