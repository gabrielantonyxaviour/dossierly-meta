// These isolated provider tests use generated inputs. Mark them as evaluation calls at the test boundary.
import { vi } from "vitest";

vi.mock("@/lib/model/gate", async (load) => {
  const gate = await load<typeof import("@/lib/model/gate")>();
  return {
    ...gate,
    normaliseOrigin: () => "eval",
    providerAllowed: (provider: Parameters<typeof gate.providerAllowed>[0]) => gate.providerAllowed(provider, "eval"),
  };
});
