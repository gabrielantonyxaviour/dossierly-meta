import { ApiError } from "../http";
import { recordLedger } from "../ledger";
import { disconnect, disconnectRemote } from "./service";
import type { AccountRow, ConnectionsEnv } from "./types";

/** Active categories use the normal disconnect path; pending and superseded authorizations are removed too. */
export async function disconnectAll(env: ConnectionsEnv, accountId: string) {
  const logFailure = () => recordLedger(env, {
    userId: null, kind: "job", what: "account.delete.provider_failure", detail: { accountId },
  });
  for (const category of ["mail", "calendar"] as const) {
    try { await disconnect(env, accountId, category); }
    catch { await logFailure(); }
  }
  const { results } = await env.DB.prepare(
    `SELECT broker_id, provider, auth_config_id FROM connection_retirements WHERE account_id = ?
     UNION SELECT broker_id, provider, auth_config_id FROM connection_intents WHERE account_id = ?`,
  ).bind(accountId, accountId).all<Pick<AccountRow, "broker_id" | "provider" | "auth_config_id">>();
  for (const row of results) {
    try { await disconnectRemote(env, accountId, row); }
    catch (error) {
      if (!(error instanceof ApiError) || error.code !== "provider_connection_missing") await logFailure();
    }
  }
}
