import "./tax-test-guard";
import { afterEach, expect, it, vi } from "vitest";
import { call } from "@/lib/client/api";
import { getActivePerson, personUrl, resetActivePerson, setActivePerson, subscribePerson } from "@/lib/client/person";

afterEach(resetActivePerson);

it("binds fetch and EventSource to the same selection, including an explicitly chosen holder", async () => {
  const changed = vi.fn();
  const unsub = subscribePerson(changed);
  const fetcher = vi.fn<(path: string, init: RequestInit) => Promise<Response>>()
    .mockResolvedValue(Response.json({}));
  vi.stubGlobal("fetch", fetcher);
  try {
    expect(personUrl("/api/case")).toBe("/api/case");
    setActivePerson("p_kasia");
    await call("/api/case");
    expect(new Headers(fetcher.mock.calls[0][1].headers).get("x-dossierly-person")).toBe("p_kasia");
    expect(personUrl("/api/file?t=1")).toBe("/api/file?t=1&person=p_kasia");
    expect(() => setActivePerson("u~p")).toThrow();
    expect(getActivePerson()).toBe("p_kasia");
    setActivePerson("me");
    expect(personUrl("/api/case")).toBe("/api/case?person=me");
    expect(changed).toHaveBeenCalledTimes(2);
  } finally {
    unsub();
    vi.unstubAllGlobals();
  }
});
