import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { LanguageModel } from 'ai';

/** US dollars per million tokens. Hosts that charge more are skipped. */
export const MAX_PRICE = { prompt: 0.3, completion: 1.2 };

/** Free, slower and limited to about 50 calls a day, so it is only for when the credit has run out. */
const FREE_MODEL = process.env.LLM_FREE_MODEL || 'nvidia/nemotron-3.5-super-vl:free';

/** OpenRouter answers 402 when the account has no credit. The same request then goes to the free model. */
const fetchWithFreeFallback: typeof fetch = async (url, init) => {
  const response = await fetch(url, init);
  if (response.status !== 402) return response;
  console.warn(`No API credit left, so ${FREE_MODEL} answers`);
  const free = await fetch(url, { ...init, body: JSON.stringify({ ...JSON.parse(String(init?.body)), model: FREE_MODEL }) });
  // Today's free calls are used up too. The AI SDK retries a 429 for half a minute, but never a 402.
  const usedUp = free.status === 429 && (await free.clone().text()).includes('per-day');
  return usedUp ? response : free;
};

/**
 * Any model with tool calling behind an OpenAI-style API: DeepSeek through OpenRouter by default, or
 * DeepSeek directly, Groq, Gemini and others by changing the settings. The safety rules do not depend on the choice.
 * The chat allows the free fallback. The evals do not, or they would report one model's results as another's.
 */
export function genieModel({ freeFallback = false } = {}): { model: LanguageModel; name: string } {
  const name = process.env.LLM_MODEL || 'deepseek/deepseek-v4.1-flash';
  const baseURL = process.env.LLM_BASE_URL || 'https://openrouter.ai/api/v1';
  const apiKey = process.env.LLM_API_KEY;
  if (!apiKey) throw new Error('LLM_API_KEY is not set');
  // DeepSeek thinks by default. Picking a dish does not need it, and replies are faster without.
  // OpenRouter picks a host for each call, at very different prices, so it also gets a price cap.
  const openRouter = baseURL.includes('openrouter.ai');
  const extras = openRouter ? { reasoning: { enabled: false }, provider: { max_price: MAX_PRICE } }
    : baseURL.includes('deepseek.com') ? { thinking: { type: 'disabled' } }
    : {};
  const provider = createOpenAICompatible({
    name: 'llm',
    baseURL,
    apiKey,
    includeUsage: true,
    fetch: freeFallback && openRouter ? fetchWithFreeFallback : undefined,
    transformRequestBody: (body) => ({ ...body, ...extras }),
  });
  return { model: provider(name), name };
}
