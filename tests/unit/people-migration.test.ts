import "./tax-test-guard";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";
import { caseKey } from "@/lib/people/identity";

it("migrates pre-existing account rows to holder ids without copying or renaming the original case", () => {
  const db = new DatabaseSync(":memory:");
  const files = readdirSync("migrations").filter(f => f.endsWith(".sql")).sort();
  const apply = (name: string) => db.exec(readFileSync("migrations/" + name, "utf8"));
  try {
    files.filter(f => f < "0015").forEach(apply);
    db.exec(`INSERT INTO users(id,created_at,account_kind) VALUES ('u_zofia',1,'device');
      INSERT INTO household_members VALUES ('hm_olaf','u_zofia','Olaf Witkowski',2);
      INSERT INTO users(id,created_at) VALUES ('u_erased',3);
      INSERT INTO account_deletions VALUES ('u_erased',3);`);
    files.filter(f => f >= "0015").forEach(apply);
    const rows = db.prepare("SELECT user_id,id,imported FROM people").all();
    expect(rows).toEqual([{ user_id: "u_zofia", id: "me", imported: 0 }]);
    expect(caseKey(String(rows[0].user_id), String(rows[0].id))).toBe("u_zofia");
    expect(db.prepare("SELECT name FROM household_members WHERE holder_id='u_zofia'").get())
      .toMatchObject({ name: "Olaf Witkowski" });
  } finally { db.close(); }
});
