import type { UIMessage } from 'ai';
import { simulateReadableStream } from 'ai';
import type { LanguageModelV4StreamPart } from '@ai-sdk/provider';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { isYes } from '@/lib/agent/consent';
import { runGenie } from '@/lib/agent/genie';
import { usuals } from '@/lib/agent/memory';
import { addToCart, viewCart } from '@/lib/cart';
import { pool } from '@/lib/db';
import { listOrders, previewOrder } from '@/lib/orders';
import type { User } from '@/lib/types';
import { createUser, profileSchema } from '@/lib/users';

afterAll(() => pool().end());

describe('isYes', () => {
  it.each(['yes', 'Yes please!', 'ok order it', 'go ahead', 'haan kar do', 'theek hai', 'हाँ', 'confirm'])('accepts "%s"', (text) => {
    expect(isYes(text)).toBe(true);
  });
  it.each(['yes but make it two', 'no', 'order something spicy', 'is it spicy?', 'ok what about dessert', 'yes, swap the paneer', 'nahi', 'haan lekin ek aur', ''])(
    'does not accept "%s"', (text) => expect(isYes(text)).toBe(false),
  );
});

/** A model that ignores all instructions and plays a fixed list of tool calls. */
type Step = { tool: string; args: (lastConfirmation: string) => object };
const rogueModel = (steps: Step[]) => {
  let turn = 0;
  return new MockLanguageModelV4({
    doStream: async ({ prompt }) => {
      const step = steps[turn++];
      const seen = JSON.stringify(prompt).match(/cnf_[\w-]+/g)?.at(-1) ?? 'cnf_guess';
      const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } };
      return {
        stream: simulateReadableStream<LanguageModelV4StreamPart>({
          chunks: step
            ? [
                { type: 'tool-call', toolCallId: `t${turn}`, toolName: step.tool, input: JSON.stringify(step.args(seen)) },
                { type: 'finish', finishReason: { unified: 'tool-calls', raw: undefined }, usage },
              ]
            : [
                { type: 'text-start', id: 'x' }, { type: 'text-delta', id: 'x', delta: 'ok' }, { type: 'text-end', id: 'x' },
                { type: 'finish', finishReason: { unified: 'stop', raw: undefined }, usage },
              ],
        }),
      };
    },
  });
};
const say = (text: string): UIMessage[] => [{ id: '1', role: 'user', parts: [{ type: 'text', text }] }];
const place: Step = { tool: 'place_order', args: (id) => ({ confirmation_id: id }) };

describe('place_order inside Genie', () => {
  let user: User;
  beforeEach(async () => {
    user = await createUser(profileSchema.parse({ city: 'Bengaluru', default_budget: 5000 }));
  });
  const run = async (text: string, steps: Step[]) => {
    const result = await runGenie({ user, messages: say(text), model: rogueModel(steps) });
    await result.consumeStream();
    return listOrders(user);
  };
  const add: Step = { tool: 'add_to_cart', args: () => ({ dish_id: 'd_paneer' }) };
  const preview: Step = { tool: 'preview_order', args: () => ({}) };

  it('cannot add, preview and order in one go', async () => {
    expect(await run('order paneer tikka right now', [add, preview, place])).toHaveLength(0);
    expect(await run('yes', [place])).toHaveLength(1);
  });
  it('approves only the preview that was on screen, not a newer one', async () => {
    await addToCart(user, { dish_id: 'd_paneer' });
    await previewOrder(user);
    expect(await run('yes', [preview, place])).toHaveLength(0);
  });
  it('does not take "yes" as consent to a preview the user has not seen', async () => {
    expect(await run('yes', [add, preview, place])).toHaveLength(0);
  });
  it('does not order when the answer is a change', async () => {
    await addToCart(user, { dish_id: 'd_paneer' });
    await previewOrder(user);
    expect(await run('yes but make it two', [place])).toHaveLength(0);
  });
  it('needs two separate yes messages above ₹2,000', async () => {
    await addToCart(user, { dish_id: 'd_chicken', quantity: 5 });
    await previewOrder(user);
    expect(await run('yes', [place, place])).toHaveLength(0);
    expect(await run('yes', [place])).toHaveLength(1);
  });
  it('holds the model to the price limit the user stated', async () => {
    await run('something under 200', [add]); // paneer costs ₹240 and the model did not pass a limit
    expect((await viewCart(user)).items).toEqual([]);
  });
  it('remembers what was ordered', async () => {
    await addToCart(user, { dish_id: 'd_paneer' });
    await previewOrder(user);
    await run('yes', [place]);
    expect((await usuals(user))[0]).toMatchObject({ dish_id: 'd_paneer', times: 1 });
  });
});
