import { beforeEach, vi } from "vitest";

/*
 * Import this first in every assistant test. Nothing here may reach a network: a model call goes through the
 * scripted `fetch` seam (tests/unit/assistant-fixtures.ts), and any accidental global fetch fails the test.
 */
beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Network is disabled in assistant tests"); }));
});
