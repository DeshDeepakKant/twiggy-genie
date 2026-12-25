import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { LanguageModel } from 'ai';

interface Choice {
  model: string;
  url: string;
  key: string | undefined;
  /** Settings only this host understands. */
  extras?: object;
  /** US dollars per million tokens, at most, for the eval report. */
  price: { prompt: number; completion: number };
}

const OPENROUTER = 'https://openrouter.ai/api/v1';

/** The models Genie can use, best first. All speak the same OpenAI-style API. The safety rules do not depend on the choice. */
export const choices = (): Choice[] => [
  // Free, about 15 calls a minute and 500 a day. The price is what it would cost on a paid plan.
  { model: 'gemini-3.5-flash-lite', url: 'https://generativelanguage.googleapis.com/v1beta/openai', key: process.env.GEMINI_API_KEY, price: { prompt: 0.3, completion: 2.5 } },
  // Paid. OpenRouter picks a host for each call, at very different prices, so dearer ones are skipped.
  { model: 'deepseek/deepseek-v4.1-flash', url: OPENROUTER, key: process.env.OPENROUTER_API_KEY, price: { prompt: 0.3, completion: 1.2 },
    extras: { reasoning: { enabled: false }, provider: { max_price: { prompt: 0.3, completion: 1.2 } } } },
  // Free, but only about 50 calls a day.
  { model: 'nvidia/nemotron-3.5-super-vl:free', url: OPENROUTER, key: process.env.OPENROUTER_API_KEY, extras: { reasoning: { enabled: false } }, price: { prompt: 0, completion: 0 } },
];

/** 402 means no credit left and 429 means over the limit. Another model can still answer. */
const isUsedUp = (response: Response) => response.status === 402 || response.status === 429;

/** Sends the request to each model in turn until one is not used up. */
const askInTurn = (models: Choice[]): typeof fetch => async (_url, init) => {
  const request = JSON.parse(String(init?.body));
  for (const { model, url, key, extras } of models) {
    const response = await fetch(`${url}/chat/completions`, {
      ...init,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ ...request, ...extras, model }),
    });
    if (!isUsedUp(response)) return response;
    console.warn(`${model} is used up (${response.status})`);
  }
  // Always 402, because the AI SDK repeats a 429 for up to half a minute before it gives up.
  return Response.json({ error: { message: 'Every model is used up' } }, { status: 402 });
};

/**
 * Now and then a host stops halfway through a reply, which then has no finish reason. That becomes a
 * 503, which the AI SDK repeats up to twice, so the user never sees half a sentence. Repeating is safe:
 * tools run only after a whole reply. Waiting for the end costs about 0.1 seconds on Gemini.
 */
const onlyWholeReplies = (ask: typeof fetch): typeof fetch => async (url, init) => {
  const response = await ask(url, init);
  if (!response.ok) return response;
  const body = await response.text().catch((error) => {
    if (init?.signal?.aborted) throw error; // the user left, so nobody needs another try
    return '';
  });
  if (/"finish_reason":\s*"/.test(body)) return new Response(body, { headers: { 'Content-Type': response.headers.get('content-type') ?? '' } });
  console.warn('A reply was cut off, asking again');
  return Response.json({ error: { message: 'The reply was cut off' } }, { status: 503 });
};

/**
 * The chat passes nothing and gets every model that has a key. The evals name one model and get
 * only that one, or they would report one model's results as another's.
 */
export function genieModel(only?: string): LanguageModel {
  const models = choices().filter((choice) => choice.key && (!only || choice.model === only));
  if (!models.length) throw new Error(only ? `No API key for ${only}` : 'Set GEMINI_API_KEY or OPENROUTER_API_KEY');
  const provider = createOpenAICompatible({
    name: 'llm',
    baseURL: models[0].url,
    includeUsage: true,
    fetch: onlyWholeReplies(only ? (url, init) => fetch(url, init) : askInTurn(models)),
    apiKey: models[0].key,
    transformRequestBody: (body) => ({ ...body, ...(only ? models[0].extras : undefined) }),
  });
  return provider(models[0].model);
}
