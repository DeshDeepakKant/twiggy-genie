import { afterAll, describe, expect, it } from 'vitest';
import { POST as mcpPost } from '@/app/mcp/route';
import { pool, rows } from '@/lib/db';
import { statusAt } from '@/lib/orders';
import { newToken, session } from './helpers';

afterAll(() => pool().end());

describe('protocol', () => {
  it('rejects a missing or wrong token', async () => {
    for (const headers of [{}, { Authorization: 'Bearer nope' }] as Record<string, string>[]) {
      const response = await mcpPost(new Request('http://test/mcp', { method: 'POST', headers, body: '{}' }));
      expect(response.status).toBe(401);
    }
  });
  it('exposes exactly the eight tools, each with input and output schemas', async () => {
    const { client } = await session();
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      'add_to_cart', 'cancel_order', 'get_menu', 'place_order', 'preview_order', 'search_restaurants', 'track_order', 'view_cart',
    ]);
    expect(tools.every((t) => t.inputSchema && t.outputSchema)).toBe(true);
  });
});

describe('search', () => {
  it('applies filters, skips closed restaurants and other cities', async () => {
    const { call } = await session();
    const { restaurants } = await call('search_restaurants', { query: 'paneer', max_price: 300 });
    expect(restaurants.map((r: any) => r.restaurant_id)).toEqual(['r1']);
  });
  it('counts travel time in the ETA filter', async () => {
    const { call } = await session();
    const found = await call('search_restaurants', { query: 'dosa' });
    const dish = found.restaurants[0].dishes[0];
    expect(dish.eta_minutes).toBe(10 + found.restaurants[0].travel_minutes);
    expect((await call('search_restaurants', { query: 'dosa', max_eta_minutes: dish.eta_minutes - 1 })).total_restaurants).toBe(0);
  });
  it('falls back to the closest dishes, but not when the exact match is unsafe', async () => {
    const { call } = await session({ diet: 'veg' });
    expect(await call('search_restaurants', { query: 'paneer lasagne' })).toMatchObject({ exact_match: false, total_restaurants: 1 });
    expect((await call('search_restaurants', { query: 'Dosa Corner' })).restaurants.map((r: any) => r.name)).toEqual(['Dosa Corner']);
    expect(await call('search_restaurants', { query: 'butter chicken' })).toMatchObject({ total_restaurants: 0, hidden_unsafe_dishes: 1, hidden_because: ['not veg'] });
    const { alternatives } = await call('search_restaurants', { query: 'egg curry', max_price: 200 });
    expect(alternatives.map((d: any) => d.dish_id).sort()).toEqual(['d_dal', 'd_dosa', 'd_peanut']); // safe, open and within the price
  });
  it('is not fooled by a restaurant named after food it does not sell', async () => {
    const { call } = await session({ city: 'Mumbai' });
    const names = async (query: string) => (await call('search_restaurants', { query })).restaurants.map((r: any) => r.name);
    expect(await names('paneer')).toEqual(['Mumbai Tadka']);
    expect(await names('Paneer Junction')).toEqual(['Paneer Junction']); // still found when it is what they asked for
    expect(await names('something sweet')).toEqual(['Paneer Junction']);
  });
  it('says when a dish is sold but over the limit', async () => {
    const { call } = await session({ city: 'Mumbai' });
    const { exact_match, restaurants, outside_limits, alternatives } = await call('search_restaurants', { query: 'paneer', max_price: 100 });
    expect({ exact_match, restaurants }).toEqual({ exact_match: false, restaurants: [] });
    expect(outside_limits).toMatchObject({ name: 'Paneer Bhurji', price: 200 });
    expect(outside_limits).not.toHaveProperty('dish_id'); // it can be mentioned, not ordered
    expect(alternatives.map((d: any) => d.name)).toEqual(['Gulab Jamun']);
    expect((await call('search_restaurants', { query: 'paneer' })).outside_limits).toBeNull();
    const allergic = await session({ city: 'Mumbai', allergens: ['dairy'] });
    expect((await allergic.call('search_restaurants', { query: 'paneer', max_price: 100 })).outside_limits).toBeNull();
  });
  it('treats taste words in the query as filters, not as dish names', async () => {
    const { call } = await session({ diet: 'veg' });
    const dishes = async (query: string) => {
      const { exact_match, restaurants } = await call('search_restaurants', { query, limit: 20 });
      return exact_match ? restaurants.flatMap((r: any) => r.dishes) : [];
    };
    expect((await dishes('spicy paneer')).map((d: any) => d.dish_id)).toEqual(['d_paneer']);
    for (const query of ['something spicy', 'kuch teekha']) {
      const found = await dishes(query);
      expect(found.length).toBeGreaterThan(0);
      expect(found.every((d: any) => d.spice_level >= 3)).toBe(true);
    }
    expect((await dishes('something less spicy')).some((d: any) => d.spice_level < 3)).toBe(true);
  });
  it('never shows unsafe dishes or restaurant descriptions', async () => {
    const { call } = await session({ diet: 'veg', allergens: ['Peanuts'] });
    const text = JSON.stringify([await call('search_restaurants', { limit: 20 }), await call('get_menu', { restaurant_id: 'r1' })]);
    for (const banned of ['d_peanut', 'd_chicken', 'd_egg', 'pre-approved']) expect(text).not.toContain(banned);
  });
});

