import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { LanguageModel } from 'ai';

/** US dollars per million tokens. Hosts that charge more are skipped. */
export const MAX_PRICE = { prompt: 0.3, completion: 1.2 };

/**
 * Any model with tool calling behind an OpenAI-style API: DeepSeek through OpenRouter by default, or
 * DeepSeek directly, Groq, Gemini and others by changing the settings. The safety rules do not depend on the choice.
 */
export function genieModel(): { model: LanguageModel; name: string } {
  const name = process.env.LLM_MODEL || 'deepseek/deepseek-v4.1-flash';
  const baseURL = process.env.LLM_BASE_URL || 'https://openrouter.ai/api/v1';
  const apiKey = process.env.LLM_API_KEY;
  if (!apiKey) throw new Error('LLM_API_KEY is not set');
  // DeepSeek thinks by default. Picking a dish does not need it, and replies are faster without.
  // OpenRouter picks a host for each call, at very different prices, so it also gets a price cap.
  const extras = baseURL.includes('openrouter.ai') ? { reasoning: { enabled: false }, provider: { max_price: MAX_PRICE } }
    : baseURL.includes('deepseek.com') ? { thinking: { type: 'disabled' } }
    : {};
  const provider = createOpenAICompatible({
    name: 'llm',
    baseURL,
    apiKey,
    includeUsage: true,
    transformRequestBody: (body) => ({ ...body, ...extras }),
  });
  return { model: provider(name), name };
}
