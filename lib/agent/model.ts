import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { LanguageModel } from 'ai';

const GEMINI = 'https://generativelanguage.googleapis.com/v1beta/openai';

/**
 * Any model with tool calling behind an OpenAI-style API: Gemini by default, or Groq, OpenRouter
 * and others by changing two settings. The safety rules do not depend on the choice.
 */
export function genieModel(): { model: LanguageModel; name: string } {
  const name = process.env.LLM_MODEL || 'gemini-3.5-flash';
  const apiKey = process.env.LLM_API_KEY;
  if (!apiKey) throw new Error('LLM_API_KEY is not set');
  const provider = createOpenAICompatible({ name: 'llm', baseURL: process.env.LLM_BASE_URL || GEMINI, apiKey, includeUsage: true });
  return { model: provider(name), name };
}