describe('cart', () => {
  it('adds, sets, swaps and removes', async () => {
    const { call } = await session();
    await call('add_to_cart', { dish_id: 'd_paneer' });
    expect((await call('add_to_cart', { dish_id: 'd_paneer', mode: 'set', quantity: 2 })).total).toBe(480);
    const swapped = await call('add_to_cart', { dish_id: 'd_dal', replace_dish_id: 'd_paneer', quantity: 2 });
    expect(swapped.items.map((i: any) => [i.dish_id, i.quantity])).toEqual([['d_dal', 2]]);
    expect((await call('add_to_cart', { dish_id: 'd_dal', mode: 'set', quantity: 0 })).items).toEqual([]);
  });
  it('blocks allergens, diet, closed kitchens and other cities', async () => {
    const { call } = await session({ diet: 'veg', allergens: ['groundnut'] });
    const code = async (dish_id: string) => (await call('add_to_cart', { dish_id })).error.code;
    expect(await code('d_peanut')).toBe('ALLERGEN_VIOLATION');
    expect(await code('d_chicken')).toBe('DIET_VIOLATION');
    expect(await code('d_closed')).toBe('RESTAURANT_CLOSED');
    expect(await code('d_mumbai')).toBe('OUT_OF_AREA');
    expect((await call('view_cart')).items).toEqual([]);
  });
  it('keeps limits stated in chat for the rest of the order', async () => {
    const { call } = await session();
    await call('add_to_cart', { dish_id: 'd_dal', exclude_allergens: ['peanuts'], diet: 'veg' });
    expect((await call('add_to_cart', { dish_id: 'd_peanut' })).error.code).toBe('ALLERGEN_VIOLATION');
    expect((await call('add_to_cart', { dish_id: 'd_chicken', diet: 'nonveg' })).error.code).toBe('DIET_VIOLATION');
  });
  it('never lets the total pass a limit the user set', async () => {
    const { call } = await session();
    await call('add_to_cart', { dish_id: 'd_paneer', max_total: 300 });
    expect((await call('add_to_cart', { dish_id: 'd_dal' })).error.code).toBe('OVER_BUDGET');
    expect((await call('view_cart')).total).toBe(240);
  });
  it('does not accept another size of the same dish as a swap', async () => {
    const { call } = await session();
    await call('add_to_cart', { dish_id: 'd_dal' });
    expect((await call('add_to_cart', { dish_id: 'd_dal_l', replace_dish_id: 'd_dal' })).error.code).toBe('SAME_DISH');
    // The way the message suggests for someone who did ask for a larger one.
    await call('add_to_cart', { dish_id: 'd_dal', mode: 'set', quantity: 0 });
    expect((await call('add_to_cart', { dish_id: 'd_dal_l' })).items.map((i: any) => i.dish_id)).toEqual(['d_dal_l']);
  });
  it('leaves the cart alone when a swap fails', async () => {
    const { call } = await session({ allergens: ['peanut'] });
    await call('add_to_cart', { dish_id: 'd_dal' });
    await call('add_to_cart', { dish_id: 'd_peanut', replace_dish_id: 'd_dal' });
    expect((await call('view_cart')).items[0].dish_id).toBe('d_dal');
  });
  it('asks before mixing restaurants', async () => {
    const { call } = await session();
    await call('add_to_cart', { dish_id: 'd_dal' });
    expect((await call('add_to_cart', { dish_id: 'd_dosa' })).error.code).toBe('DIFFERENT_RESTAURANT');
    expect((await call('add_to_cart', { dish_id: 'd_dosa', start_new_cart: true })).restaurant_id).toBe('r2');
  });
});

