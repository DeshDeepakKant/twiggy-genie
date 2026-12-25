import { generateText } from 'ai';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { genieModel } from '@/lib/agent/model';

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

/** Answers 402 to paid models, like OpenRouter does when the credit is gone. */
function accountWithoutCredit({ freeCallsLeft = true } = {}) {
  const asked: string[] = [];
  vi.stubEnv('LLM_API_KEY', 'test');
  vi.stubEnv('LLM_BASE_URL', '');
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    const { model } = JSON.parse(String(init.body));
    asked.push(model);
    if (!model.endsWith(':free')) return Response.json({ error: { message: 'Insufficient credits', code: 402 } }, { status: 402 });
    if (!freeCallsLeft) return Response.json({ error: { message: 'Rate limit exceeded: free-models-per-day', code: 429 } }, { status: 429 });
    return Response.json({ id: '1', created: 1, model, choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: 'hello' } }] });
  });
  return asked;
}

describe('when the API credit runs out', () => {
  it('the chat asks a free model instead', async () => {
    const asked = accountWithoutCredit();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect((await generateText({ model: genieModel({ freeFallback: true }).model, prompt: 'hi' })).text).toBe('hello');
    expect(asked).toEqual(['deepseek/deepseek-v4.1-flash', 'nvidia/nemotron-3.5-super-vl:free']);
  });
  it('gives up at once when the free calls are used up too', async () => {
    const asked = accountWithoutCredit({ freeCallsLeft: false });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(generateText({ model: genieModel({ freeFallback: true }).model, prompt: 'hi' })).rejects.toMatchObject({ statusCode: 402 });
    expect(asked).toHaveLength(2);
  });
  it('the evals fail, so they never report another model', async () => {
    accountWithoutCredit();
    await expect(generateText({ model: genieModel().model, prompt: 'hi', maxRetries: 0 })).rejects.toThrow('Insufficient credits');
  });
});
