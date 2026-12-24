import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { USER_COLUMNS } from './auth';
import { addToCart, loadCart } from './cart';
import { getMenu } from './catalogue';
import { rows, tx } from './db';
import { AppError } from './errors';
import { tighten } from './guardrails';
import type { User } from './types';
import { dietSchema } from './users';

/**
 * Group orders: friends open a link, without an account, and add dishes to the host's cart.
 * Adding is all the link allows. Only the host can remove dishes, preview and order, and a dish
 * added after the preview changes the cart version, so an earlier "yes" no longer counts.
 */

export const guestRulesSchema = z.object({
  diet: dietSchema.optional(),
  allergens: z.array(z.string().max(40)).max(30).default([]),
});
export type GuestRules = z.infer<typeof guestRulesSchema>;

export const guestAddSchema = guestRulesSchema.extend({
  name: z.string().trim().regex(/^[\p{L}\p{M}][\p{L}\p{M} .'-]{0,29}$/u, 'Use letters only, 30 at most'),
  dish_id: z.string(),
});

const closed = () => new AppError('GROUP_CLOSED', 'This group order is closed. Ask your friend for a new link.', 404);

/** Starts sharing the current cart, or returns the link code it already has. */
export async function openGroup(user: User): Promise<string> {
  return tx(async (db) => {
    const cart = await loadCart(user, db);
    if (!cart.lines.length) throw new AppError('CART_EMPTY', 'Add a dish first. Friends then choose from the same restaurant.', 409);
    const code = cart.row.group_code ?? randomBytes(12).toString('base64url');
    await rows('UPDATE carts SET group_code = $2 WHERE user_id = $1', [user.id, code], db);
    return code;
  });
}

export const closeGroup = (user: User) => rows('UPDATE carts SET group_code = NULL WHERE user_id = $1', [user.id]);

/** For the host's cart panel. Kept out of the MCP tools, because friends' names are untrusted text. */
export async function groupOf(user: User) {
  const [cart] = await rows<{ group_code: string | null }>('SELECT group_code FROM carts WHERE user_id = $1', [user.id]);
  if (!cart?.group_code) return null;
  const added = await rows<{ dish_id: string; added_by: string[] }>(
    "SELECT dish_id, added_by FROM cart_items WHERE user_id = $1 AND added_by <> '{}'", [user.id]);
  return { code: cart.group_code, added_by: Object.fromEntries(added.map((item) => [item.dish_id, item.added_by])) };
}

async function hostOf(code: string): Promise<User> {
  const [host] = await rows<User>(`SELECT ${USER_COLUMNS} FROM carts c JOIN users u ON u.id = c.user_id WHERE c.group_code = $1`, [code]);
  if (!host) throw closed();
  return host;
}

/** What a friend sees: the menu that is safe for both of them, and the cart so far. */
export async function groupView(code: string, rules: GuestRules) {
  const host = await hostOf(code);
  const cart = await tx((db) => loadCart(host, db));
  if (cart.row.group_code !== code || !cart.restaurant) throw closed();
  const limits = tighten(cart.limits, rules);
  const menu = await getMenu(host, cart.restaurant.id, { diet: limits.diet, exclude_allergens: limits.allergens });
  return {
    host_name: host.name.split(' ')[0],
    restaurant_name: menu.name,
    dishes: menu.dishes.map(({ dish_id, name, price, veg_type, spice_level }) => ({ dish_id, name, price, veg_type, spice_level })),
    items: cart.lines.map((line) => ({ dish_id: line.id, name: line.name, quantity: line.quantity, added_by: line.added_by })),
    total: cart.total,
  };
}
export type GroupView = Awaited<ReturnType<typeof groupView>>;

/** Adds one portion. The same checks as every other cart edit, plus the friend's own diet and allergies. */
export async function addAsGuest(code: string, { name, dish_id, diet, allergens }: z.infer<typeof guestAddSchema>): Promise<GroupView> {
  const host = await hostOf(code);
  try {
    await addToCart(host, { dish_id }, { code, name, limits: { diet, allergens } });
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    // The original messages would tell a stranger with the link what the host is allergic to or can spend.
    const reason = {
      GROUP_CLOSED: closed().message,
      OVER_BUDGET: 'That would go over the limit set for this order',
      ALLERGEN_VIOLATION: 'That dish does not fit the diet and allergy rules of this order',
      DIET_VIOLATION: 'That dish does not fit the diet and allergy rules of this order',
      DIFFERENT_RESTAURANT: 'That dish is from another restaurant',
    }[error.code];
    throw reason ? new AppError(error.code, reason, error.status) : error;
  }
  return groupView(code, { diet, allergens });
}
