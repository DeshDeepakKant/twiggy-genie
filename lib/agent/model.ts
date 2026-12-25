import { setTimeout as sleep } from 'node:timers/promises';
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
  ...[process.env.GEMINI_API_KEY, process.env.GEMINI_API_KEY_2].map((key) => (
    { model: 'gemini-3.5-flash-lite', url: 'https://generativelanguage.googleapis.com/v1beta/openai', key, price: { prompt: 0.3, completion: 2.5 } })),
  // Paid. OpenRouter picks a host for each call, at very different prices, so dearer ones are skipped.
  { model: 'deepseek/deepseek-v4.1-flash', url: OPENROUTER, key: process.env.OPENROUTER_API_KEY, price: { prompt: 0.3, completion: 1.2 },
    extras: { reasoning: { enabled: false }, provider: { max_price: { prompt: 0.3, completion: 1.2 } } } },
  // Free, but only about 50 calls a day.
  { model: 'nvidia/nemotron-3.5-super-vl:free', url: OPENROUTER, key: process.env.OPENROUTER_API_KEY, extras: { reasoning: { enabled: false } }, price: { prompt: 0, completion: 0 } },
];

let messagesAnswered = 0;
/** If the best model has two keys, they take turns: one user message each, and the other as the first backup. */
function takeTurns(models: Choice[]): Choice[] {
  const best = models.filter((choice) => choice.model === models[0].model);
  const first = messagesAnswered++ % best.length;
  return [...best.slice(first), ...best.slice(0, first), ...models.slice(best.length)];
}

/** 402 means no credit left and 429 means over the limit. Another model can still answer. */
const isUsedUp = (response: Response) => response.status === 402 || response.status === 429;

/** Gemini says when a limit per minute ends: "Please retry in 12.3s". A daily limit is not worth waiting for. */
const secondsToWait = (refusal: string) =>
  /per minute/i.test(refusal) ? Number(refusal.match(/retry in ([\d.]+)s/i)?.[1] ?? Infinity) : Infinity;

const MAX_WAIT_S = 40; // for one user message, which the host ends after 60 seconds

/**
 * Sends the request to each model in turn until one is not used up. If all are, it waits for a limit
 * per minute to end and starts again, as long as the user would not have to wait too long.
 */
const askInTurn = (models: Choice[]): typeof fetch => {
  let waited = 0;
  return async (_url, init) => {
    const request = JSON.parse(String(init?.body));
    for (;;) {
      let wait = Infinity;
      for (const { model, url, key, extras } of models) {
        const response = await fetch(`${url}/chat/completions`, {
          ...init,
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
          body: JSON.stringify({ ...request, ...extras, model }),
        });
        if (!isUsedUp(response)) return response;
        console.warn(`${model} is used up (${response.status})`);
        wait = Math.min(wait, secondsToWait(await response.text()) + 0.5);
      }
      // 402, because the AI SDK would repeat a 429 by itself.
      if (waited + wait > MAX_WAIT_S) return Response.json({ error: { message: 'Every model is used up' } }, { status: 402 });
      waited += wait;
      await sleep(wait * 1000, undefined, { signal: init?.signal ?? undefined });
    }
  };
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

interface ChatMessage { role: string; content: string }

/** The total in a preview_order result. Other tools have no "cart" field, and a failed tool returns plain text. */
function previewTotal({ role, content }: ChatMessage): number | undefined {
  try {
    return role === 'tool' ? JSON.parse(content).structuredContent?.cart?.total : undefined;
  } catch {
    return undefined;
  }
}

/** The total of the newest preview made since the user last spoke, if there is one. */
const totalJustPreviewed = (messages: ChatMessage[]) =>
  messages.slice(messages.findLastIndex((message) => message.role === 'user')).map(previewTotal).findLast(Boolean);

/** The words in a streamed reply. Empty when the model only calls tools. */
const wordsOf = (body: string) =>
  body.split('\n').filter((line) => line.startsWith('data: {')).map((line) => JSON.parse(line.slice(6)).choices?.[0]?.delta?.content ?? '').join('');

/**
 * Models sometimes misread a number. After a preview, a reply without its total is asked for once
 * more before the user sees it. The second one passes either way, because the preview card is made
 * by code and always shows the right total.
 */
const onlyRightTotals = (ask: typeof fetch): typeof fetch => async (url, init) => {
  const response = await ask(url, init);
  const total = totalJustPreviewed(JSON.parse(String(init?.body)).messages);
  if (!response.ok || !total) return response;
  const body = await response.text();
  const words = wordsOf(body);
  if (!words.trim() || new RegExp(`\\b${total}\\b`).test(words.replaceAll(',', ''))) return new Response(body, { headers: response.headers });
  console.warn('A reply did not name the right total, asking again');
  return ask(url, init);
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
    fetch: onlyRightTotals(onlyWholeReplies(only ? (url, init) => fetch(url, init) : askInTurn(takeTurns(models)))),
    apiKey: models[0].key,
    transformRequestBody: (body) => ({ ...body, ...(only ? models[0].extras : undefined) }),
  });
  return provider(models[0].model);
}
