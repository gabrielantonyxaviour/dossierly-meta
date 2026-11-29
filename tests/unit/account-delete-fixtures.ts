import type { Env } from "@/lib/server/env";
import { createAccountUser } from "@/lib/server/session";

export const ACCOUNT = "u_delete";
export const EMAIL = "marta.kowalska@example.test";
export const PERSONAL_TABLES = [
  "users", "email_identities", "email_login_challenges", "webauthn_credentials", "onboarding_progress",
  "people", "household_members", "connection_accounts", "connection_intents", "connection_event_receipts",
  "connection_usage", "connection_retirements", "watch_accounts", "watch_messages", "mcp_tokens", "tasks",
  "ledger", "asr_jobs", "referral_codes", "account_discounts", "inbound_addresses", "budgets", "assistant_progress",
];
export const BILLING_TABLES = [
  "purchases", "payments", "webhook_events", "redemptions", "credit_ledger", "entitlements", "referral_events", "runs",
];

/** Exercise every account-owned table from migrations, including email-only and indirect ownership. */
export async function seedAccount(env: Env) {
  await createAccountUser(env, ACCOUNT, "device");
  const q = (sql: string, ...args: unknown[]) => env.DB.prepare(sql).bind(...args);
  await env.DB.batch([
    q("INSERT INTO email_identities VALUES (?, ?, 1)", EMAIL, ACCOUNT),
    q(`INSERT INTO email_login_challenges (id,email,code_hash,browser_hash,created_at,expires_at) VALUES (
      'ec1' ,?, 'hash' , 'browser' ,1,2)`, EMAIL),
    q(`INSERT INTO email_login_challenges
      (id,email,code_hash,browser_hash,attach_user_id,created_at,expires_at) VALUES ( 'ec2' ,
      'alternate@example.test' , 'hash' , 'browser' ,?,1,2)`, ACCOUNT),
    q("INSERT INTO webauthn_credentials (id,user_id,public_key,created_at) VALUES ('cred',?,'key',1)", ACCOUNT),
    q("INSERT INTO onboarding_progress (account_id,updated_at) VALUES (?,1)", ACCOUNT),
    q("INSERT INTO household_members VALUES ('member',?,'Filip Kowalski',1)", ACCOUNT),
    q("INSERT INTO connection_accounts VALUES (?,'mail','gmail','ca_mail','ac_mail',?,'[]',1)", ACCOUNT, EMAIL),
    q("INSERT INTO connection_accounts VALUES (?,'calendar','googlecalendar','ca_calendar','ac_calendar',?,'[]',1)", ACCOUNT, EMAIL),
    q("INSERT INTO connection_intents VALUES ('state',?,'session','mail','gmail','ac_mail','ca_intent','/',2,NULL)", ACCOUNT),
    q("INSERT INTO connection_event_receipts VALUES (?,'request','hash','ca_calendar','calendar','event',NULL,1)", ACCOUNT),
    q("INSERT INTO connection_usage VALUES (?,'2026-11-29',1)", ACCOUNT),
    q("INSERT INTO connection_retirements VALUES (?,'ca_retired','gmail','ac_mail',1)", ACCOUNT),
    q("INSERT INTO watch_accounts (account_id,since) VALUES (?,1)", ACCOUNT),
    q("INSERT INTO watch_messages (account_id,message_id,status,claimed_at) VALUES (?,'mail','done',1)", ACCOUNT),
    q(`INSERT INTO mcp_tokens (id,account_id,case_user_id,name,scope,token_hash,prefix,created_at) VALUES (
      'token' ,?,?, 'Laptop' , 'read' , 'hash' , 'prefix' ,1)`, ACCOUNT, ACCOUNT),
    q(`INSERT INTO tasks (id,user_id,kind,input,created_at,updated_at) VALUES ( 'task' ,?, 'letter' ,
      'personal case' ,1,1)`, ACCOUNT),
    q("INSERT INTO runs (id,user_id,ts,model,ms,ran_on) VALUES ('run',?,1,'test',1,'local')", ACCOUNT),
    q(`INSERT INTO ledger (chain_id,seq,user_id,ts,kind,what,prev_hash,hash) VALUES (?,1,?,1, 'job' ,
      'personal case' , 'zero' , 'hash' )`, ACCOUNT, ACCOUNT),
    q(`INSERT INTO asr_jobs (id,user_id,lang,audio,created_at,updated_at) VALUES ( 'asr' ,?, 'pl' ,
      'private speech' ,1,1)`, ACCOUNT),
    q("INSERT INTO referral_codes VALUES ('MARTA',?,1)", ACCOUNT),
    q(`INSERT INTO account_discounts (id,account_id,entry_id,percent,created_at) VALUES ( 'discount' ,?,
      'whitelist' ,50,1)`, ACCOUNT),
    q("INSERT INTO inbound_pool (local_part,claimed_by,claimed_at) VALUES ('case-aaaaaaaaaa',?,1)", ACCOUNT),
    q("INSERT INTO inbound_pool (local_part,claimed_by,claimed_at) VALUES ('case-bbbbbbbbbb',NULL,NULL)"),
    q("INSERT INTO inbound_addresses (account_id,local_part,created_at) VALUES (?,'case-aaaaaaaaaa',1)", ACCOUNT),
    q("INSERT INTO budgets VALUES ('2026-11-29',?,'search_calls',1)", `user:${ACCOUNT}`),
    q("INSERT INTO budgets VALUES ('2026-11-29',?,'assistant_turns',1000000)", `user:${ACCOUNT}`),
    q("INSERT INTO assistant_progress VALUES (?,'count_deadline',1)", ACCOUNT),
    q(`INSERT INTO purchases
      (id,user_id,plan,base_grosz,amount_grosz,reserved_until,created_at,promo_id,status) VALUES ( 'purchase'
      ,?, 'one_case' ,100,50,2,1, 'promo' , 'succeeded' )`, ACCOUNT),
    q("INSERT INTO payments (webhook_id,event_type,user_id,created_at) VALUES ('payment','paid',?,1)", ACCOUNT),
    q("INSERT INTO webhook_events VALUES ('webhook','paid',1,'granted')"),
    q("INSERT INTO redemptions VALUES (?,'code_hash',1)", ACCOUNT),
    q("INSERT INTO credit_ledger VALUES ('credit',?,100,'referral_reward','purchase',1)", ACCOUNT),
    q(`INSERT INTO entitlements (id,user_id,purchase_id,plan,people_limit,starts_at,expires_at) VALUES (
      'entitlement' ,?, 'purchase' , 'one_case' ,1,1,2)`, ACCOUNT),
    q("INSERT INTO referral_events VALUES ('purchase','u_referrer',?,'granted')", ACCOUNT),
    q("INSERT INTO promo_codes (id,code,percent,plans,created_by,created_at) VALUES ('promo','SPRING',50,'[]',?,1)", EMAIL),
    q(`INSERT INTO email_whitelist (id,email,grant_kind,created_by,created_at,used_at,used_by_account) VALUES
      ( 'whitelist' ,?, 'one_case' , 'admin' ,1,1,?)`, EMAIL, ACCOUNT),
    q("INSERT INTO audit_log VALUES ('audit',1,?,'whitelist.used',?,'Marta Kowalska signed in')", EMAIL, EMAIL),
    q("INSERT INTO audit_log VALUES ('promo_audit',1,?,'promo.used','SPRING',?)", EMAIL, `Purchase by ${ACCOUNT}`),
  ]);
}
