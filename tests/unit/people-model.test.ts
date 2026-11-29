import { expect, it, vi } from "vitest";
import { z } from "zod";
import { caseClient } from "@/lib/case/client";
import { maskerFor } from "@/lib/mask";
import { runModel } from "@/lib/model";
import type { ChatClient } from "@/lib/model/types";
import { caseKey } from "@/lib/people/identity";
import { listLedger } from "@/lib/server/ledger";
import { freshLocalEnv } from "@/lib/server/local";
import { listRuns } from "@/lib/server/runs";
import { createAccountUser } from "@/lib/server/session";

it("masks concurrent people's content independently and binds each run and ledger chain to its person", async () => {
  const env = freshLocalEnv();
  const account = "activity_holder";
  await createAccountUser(env, account, "device");
  const names = ["Mira Kowalska", "Felix Nowak"];
  const ids = ["relative", "client"];
  const extern = vi.spyOn(globalThis, "fetch").mockImplementation(() => { throw new Error("Unexpected network"); });
  try {
    await Promise.all(ids.map(async (id, index) => {
      const key = caseKey(account, id);
      const name = names[index];
      await env.DB.prepare("INSERT INTO people(user_id,id,relation,name) VALUES (?,?,?,?)")
        .bind(account, id, "friend", name).run();
      await caseClient(key, env).patchProfile({ fullName: name });
      const chat: ChatClient["chat"] = async (request) => {
        expect(request.origin).toBe("user");
        expect(request.model).toMatch(/^claude-/);
        expect(request.messages[1].content).toContain("[NAME_1]");
        expect(request.messages[1].content).not.toContain(name);
        return { content: '{"name":"[NAME_1]"}', usage: { tokensIn: 2, tokensOut: 1, cachedTokens: 0 } };
      };
      const out = await runModel({ env, userId: key, origin: "demo", client: { chat } }, {
        task: "interpret", system: "Echo.", input: name, schema: z.object({ name: z.string() }),
        maxTokens: 60, masker: maskerFor(), replay: () => ({ name: "" }),
      });
      expect(out.data.name).toBe(name);
      expect(await listRuns(env, key)).toMatchObject([{ personId: id, feature: "interpret" }]);
      expect(await listLedger(env, key)).toMatchObject({ entries: [{ personId: id, masked: 1 }], verified: true });
    }));
    expect(await listRuns(env, account)).toEqual([]);
    expect((await listLedger(env, account)).entries).toEqual([]);
  } finally {
    extern.mockRestore();
  }
});
