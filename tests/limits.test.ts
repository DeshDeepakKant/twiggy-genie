import type { UIMessage } from 'ai';
import { expect, it } from 'vitest';
import { limitToUse, statedLimit } from '@/lib/agent/limits';

const user = (text: string): UIMessage => ({ id: text, role: 'user', parts: [{ type: 'text', text }] });
const ordered: UIMessage = {
  id: 'a', role: 'assistant',
  parts: [{ type: 'dynamic-tool', toolName: 'place_order', toolCallId: 't', state: 'output-available', input: {}, output: { structuredContent: { status: 'placed' } } }],
};

it.each([
  ['a dessert under 150', 150], ['below ₹1,500 please', 1500], ['kuch teekha, 300 ke andar', 300], ['my budget is 400', 400], ['200 se kam mein', 200],
  ['arrives under 30 minutes', null], ['within 5 km', null], ['two rolls under 200 each', null], ['order 10 biryanis', null], ['spicy under 300 within 30 minutes', 300],
])('reads "%s" as %s', (text, limit) => expect(statedLimit([user(text)])).toBe(limit));

it('keeps the limit in later messages until the user gives a new one', () => {
  expect(statedLimit([user('dessert under 150'), user('you choose')])).toBe(150);
  expect(statedLimit([user('dessert under 150'), user('ok, up to 300')])).toBe(300);
});
it('forgets it after an order', () => expect(statedLimit([user('dessert under 150'), ordered, user('now a biryani')])).toBeNull());

it.each([
  ['make it two', 500, undefined], // the model took it from the profile
  ['stay within my usual budget', 500, 500], ['500 rupees and no more', 500, 500], ['under three hundred', 300, 300],
  ['a dessert under 150', 500, 150], ['a dessert', undefined, undefined],
])('with a usual budget of 500, "%s" and %s from the model gives %s', (text, fromModel, limit) => expect(limitToUse([user(text)], 500, fromModel)).toBe(limit));
