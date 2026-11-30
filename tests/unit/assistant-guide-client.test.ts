import "./assistant-nolive";
import { createElement } from "react";
import { jsx } from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { MilaGuideMount, MilaProvider } from "@/components/app/assistant/MilaProvider";
import { useThread } from "@/components/app/assistant/useThread";
import { walkthrough } from "@/components/app/assistant/guide/walkthrough-store";
import * as dom from "@/components/app/assistant/guide/dom";

vi.mock("next/navigation", () => ({
  usePathname: () => "/app",
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/components/app/assistant/guide/AssistLayer", () => ({ AssistLayer: () => "guide mounted" }));
afterEach(() => { walkthrough.end(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it.each([false, true])("mounts the guide and includes its inputs only when enabled (%s)", async guide => {
  let send!: ReturnType<typeof useThread>["send"];
  function Chat() {
    send = useThread(null, "sheet").send;
    return createElement(MilaGuideMount);
  }
  const html = renderToStaticMarkup(jsx(MilaProvider, {
    enabled: true, guide, children: createElement(Chat),
  }));
  expect(html.includes("guide mounted")).toBe(guide);

  walkthrough.start("count_deadline");
  const targets = vi.spyOn(dom, "visibleTargets").mockReturnValue(["nav.case"]);
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response(null, { status: 503 }));
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("fetch", fetch);
  const route_choice = { walkthrough: "count_deadline", route: "show" } as const;
  await send("Show me", { page: "home" }, { route_choice });
  expect(targets).toHaveBeenCalledTimes(guide ? 1 : 0);
  expect(fetch).toHaveBeenCalledTimes(1);
  const input = JSON.parse(String(fetch.mock.calls[0]![1]?.body));
  expect(input.page_context).toEqual(guide ? { page: "home", targets: ["nav.case"] } : { page: "home" });
  if (guide) {
    expect(input).toMatchObject({ route_choice, walkthrough: { id: "count_deadline", step: "open" } });
  } else {
    expect(input).not.toHaveProperty("route_choice");
    expect(input).not.toHaveProperty("walkthrough");
  }
});
