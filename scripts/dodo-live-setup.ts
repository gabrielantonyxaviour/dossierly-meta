/**
 * Idempotent LIVE Dodo setup for Dossierly inside the existing Larinova business (no new business):
 *   1. the "Dossierly" brand (name, site, support email, statement descriptor) with its logo;
 *   2. the two one-time PLN products (VAT included), each with an image, a description that links the terms and privacy
 *      policy, and metadata { app: "dossierly", plan } so a re-run finds them;
 *   3. the FOUNDING100 discount (50.25% off One case, 100 uses);
 *   4. the payment webhook to https://dossierly.larinova.com/api/billing/webhook.
 * With --put-secrets it also stores the live API key and the webhook signing key as Worker secrets (env larinova).
 * Nothing secret is ever printed. Product ids go to scripts/dodo-products.live.json (not secret).
 *
 * Run: secrets run --guarded DOSSIERLY_DODO_LIVE_API_KEY --reason "…" -- npx tsx scripts/dodo-live-setup.ts [--put-secrets]
 * Zdam shares this business; its webhook ignores Dossierly payments (no Zdam plan) and ours ignores Zdam's (no purchase).
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Run from the repository root. */
const ROOT = process.cwd();
const BASE = "https://live.dodopayments.com";
const SITE = "https://dossierly.larinova.com";
const key = process.env.DOSSIERLY_DODO_LIVE_API_KEY;
if (!key) throw new Error("DOSSIERLY_DODO_LIVE_API_KEY is missing (run through `secrets run`)");
if (!key.startsWith("dodo_live_") && !process.argv.includes("--any-key")) throw new Error("That is not a live key (expected the dodo_live_ prefix)");
const putSecrets = process.argv.includes("--put-secrets");
const say = (s: string) => process.stdout.write(`${s}\n`);

async function dodo<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method, headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${text.slice(0, 400)}`);
  return (text ? JSON.parse(text) : {}) as T;
}
const items = <T>(r: { items?: T[]; data?: T[] } | T[]): T[] => (Array.isArray(r) ? r : (r.items ?? r.data ?? []));

/**
 * Presigned upload: Dodo returns a URL valid for 60 s and an image id. The file is PUT to the URL, and the image only
 * shows once the product or brand is PATCHed with that image id (checked live, 1 Dec 2026).
 */
async function upload(kind: "products" | "brands", id: string, file: string) {
  const { url, image_id } = await dodo<{ url: string; image_id: string }>("PUT", `/${kind}/${id}/images${kind === "products" ? "?force_update=true" : ""}`);
  const res = await fetch(url, { method: "PUT", headers: { "content-type": "image/png" }, body: readFileSync(join(ROOT, file)) });
  if (!res.ok) throw new Error(`image upload for ${kind}/${id} -> ${res.status}`);
  await dodo("PATCH", `/${kind}/${id}`, { image_id });
}

type Brand = { brand_id: string; name?: string | null; image?: string | null; verification_status?: string };
async function brand(): Promise<string> {
  // Two brands are named Dossierly; the live products use this one (verified). Newer ids sort later.
  const found = items(await dodo<{ items?: Brand[] }>("GET", "/brands")).find((b) => b.brand_id === "brnd_0NsCUNzqvmMGprcQXRxil")
    ?? items(await dodo<{ items?: Brand[] }>("GET", "/brands")).find((b) => /^dossierly$/i.test(b.name ?? ""));
  const b = found ?? await dodo<Brand>("POST", "/brands", {
    name: "Dossierly",
    description: "Your AI caseworker for residence cases in Poland: letters explained, deadlines counted, help at the office counter.",
    url: SITE,
    support_email: "gabriel@larinova.com",
    statement_descriptor: "DOSSIERLY",
  });
  if (!found || !b.image) await upload("brands", b.brand_id, "public/brand/dodo/brand-logo.png");
  say(`${found ? "exists " : "created"} brand ${b.brand_id} (verification: ${b.verification_status ?? "unknown"})`);
  return b.brand_id;
}

const LEGAL = `Terms: ${SITE}/legal/terms · Privacy: ${SITE}/legal/privacy · Sold by Larinova Private Limited.`;
const PLANS = [
  { plan: "one_case", name: "Dossierly · One case", grosz: 19_900, image: "public/brand/dodo/one-case.png",
    description: `One person's residence case in Poland for 18 months: your case path, letters explained, deadlines, reminders and the assistant. Pay once, nothing renews. ${LEGAL}` },
  { plan: "household_year", name: "Dossierly · Household year", grosz: 39_900, image: "public/brand/dodo/household-year.png",
    description: `You and up to 3 family members for a year, every case watched. One payment, no automatic renewal. ${LEGAL}` },
] as const;
type Product = { product_id: string; name?: string; image?: string | null; metadata?: Record<string, unknown> };

