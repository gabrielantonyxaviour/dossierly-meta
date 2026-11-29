import { beforeEach, vi } from "vitest";

// Every tax test exercises checkout code with synthetic data. An accidental network call fails the test.
beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Network is disabled in tax engine tests"); }));
});
