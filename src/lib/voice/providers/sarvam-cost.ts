// PAYG list prices excluding tax, read 2026-11-30: https://docs.sarvam.ai/api/getting-started/pricing
// Use a conservative conversion allowance of INR 90 per USD for budgeting.
const inrPerUsd = 90;
export const sarvamSttCost = (seconds: number) => Math.ceil(Math.max(0, seconds)) * 0.49 / 60 / inrPerUsd;
export const sarvamTtsCost = (chars: number) => Math.max(0, chars) * 2 / 1000 / inrPerUsd;
