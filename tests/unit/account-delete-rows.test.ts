import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { personalDataStatements } from "@/lib/account/rows";
import { freshLocalEnv } from "@/lib/server/local";
import { createAccountUser } from "@/lib/server/session";
import { ACCOUNT, seedAccount } from "./account-delete-fixtures";

describe("account deletion review: retained rows", () => {
  it("replaces whole email tokens only and preserves promo references and admin-authored prose", async () => {
    const env = freshLocalEnv();
    await createAccountUser(env, ACCOUNT, "device");
    await env.DB.prepare("INSERT INTO email_identities VALUES ('ann@x.com', ?, 1)").bind(ACCOUNT).run();
    const rows = [
      ["neighbor", 123, "joann@x.com", "whitelist.used", "joann@x.com", "For joann@x.com"],
      ["extended", 123, "x-ann@x.com", "keep", "ann@x.com.au", "ann@x.com+more"],
      ["promo", 123, "ann@x.com", "promo.used", "SPRING", "pur_123"],
      ["admin", 123, ACCOUNT, "promo.created", "SPRING", "Created for another buyer"],
      ["tokens", 123, "<ann@x.com>", "keep", "[ann+tag@x.com]",
        "ann@x.com; (ann@x.com), joann@x.com and ann+tag@x.com"],
    ];
    for (const row of rows) {
      await env.DB.prepare("INSERT INTO audit_log VALUES (?, ?, ?, ?, ?, ?)").bind(...row).run();
    }
    await env.DB.batch(personalDataStatements(env, ACCOUNT, 456));
    const audit = (await env.DB.prepare("SELECT * FROM audit_log").all()).results;
    for (const row of rows.slice(0, 2)) {
      expect(audit.find(value => value.id === row[0])).toEqual({
        id: row[0], at: row[1], actor: row[2], action: row[3], subject: row[4], detail: row[5],
      });
    }
    expect(audit.find(row => row.id === "promo")).toEqual({
      id: "promo", at: 123, actor: "deleted", action: "promo.used", subject: "SPRING", detail: "pur_123",
    });
    expect(audit.find(row => row.id === "admin")).toEqual({
      id: "admin", at: 123, actor: ACCOUNT, action: "promo.created",
      subject: "SPRING", detail: "Created for another buyer",
    });
    expect(audit.find(row => row.id === "tokens")).toEqual({
      id: "tokens", at: 123, actor: "<deleted>", action: "keep", subject: "[ann+tag@x.com]",
      detail: "deleted; (deleted), joann@x.com and ann+tag@x.com",
    });
  });

  it("treats email punctuation literally rather than as a matching pattern", async () => {
    const env = freshLocalEnv();
    await createAccountUser(env, ACCOUNT, "device");
    await env.DB.prepare("INSERT INTO email_identities VALUES ('ann+tag@x.com', ?, 1)").bind(ACCOUNT).run();
    await env.DB.prepare(`INSERT INTO audit_log VALUES ('special',1,'ann+tag@x.com','keep',
      'ann+tag@x.com', 'ann+tag@x.com, joann+tag@x.com; annntag@xXcom')`).run();
    await env.DB.batch(personalDataStatements(env, ACCOUNT, 456));
    expect(await env.DB.prepare("SELECT actor,subject,detail FROM audit_log WHERE id='special'").first()).toEqual({
      actor: "deleted", subject: "deleted", detail: "deleted, joann+tag@x.com; annntag@xXcom",
    });
  });

  it("anonymizes runs without losing costs and retains only applied discounts with their purchase links", async () => {
    const env = freshLocalEnv();
    await seedAccount(env);
    await env.DB.prepare(`UPDATE runs SET tokens_in=101, tokens_out=37, cached_tokens=19,
      cost_micro=847 WHERE id='run'`).run();
    await env.DB.prepare(`INSERT INTO account_discounts
      (id,account_id,entry_id,percent,expires_at,created_at,applied_purchase_id)
      VALUES ('applied',?,'entry_applied',25,12345,100,'purchase')`).bind(ACCOUNT).run();
    const run = await env.DB.prepare("SELECT * FROM runs WHERE id='run'").first();
    const applied = await env.DB.prepare("SELECT * FROM account_discounts WHERE id='applied'").first();
    await env.DB.batch(personalDataStatements(env, ACCOUNT, 456));
    expect(await env.DB.prepare("SELECT * FROM runs WHERE id='run'").first()).toEqual({ ...run, user_id: null, person_id: null });
    expect((await env.DB.prepare("SELECT * FROM account_discounts").all()).results)
      .toEqual([{ ...applied, account_id: "deleted" }]);
  });

  it("erases the assistant's content-free progress and daily question count with the account", async () => {
    const env = freshLocalEnv();
    await createAccountUser(env, ACCOUNT, "device");
    await env.DB.prepare("INSERT INTO assistant_progress VALUES (?, 'count_deadline', 1)").bind(ACCOUNT).run();
    await env.DB.prepare("INSERT INTO budgets VALUES ('2026-11-30', ?, 'assistant_turns', 3000000)").bind(`user:${ACCOUNT}`).run();
    await env.DB.prepare("INSERT INTO budgets VALUES ('2026-11-30', 'global', 'assistant_usd', 1000)").run();
    await env.DB.batch(personalDataStatements(env, ACCOUNT, 456));
    expect((await env.DB.prepare("SELECT * FROM assistant_progress").all()).results).toEqual([]);
    expect((await env.DB.prepare("SELECT scope, kind FROM budgets").all()).results).toEqual([{ scope: "global", kind: "assistant_usd" }]);
  });

  it.each([true, false])("applies the migration with an existing ledger trigger: %s", existing => {
    const db = new DatabaseSync(":memory:");
    try {
      db.exec("CREATE TABLE ledger (user_id TEXT, chain_id TEXT)");
      if (existing) db.exec("CREATE TRIGGER ledger_no_delete BEFORE DELETE ON ledger BEGIN SELECT 1; END");
      db.exec(readFileSync("migrations/0013_account_deletion.sql", "utf8"));
      db.exec("INSERT INTO ledger VALUES ('retained','retained')");
      expect(() => db.exec("DELETE FROM ledger")).toThrow("append-only");
      db.exec("INSERT INTO account_deletions VALUES ('retained',1)");
      db.exec("DELETE FROM ledger");
      expect(db.prepare("SELECT COUNT(*) AS n FROM ledger").get()?.n).toBe(0);
    } finally { db.close(); }
  });
});
