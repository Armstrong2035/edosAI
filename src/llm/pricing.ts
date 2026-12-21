/**
 * Standard list prices in USD per 1,000,000 tokens, used to estimate the cost
 * of each recorded model call.
 *
 * Longer prefixes sit before shorter ones (for example gpt-5.4-mini before
 * gpt-5.4) so dated model snapshots match the right tier. Unknown models
 * return null rather than a guessed price; token counts are stored either way.
 */

export interface ModelPrice {
  prefix: string;
  input: number;
  cachedInput: number;
  output: number;
}

const MODEL_PRICES: readonly ModelPrice[] = [
  // DeepSeek standard list rates (USD per 1M tokens).
  { prefix: "deepseek-v4-pro", input: 1.32, cachedInput: 0.044, output: 3.96 },
  { prefix: "deepseek-flash", input: 0.3, cachedInput: 0.006, output: 1.2 },
  { prefix: "deepseek-chat", input: 0.3, cachedInput: 0.006, output: 1.2 },
  // OpenAI standard list rates (USD per 1M tokens).
  { prefix: "gpt-6.1-terra", input: 1.0, cachedInput: 0.05, output: 5.0 },
  { prefix: "gpt-5.4-mini", input: 0.75, cachedInput: 0.075, output: 4.5 },
  { prefix: "gpt-5.4", input: 2.5, cachedInput: 0.25, output: 15.0 },
  { prefix: "gpt-5-mini", input: 0.25, cachedInput: 0.025, output: 2.0 },
  { prefix: "gpt-4.1-mini", input: 0.4, cachedInput: 0.1, output: 1.6 },
  { prefix: "gpt-4.1", input: 2.0, cachedInput: 0.5, output: 8.0 },
  { prefix: "gpt-4o-mini", input: 0.15, cachedInput: 0.075, output: 0.6 },
  { prefix: "gpt-4o", input: 2.5, cachedInput: 1.25, output: 10.0 },
];

export function findModelPrice(model: string): ModelPrice | null {
  const clean = model.trim().toLowerCase();
  if (!clean) return null;
  for (const entry of MODEL_PRICES) {
    if (clean === entry.prefix || clean.startsWith(`${entry.prefix}-`)) return entry;
  }
  return null;
}

export function estimateCostUsd(
  model: string,
  inputTokens: number | null,
  cachedTokens: number | null,
  outputTokens: number | null,
): number | null {
  if (inputTokens === null || outputTokens === null) return null;
  const price = findModelPrice(model);
  if (!price) return null;

  const cached = Math.max(0, Math.min(inputTokens, cachedTokens ?? 0));
  const uncached = Math.max(0, inputTokens - cached);
  const out = Math.max(0, outputTokens);
  const usd = (uncached * price.input + cached * price.cachedInput + out * price.output) / 1_000_000;
  return Number(usd.toFixed(8));
}
