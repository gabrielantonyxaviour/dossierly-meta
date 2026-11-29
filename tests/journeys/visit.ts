import { expect } from "vitest";
import { POST as visit } from "@/app/api/visit-plan/route";
import { POST as commit } from "@/app/api/look/commit/route";
import { currentStage } from "@/lib/residence/stage";
import type { VisitEvent } from "@/lib/visit/types";
import { inputText, jsonBlocks, streamEvents, withClaude } from "./correspondence-model";
import type { JourneySession } from "./session";

const source = { url: "https://www.gov.pl/web/udsc", title: "Urząd do Spraw Cudzoziemców" };
const structure = {
  items: [{
    id: "passport", title: "Original passport", detail: "Bring your valid travel document.",
    matchKind: "passport", sourceIdx: 1,
  }],
  warnings: [], office: null,
};

export async function planVisit(session: JourneySession, appointmentId: string) {
  const before = await session.snapshot();
  expect(currentStage(before)).toBe("visit");
  const events = await withClaude((call) => {
    if (call.tools?.some((tool) => tool.name === "web_search")) {
      const query = inputText(call);
      expect(query).toContain("2027");
      if (before.profile.city) expect(query).toContain(before.profile.city);
      return [
        { type: "server_tool_use", name: "web_search", id: "srvtoolu_passport" },
        { type: "text", text: "Bring the original passport.", citations: [
          { type: "web_search_result_location", ...source, cited_text: "ważny dokument podróży" },
        ] },
      ];
    }
    expect(call.system).toContain("visit checklist");
    expect(inputText(call)).toContain(source.url);
    return jsonBlocks(structure);
  }, async () => streamEvents<VisitEvent>(
    await visit(session.req("/api/visit-plan", "POST", { appointmentId, save: true })),
  ));
  const plan = events.find((e) => e.type === "plan")?.plan;
  if (!plan) throw new Error("Visit route did not return a plan");
  expect(plan.appointment).toMatchObject({ id: appointmentId, at: "2027-01-12T09:30:00.000Z" });
  expect(plan.citations).toEqual([{ ...source, official: true }]);
  const passport = before.documents.find((doc) => doc.kind === "passport" && doc.status === "have");
  expect(plan.items[0]).toMatchObject({
    id: "passport", status: passport ? "have" : "missing", caseDocId: passport?.id ?? null, source,
  });
  if (!passport) {
    expect(plan.savedTaskIds).toHaveLength(1);
    const after = await session.snapshot();
    const task = after.tasks.find((t) => t.id === plan.savedTaskIds?.[0]);
    expect(task?.title).toBe("Bring: Original passport");
    expect(after.appointments.find((a) => a.id === appointmentId)?.prepTaskIds).toContain(task?.id);
  }
  const links = (await session.snapshot()).appointments.find((a) => a.id === appointmentId)?.prepTaskIds;
  const lookId = appointmentId.replace(/^apt_/, "");
  expect((await commit(session.req("/api/look/commit", "POST", { lookId }))).status).toBe(200);
  expect((await session.snapshot()).appointments.find((a) => a.id === appointmentId)?.prepTaskIds).toEqual(links);
  return plan;
}
