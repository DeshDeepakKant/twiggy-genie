import { APICallError, generateText, streamText, type ModelMessage } from 'ai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { choices, genieModel } from '@/lib/agent/model';

const [gemini, deepseek, nemotron] = new Set(choices().map((choice) => choice.model));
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
  vi.stubEnv('GEMINI_API_KEY_2', '');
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
describe('when all of them are used up but Gemini only for this minute', () => {
  const refusals = (retry: string, times: number) => {
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      const { model } = JSON.parse(String(init.body));
      asked.push({ model, url: '', key: '' });
      if (model !== gemini) return Response.json({ error: { message: 'no credit' } }, { status: 402 });
      if (asked.filter((a) => a.model === gemini).length <= times) return Response.json([{ error: { message: `Generate content requests per minute limit exceeded on Free Tier.\nPlease retry in ${retry}.` } }], { status: 429 });
      return Response.json({ id: '1', created: 1, model, choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: 'hello' } }] });
    });
  };
  it('waits as long as Gemini says and asks again', async () => {
    refusals('0.1s', 1);
    expect((await ask()).text).toBe('hello');
    expect(asked.map((a) => a.model)).toEqual([gemini, deepseek, nemotron, gemini]);
  });
  it('gives up at once when that would take too long', async () => {
    refusals('55.2s', 1);
    await expect(ask()).rejects.toThrow('Every model is used up');
    expect(asked).toHaveLength(3);
  });
});
it('takes turns between two Gemini keys, and uses the other one when the first is over its limit', async () => {
  vi.stubEnv('GEMINI_API_KEY_2', 'g2');
  hosts({});
  for (let i = 0; i < 4; i++) await ask();
  const keys = asked.map((a) => a.key);
  expect(new Set(keys.slice(0, 2))).toEqual(new Set(['Bearer g', 'Bearer g2']));
  expect(keys.slice(2)).toEqual(keys.slice(0, 2));
  asked = [];
  hosts({ [gemini]: 429 });
  await ask();
  expect(asked.map((a) => a.model)).toEqual([gemini, gemini, deepseek]);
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

describe('a reply right after a preview of ₹368', () => {
  const says = (delta: object) => `data: ${JSON.stringify({ id: '1', created: 1, model: gemini, choices: [{ index: 0, delta, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`;
  const answers = (...bodies: string[]) => vi.stubGlobal('fetch', async () => {
    asked.push({ model: gemini, url: '', key: '' });
    return new Response(bodies[asked.length - 1], { headers: { 'Content-Type': 'text/event-stream' } });
  });
  const reply = (after: ModelMessage[] = []) => streamText({ model: genieModel(), maxRetries: 0, onError: () => {}, messages: [
    { role: 'user', content: 'order it' },
    { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'p', toolName: 'preview_order', input: {} }] },
    { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'p', toolName: 'preview_order', output: { type: 'json', value: { structuredContent: { confirmation_id: 'c', cart: { total: 368 } } } } }] },
    ...after,
  ] }).text;

  it('is asked again when it names another total', async () => {
    answers(says({ content: 'That is ₹388. Order it?' }), says({ content: 'That is ₹368. Order it?' }));
    expect(await reply()).toBe('That is ₹368. Order it?');
  });
  it('is asked again only once, because the card shows the right total anyway', async () => {
    answers(says({ content: 'Shall I order it?' }), says({ content: 'Order it?' }));
    expect(await reply()).toBe('Order it?');
    expect(asked).toHaveLength(2);
  });
  it('still arrives when another tool failed with plain text', async () => {
    answers(says({ content: 'That is ₹368. Order it?' }));
    expect(await reply([
      { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'x', toolName: 'get_menu', input: {} }] },
      { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'x', toolName: 'get_menu', output: { type: 'error-text', value: 'Invalid input' } }] },
    ])).toBe('That is ₹368. Order it?');
  });
  it('passes when it is right, when it calls another tool, and when the preview is from an earlier message', async () => {
    answers(says({ content: 'Two for ₹368. Order it?' }), says({ tool_calls: [{ index: 0, id: 't', type: 'function', function: { name: 'view_cart', arguments: '{}' } }] }), says({ content: 'You are welcome!' }));
    await reply();
    await reply();
    await reply([{ role: 'assistant', content: 'That is ₹368.' }, { role: 'user', content: 'thanks' }]);
    expect(asked).toHaveLength(3);
  });
});
