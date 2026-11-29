import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";

it("keeps the holder's live address, forwarding confirmation, pool claim and failed retry receipt", () => {
  const db = new DatabaseSync(":memory:");
  const migrate = (name: string) => db.exec(readFileSync(`migrations/${name}.sql`, "utf8"));
  try {
    for (const name of ["0007_watch", "0009_inbound", "0011_inbound_pool"]) migrate(name);
    db.exec(`INSERT INTO inbound_addresses VALUES ('account','case-aaaaaaaaaa',91,92,'246813',NULL,93);
      INSERT INTO inbound_pool VALUES ('case-aaaaaaaaaa','account',91);
      INSERT INTO watch_messages(account_id,message_id,status,attempts,claimed_at)
        VALUES ('account','inb_1','failed',2,94);`);
    migrate("0015_people_inbound");
    expect(db.prepare("SELECT * FROM inbound_addresses").get()).toMatchObject({
      person_id: "me", account_id: "account", local_part: "case-aaaaaaaaaa", created_at: 91,
      rotated_at: 92, confirm_code: "246813", confirm_at: 93,
    });
    expect(db.prepare("SELECT * FROM inbound_pool").get()).toMatchObject({
      claimed_by: "account", person_id: "me", local_part: "case-aaaaaaaaaa",
    });
    expect(db.prepare("SELECT * FROM watch_messages").get()).toMatchObject({
      person_id: "me", account_id: "account", message_id: "inb_1", status: "failed", attempts: 2, claimed_at: 94,
    });
    expect(() => db.exec(`INSERT INTO inbound_addresses(account_id,person_id,local_part,created_at)
      VALUES ('account','anna','case-aaaaaaaaaa',100)`)).toThrow();
  } finally {
    db.close();
  }
});
