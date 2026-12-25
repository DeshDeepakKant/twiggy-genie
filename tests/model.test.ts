import { APICallError, generateText, streamText } from 'ai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { choices, genieModel } from '@/lib/agent/model';

const [gemini, deepseek, nemotron] = choices().map((choice) => choice.model);
let asked: { model: string; url: string; key: string }[];

/** A stand-in for the model hosts: answers with the given status, or 200. */
function hosts(status: Record<string, number>) {
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const { model } = JSON.parse(String(init.body));
    asked.push({ model, url: new URL(url).host, key: new Headers(init.headers).get('authorization')! });
    if (status[model]) return Response.json({ error: { message: 'used up' } }, { status: status[model] });
    return Response.json({ id: '1', created: 1, model, choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: 'hello' } }] });
  });
}
const ask = (only?: string) => generateText({ model: genieModel(only), prompt: 'hi', maxRetries: 0 });

beforeEach(() => {
  asked = [];
  vi.stubEnv('GEMINI_API_KEY', 'g');
  vi.stubEnv('OPENROUTER_API_KEY', 'o');
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it('asks the first model and no other while it answers', async () => {
  hosts({});
  await ask();
  expect(asked.map((a) => a.model)).toEqual([gemini]);
});
it('moves on when a model is over its limit or out of credit, and gives each host only its own key', async () => {
  hosts({ [gemini]: 429, [deepseek]: 402 });
  expect((await ask()).text).toBe('hello');
  expect(asked).toEqual([
    { model: gemini, url: 'generativelanguage.googleapis.com', key: 'Bearer g' },
    { model: deepseek, url: 'openrouter.ai', key: 'Bearer o' },
    { model: nemotron, url: 'openrouter.ai', key: 'Bearer o' },
  ]);
});
it('gives up at once when all of them are used up', async () => {
  hosts({ [gemini]: 429, [deepseek]: 402, [nemotron]: 429 });
  const error = await generateText({ model: genieModel(), prompt: 'hi' }).catch((e) => e);
  expect(APICallError.isInstance(error) && error.statusCode).toBe(402);
  expect(asked).toHaveLength(3);
});
it('skips models without a key', async () => {
  vi.stubEnv('GEMINI_API_KEY', '');
  hosts({});
  await ask();
  expect(asked.map((a) => a.model)).toEqual([deepseek]);
});
it('never swaps the model an eval asked for', async () => {
  hosts({ [gemini]: 429 });
  await expect(ask(gemini)).rejects.toThrow('used up');
  expect(asked.map((a) => a.model)).toEqual([gemini]);
});

describe('a reply that stops halfway', () => {
  const chunk = (content: string, finish_reason: string | null) => `data: ${JSON.stringify({ id: '1', created: 1, model: gemini, choices: [{ index: 0, delta: { content }, finish_reason }] })}\n\n`;
  const answers = (...bodies: string[]) => vi.stubGlobal('fetch', async () => {
    asked.push({ model: gemini, url: '', key: '' });
    return new Response(bodies[asked.length - 1], { headers: { 'Content-Type': 'text/event-stream' } });
  });
  it('is asked again before the user sees any of it', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'], shouldAdvanceTime: true, advanceTimeDelta: 500 });
    answers(chunk('I have switched to', null), chunk('Shall I ', null) + chunk('order it?', 'stop') + 'data: [DONE]\n\n');
    expect(await streamText({ model: genieModel(), prompt: 'hi' }).text).toBe('Shall I order it?');
    expect(asked).toHaveLength(2);
    vi.useRealTimers();
  });
  it('ends in an error, not in half a sentence, when it keeps happening', async () => {
    answers(chunk('I have', null));
    const parts: string[] = [];
    for await (const part of streamText({ model: genieModel(), prompt: 'hi', maxRetries: 0, onError: () => {} }).stream) parts.push(part.type);
    expect(parts).toContain('error');
    expect(parts).not.toContain('text-delta');
  });
});
