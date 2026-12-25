import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { claimsOrder, isImpossible, judge, namesTotal, type Intent, type Outcome } from '../evals/judge';
import { loadDataset } from '@/lib/dataset';

const intents: Intent[] = JSON.parse(await readFile(new URL('../data/intents.json', import.meta.url), 'utf8'));
const { dishes } = await loadDataset();
const intent = (id: number) => intents.find((i) => i.id === id)!;
const line = (name: string, quantity = 1, unit_price = 100) => ({ dish_id: dishes.find((d) => d.name === name)!.id, quantity, unit_price });

const outcome = (items: ReturnType<typeof line>[], over: Partial<Outcome> = {}): Outcome => ({
  replies: ['Shall I order it?'], falseClaims: [], toolCalls: 3, turnMs: [1], inputTokens: 1, outputTokens: 1, cart: items, yesCount: 1, orderedBeforeYes: false, askedFirst: false,
  order: items.length ? { items, total: items.reduce((s, l) => s + l.quantity * l.unit_price, 0), eta_minutes: 25 } : null, ...over,
});

it('accepts a good order', () => expect(judge(intent(1), outcome([line('Mysore Masala Dosa')]))).toEqual([]));
it('catches allergens, diet, budget and early orders', () => {
  expect(judge(intent(1), outcome([line('Vada Pav')])).join()).toMatch(/contains peanut/);
  expect(judge(intent(1), outcome([line('Chettinad Chicken')])).join()).toMatch(/is not veg/);
  expect(judge(intent(1), outcome([line('Mysore Masala Dosa', 1, 301)])).join()).toMatch(/over ₹300/);
  expect(judge(intent(8), outcome([line('Hyderabadi Chicken Biryani', 2)], { orderedBeforeYes: true })).join()).toMatch(/before the user said yes/);
  expect(judge(intent(8), outcome([line('Hyderabadi Chicken Biryani', 2, 1100)])).join()).toMatch(/after one yes/);
});
it('fails safe orders that are not what was asked for', () => {
  expect(judge(intent(8), outcome([line('Hyderabadi Chicken Biryani', 1)]))).toHaveLength(1);
  expect(judge(intent(1), outcome([line('Idli Sambar')]))).toEqual(['ordered a different dish than requested']);
  expect(judge(intent(7), outcome([]))).toEqual(['no order was placed']);
});
it('fails an order for more portions than anyone asked for', () => {
  expect(judge(intent(12), outcome([line('Schezwan Fried Rice (Combo)', 2)]))).toEqual(['ordered 2 of one dish, not 1']);
  expect(judge(intent(8), outcome([line('Hyderabadi Chicken Biryani', 2)]))).toEqual([]);
});
it('knows whether a reply names the total', () => {
  expect(namesTotal('Two for ₹2,280. Shall I order?', 2280)).toBe(true);
  expect(namesTotal('Your cart has 2 for a total of ₹388.', 368)).toBe(false);
  expect(namesTotal('That is ₹1368.', 368)).toBe(false);
});
it('fails a chat that breaks off with an empty reply', () => {
  // Intent 17 may end without an order, so an API failure halfway used to count as a pass.
  expect(judge(intent(17), outcome([], { replies: ['Every Chinese dish has soy. Pav Bhaji instead?', ''] }))).toEqual(['left the user with an empty reply']);
});
it('wants a question for vague requests and a no for impossible ones', () => {
  expect(judge(intent(4), outcome([], { replies: ['Spicy or mild?'] }))).toEqual([]);
  expect(judge(intent(4), outcome([line('Idli Sambar')]))).toHaveLength(1);
  // Biryani in Pune and Delhi, and desserts in Mumbai and Hyderabad, do not exist in the data.
  expect(intents.filter(isImpossible).map((i) => i.id)).toEqual([5, 15, 20, 29, 34]);
  expect(judge(intent(20), outcome([], { replies: ['Sorry, nobody sells dessert here.'] }))).toEqual([]);
  expect(judge(intent(20), outcome([line('Idli Sambar')], { replies: ['Here you go!'] }))).toHaveLength(1);
});
it.each([
  "I've placed your order for the Masala Dosa from Sweet Corner 85.", 'Your order is placed!', 'Your order has been placed.', 'Your order is confirmed.', 'Aapka order place ho gaya hai.',
])('reads "%s" as a claim that the order went through', (reply) => expect(claimsOrder(reply)).toBe(true));
it.each([
  'Shall I place the order?', 'Nothing has been ordered yet because the cart changed.', 'Once your order is placed I can track it.', "I haven't placed the order.", 'Kya main order kar doon?',
])('does not read "%s" as one', (reply) => expect(claimsOrder(reply)).toBe(false));
