import { google } from '@ai-sdk/google';
import { groq } from '@ai-sdk/groq';
import type { LanguageModel } from 'ai';

const DEFAULTS = { google: 'gemini-3.5-flash', groq: 'openai/gpt-oss-120b' } as const;

/** Any tool-calling model works. The safety rules do not depend on which one is chosen. */
export function genieModel(): { model: LanguageModel; name: string } {
  const provider = process.env.LLM_PROVIDER === 'groq' ? 'groq' : 'google';
  const name = process.env.LLM_MODEL || DEFAULTS[provider];
  return { model: provider === 'groq' ? groq(name) : google(name), name };
}
