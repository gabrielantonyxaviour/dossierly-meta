// PAYG list prices excluding tax, read 2026-11-30: https://docs.sarvam.ai/api/getting-started/pricing
// Use a conservative conversion allowance of INR 90 per USD for budgeting.
function inrPerUsd(env?: object) {
  const rate = Number((env as { VOICE_INR_PER_USD?: string } | undefined)?.VOICE_INR_PER_USD ?? 90);
  return Number.isFinite(rate) && rate > 0 ? rate : 90;
}
export const sarvamSttCost = (seconds: number, env?: object) =>
  Math.ceil(Math.max(0, seconds)) * 0.49 / 60 / inrPerUsd(env);
export const sarvamTtsCost = (chars: number, env?: object) =>
  Math.max(0, chars) * 2 / 1000 / inrPerUsd(env);