async function products(brandId: string): Promise<Record<string, string>> {
  const all = items(await dodo<{ items?: Product[] }>("GET", "/products?page_size=100"));
  const out: Record<string, string> = {};
  for (const p of PLANS) {
    // The first live One case was labelled plan "case"; FOUNDING100 points at it, so it is the one to keep.
    const found = all.find((x) => x.metadata?.app === "dossierly" && (x.metadata?.plan === p.plan || (p.plan === "one_case" && x.metadata?.plan === "case")));
    const prod = found ?? await dodo<Product>("POST", "/products", {
      name: p.name, description: p.description, tax_category: "saas", brand_id: brandId,
      price: { type: "one_time_price", price: p.grosz, currency: "PLN", discount: 0, purchasing_power_parity: false, tax_inclusive: true, pay_what_you_want: false },
      metadata: { app: "dossierly", plan: p.plan },
    });
    if (!found || !prod.image) await upload("products", prod.product_id, p.image);
    out[p.plan] = prod.product_id;
    say(`${found ? "exists " : "created"} product ${p.plan} ${prod.product_id}`);
  }
  return out;
}

async function founding(oneCase: string) {
  const all = items(await dodo<{ items?: { discount_id: string; code: string }[] }>("GET", "/discounts?page_size=100"));
  const found = all.find((d) => d.code === "FOUNDING100");
  if (found) return say(`exists  discount FOUNDING100 ${found.discount_id}`);
  const d = await dodo<{ discount_id: string }>("POST", "/discounts", {
    type: "percentage", amount: 5_025, code: "FOUNDING100", name: "Dossierly founding price (99 zł for One case)",
    restricted_to: [oneCase], usage_limit: 100, per_customer_usage_limit: 1, metadata: { app: "dossierly" },
  });
  say(`created discount FOUNDING100 ${d.discount_id}`);
}

function putWorkerSecret(name: string, value: string) {
  execFileSync("npx", ["wrangler", "secret", "put", name, "--env", "larinova", "--config", "wrangler.jsonc"],
    { input: value, stdio: ["pipe", "ignore", "inherit"], cwd: ROOT });
  say(`stored Worker secret ${name} (not printed)`);
}

async function webhook() {
  const url = `${SITE}/api/billing/webhook`;
  const hooks = items(await dodo<{ data?: { id: string; url: string }[] }>("GET", "/webhooks").catch(() => ({ data: [] })));
  const hook = hooks.find((w) => w.url === url) ?? await dodo<{ id: string }>("POST", "/webhooks", {
    url, description: "Dossierly payments", filter_types: ["payment.succeeded", "refund.succeeded", "dispute.lost"], disabled: false,
  });
  say(`webhook ${hook.id} -> ${url}`);
  if (!putSecrets) return say("webhook signing key not stored (re-run with --put-secrets)");
  const { secret } = await dodo<{ secret?: string }>("GET", `/webhooks/${hook.id}/secret`);
  if (!secret) throw new Error("Dodo returned no webhook signing key");
  putWorkerSecret("DODO_WEBHOOK_KEY", secret);
  putWorkerSecret("DODO_PAYMENTS_API_KEY", key!);
}

async function main() {
  say(`Dodo LIVE (${BASE})`);
  const brandId = await brand();
  const ids = await products(brandId);
  await founding(ids.one_case);
  await webhook();
  const file = join(ROOT, "scripts/dodo-products.live.json");
  writeFileSync(file, `${JSON.stringify({ mode: "live_mode", brand_id: brandId, products: ids }, null, 2)}\n`);
  say(`wrote ${file}`);
}
main().catch((e: unknown) => { process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`); process.exit(1); });