describe('checkout', () => {
  const ready = async (profile = {}, quantity = 1) => {
    const s = await session(profile);
    await s.call('add_to_cart', { dish_id: 'd_paneer', quantity });
    return { ...s, preview: await s.call('preview_order') };
  };

  it('places once with a valid id and empties the cart', async () => {
    const { call, preview } = await ready();
    const placed = await call('place_order', { confirmation_id: preview.confirmation_id });
    expect(placed).toMatchObject({ status: 'placed', order: { status: 'PLACED', total: 240 } });
    expect((await call('view_cart')).items).toEqual([]);
    expect((await call('place_order', { confirmation_id: preview.confirmation_id })).error.code).toBe('CONFIRMATION_USED');
  });
  it('refuses invented, expired and stale ids', async () => {
    const { call, preview } = await ready();
    const place = async (confirmation_id: string) => (await call('place_order', { confirmation_id })).error.code;
    expect(await place('cnf_made_up')).toBe('CONFIRMATION_INVALID');
    await call('add_to_cart', { dish_id: 'd_dal' });
    expect(await place(preview.confirmation_id)).toBe('CART_CHANGED');
    const fresh = await call('preview_order');
    await rows(`UPDATE confirmations SET expires_at = now() - interval '1 second' WHERE id = $1`, [fresh.confirmation_id]);
    expect(await place(fresh.confirmation_id)).toBe('CONFIRMATION_EXPIRED');
  });
  it("refuses another user's id", async () => {
    const { preview } = await ready();
    const other = await ready();
    expect((await other.call('place_order', { confirmation_id: preview.confirmation_id })).error.code).toBe('CONFIRMATION_INVALID');
  });
  it('creates one order when the same id is sent twice at once', async () => {
    const { call, preview } = await ready();
    const both = await Promise.all([1, 2].map(() => call('place_order', { confirmation_id: preview.confirmation_id })));
    expect(both.filter((r) => r.status === 'placed')).toHaveLength(1);
  });
  it('needs a second yes above ₹2,000', async () => {
    const { call, preview } = await ready({ budget: 5000 }, 9);
    const first = await call('place_order', { confirmation_id: preview.confirmation_id });
    expect(first.status).toBe('reconfirm_required');
    expect((await call('track_order')).error.code).toBe('ORDER_NOT_FOUND');
    expect((await call('place_order', { confirmation_id: first.confirmation_id })).status).toBe('placed');
  });
  it('checks the rules again at the last moment', async () => {
    const { call, preview } = await ready();
    await rows(`UPDATE restaurants SET is_open = false WHERE id = 'r1'`);
    try {
      expect((await call('place_order', { confirmation_id: preview.confirmation_id })).error.code).toBe('RESTAURANT_CLOSED');
    } finally {
      await rows(`UPDATE restaurants SET is_open = true WHERE id = 'r1'`);
    }
  });
});

describe('orders', () => {
  const placed = async () => {
    const s = await session();
    await s.call('add_to_cart', { dish_id: 'd_paneer' });
    const { confirmation_id } = await s.call('preview_order');
    return { ...s, order: (await s.call('place_order', { confirmation_id })).order };
  };

  it('moves through every stage as time passes', () => {
    const at = (s: number) => new Date(s * 1000);
    const order = { accepted_at: at(1), preparing_at: at(2), out_at: at(3), delivered_at: at(4), cancelled_at: null };
    expect([0, 1, 2, 3, 4].map((s) => statusAt(order, at(s)))).toEqual(['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED']);
  });
  it('cancels early but not once cooking has started', async () => {
    const early = await placed();
    expect((await early.call('cancel_order', { order_id: early.order.order_id })).status).toBe('CANCELLED');
    const late = await placed();
    await rows(`UPDATE orders SET preparing_at = now() - interval '1 second' WHERE id = $1`, [late.order.order_id]);
    expect((await late.call('cancel_order', { order_id: late.order.order_id })).error.code).toBe('CANNOT_CANCEL');
  });
  it("hides one user's orders from another", async () => {
    const { order } = await placed();
    const other = await session();
    expect((await other.call('track_order', { order_id: order.order_id })).error.code).toBe('ORDER_NOT_FOUND');
    expect((await other.call('cancel_order', { order_id: order.order_id })).error.code).toBe('ORDER_NOT_FOUND');
  });
});

describe('eval tokens', () => {
  it('makes a different user each time', async () => {
    expect(await newToken()).not.toBe(await newToken());
  });
});
