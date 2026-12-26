/** USD per 1M tokens: [input, output, cached input?]. Cached input falls back to the input rate when unknown (never
 *  under-counts). Update when the models in lib/openai.ts change. These only split the bill by feature: the exact
 *  total comes from the OpenAI Costs API (lib/usage/billing.ts), and the dashboard shows how far the two differ. */
export const PRICES: Record<string, [number, number, number?]> = {
	"gpt-6-luna": [0.1, 0.5],
	"gpt-5-nano": [0.05, 0.4, 0.005],  // retired by OpenAI; kept so past usage stays priced
	"gpt-5.4-nano": [0.2, 1.25, 0.02],
	"gpt-4o-mini": [0.15, 0.6, 0.075],
	"gpt-5.5": [5, 30],
	"gpt-5.4-mini": [0.75, 4.5],
	"text-embedding-3-small": [0.02, 0],
	"gpt-4o-transcribe": [6, 10], // audio input rate: the prompt text is a few tokens
};

/** Share of a request's tokens that are input. agent_requests stores only a total (tokens_in + tokens_out), and
 *  the prompt (profile + records) dwarfs the reply, so cost is estimated at a blended 85% input / 15% output. */
export const INPUT_SHARE = 0.85;

/** Estimated USD for `tokens` on `model`; 0 for an unpriced model (rather than a wrong number). */
export function estimateCost(model: string, tokens: number): number {
	const p = PRICES[model];
	return p ? (tokens * (INPUT_SHARE * p[0] + (1 - INPUT_SHARE) * p[1])) / 1_000_000 : 0;
}

/** List-price USD for exact token counts (`tokensIn` includes the cached ones); null for an unpriced model. */
export function callCost(model: string, tokensIn: number, tokensOut: number, cached = 0): number | null {
	const p = PRICES[model];
	if (!p) return null;
	const fresh = Math.max(0, tokensIn - cached);
	return (fresh * p[0] + cached * (p[2] ?? p[0]) + tokensOut * p[1]) / 1_000_000;
}
