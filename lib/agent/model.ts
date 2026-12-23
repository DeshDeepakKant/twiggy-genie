import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { LanguageModel } from 'ai';

/**
 * Any model with tool calling behind an OpenAI-style API: DeepSeek by default, or Groq, OpenRouter,
 * Gemini and others by changing the settings. The safety rules do not depend on the choice.
 */
export function genieModel(): { model: LanguageModel; name: string } {
  const name = process.env.LLM_MODEL || 'deepseek-flash';
  const baseURL = process.env.LLM_BASE_URL || 'https://api.deepseek.com';
  const apiKey = process.env.LLM_API_KEY;
  if (!apiKey) throw new Error('LLM_API_KEY is not set');
  const provider = createOpenAICompatible({
    name: 'llm',
    baseURL,
    apiKey,
    includeUsage: true,
    // DeepSeek thinks by default. Picking a dish does not need it, and replies are faster without.
    transformRequestBody: (body) => (baseURL.includes('deepseek') ? { ...body, thinking: { type: 'disabled' } } : body),
  });
  return { model: provider(name), name };
}
