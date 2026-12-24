import { withoutSize } from './catalogue';
import { MAX_QUANTITY } from './config';
import { rows, tx, type Db } from './db';
import { AppError } from './errors';
import { etaMinutes, travelMinutes } from './eta';
import { orderWarnings, tighten, violations, type Limits } from './guardrails';
import type { Diet, Dish, Restaurant, User } from './types';

interface CartRow {
  restaurant_id: string | null;
  version: number;
  extra_allergens: string[];
  diet_override: Diet | null;
  max_total: number | null;
  group_code: string | null;
}

type CartLine = Dish & { quantity: number; added_by: string[] };

export interface LoadedCart {
  row: CartRow;
  restaurant: Restaurant | null;
  lines: CartLine[];
  limits: Limits;
  total: number;
  eta: number;
}

/**
 * Creates the cart row if needed and locks it, so two edits (or an edit and a checkout)
 * for the same user run one after the other.
 */
async function lockCart(user: User, db: Db): Promise<CartRow> {
  await rows('INSERT INTO carts (user_id) VALUES ($1) ON CONFLICT DO NOTHING', [user.id], db);
  const [row] = await rows<CartRow>('SELECT * FROM carts WHERE user_id = $1 FOR UPDATE', [user.id], db);
  return row;
}

/** The cart with current prices and the limits that apply to it. Call inside a transaction. */
export async function loadCart(user: User, db: Db): Promise<LoadedCart> {
  const row = await lockCart(user, db);
  const lines = await rows<CartLine>(
    `SELECT d.*, c.quantity, c.added_by FROM cart_items c JOIN dishes d ON d.id = c.dish_id
     WHERE c.user_id = $1 ORDER BY c.added_at, d.id`,
    [user.id],
    db,
  );
  const [restaurant = null] = row.restaurant_id
    ? await rows<Restaurant>('SELECT * FROM restaurants WHERE id = $1', [row.restaurant_id], db)
    : [];
  return {
    row,
    restaurant,
    lines,
    limits: tighten(user, { diet: row.diet_override, allergens: row.extra_allergens }),
    total: lines.reduce((sum, line) => sum + line.price * line.quantity, 0),
    eta: restaurant ? etaMinutes(lines.map((line) => line.prep_minutes), travelMinutes(restaurant, user)) : 0,
  };
}

export function cartView(user: User, cart: LoadedCart) {
  return {
    restaurant_id: cart.restaurant?.id ?? null,
    restaurant_name: cart.restaurant?.name ?? null,
    items: cart.lines.map((line) => ({
      dish_id: line.id,
      name: line.name,
      quantity: line.quantity,
      unit_price: line.price,
      line_total: line.price * line.quantity,
      spice_level: line.spice_level,
      veg_type: line.veg_type,
    })),
    total: cart.total,
    eta_minutes: cart.eta,
    limits: { ...cart.limits, max_total: cart.row.max_total },
    warnings: cart.lines.length ? orderWarnings(cart.total, user.default_budget, cart.limits.allergens) : [],
  };
}
export type CartView = ReturnType<typeof cartView>;

export const viewCart = (user: User) => tx(async (db) => cartView(user, await loadCart(user, db)));

export interface CartEdit {
  dish_id: string;
  quantity?: number;
  mode?: 'add' | 'set';
  replace_dish_id?: string;
  start_new_cart?: boolean;
  exclude_allergens?: string[];
  diet?: Diet;
  max_total?: number;
}

async function empty(user: User, db: Db) {
  await rows('DELETE FROM cart_items WHERE user_id = $1', [user.id], db);
  await rows(
    `UPDATE carts SET restaurant_id = NULL, extra_allergens = '{}', diet_override = NULL, max_total = NULL, group_code = NULL,
       version = version + 1, updated_at = now() WHERE user_id = $1`,
    [user.id],
    db,
  );
}
export { empty as emptyCart };

/** A friend adding to someone else's cart through a share link. */
export interface Guest {
  code: string;
  name: string;
  limits: { diet?: Diet; allergens: string[] };
}

/** Add a dish, set its quantity (0 removes it), or swap it for another. All or nothing. */
export async function addToCart(user: User, edit: CartEdit, guest?: Guest): Promise<CartView> {
  return tx(async (db) => {
    const quantity = edit.quantity ?? 1;
    const [dish] = await rows<Dish>('SELECT * FROM dishes WHERE id = $1', [edit.dish_id], db);
    if (!dish) throw new AppError('DISH_NOT_FOUND', `No dish with id ${edit.dish_id}. Use an id from search or a menu.`, 404);

    await lockCart(user, db);
    if (edit.start_new_cart) await empty(user, db);
    let cart = await loadCart(user, db);
    // Checked under the cart lock, so a late friend cannot start a new cart after the order is placed.
    if (guest && cart.row.group_code !== guest.code) throw new AppError('GROUP_CLOSED', 'This group order is closed', 404);

    if (edit.mode === 'set' && quantity === 0) {
      await rows('DELETE FROM cart_items WHERE user_id = $1 AND dish_id = $2', [user.id, dish.id], db);
      return cartView(user, await bumpVersion(user, db));
    }
    if (quantity < 1) throw new AppError('BAD_QUANTITY', 'Quantity must be at least 1. To remove a dish use mode "set" with quantity 0.');

    await saveLimits(user, cart, edit, db);
    cart = await loadCart(user, db);

    const [restaurant] = await rows<Restaurant>('SELECT * FROM restaurants WHERE id = $1', [dish.restaurant_id], db);
    if (!restaurant.is_open) throw new AppError('RESTAURANT_CLOSED', `${restaurant.name} is closed and cannot take orders`, 409);
    if (restaurant.city.toLowerCase() !== user.city.toLowerCase()) {
      throw new AppError('OUT_OF_AREA', `${restaurant.name} does not deliver to ${user.city}`, 409);
    }
    assertSafe(guest ? tighten(cart.limits, guest.limits) : cart.limits, [dish]);

    if (edit.replace_dish_id) {
      const old = cart.lines.find((line) => line.id === edit.replace_dish_id);
      if (!old) throw new AppError('NOT_IN_CART', `${edit.replace_dish_id} is not in the cart, so it cannot be swapped`, 409);
      if (withoutSize(old.name) === withoutSize(dish.name)) {
        throw new AppError('SAME_DISH', `${dish.name} is only another size of ${old.name}. Swap to a dish with a different name. If the user asked for a size, set ${old.id} to quantity 0 and then add ${dish.id}.`, 409);
      }
      await rows('DELETE FROM cart_items WHERE user_id = $1 AND dish_id = $2', [user.id, old.id], db);
      cart = await loadCart(user, db);
    }
    if (cart.lines.length && cart.restaurant && cart.restaurant.id !== restaurant.id) {
      throw new AppError(
        'DIFFERENT_RESTAURANT',
        `The cart already has dishes from ${cart.restaurant.name}. Ask the user, then retry with start_new_cart: true to replace it.`,
        409,
      );
    }

    const current = cart.lines.find((line) => line.id === dish.id)?.quantity ?? 0;
    const next = edit.mode === 'set' ? quantity : current + quantity;
    if (next > MAX_QUANTITY) throw new AppError('BAD_QUANTITY', `At most ${MAX_QUANTITY} of one dish per order`);
    await rows(
      `INSERT INTO cart_items AS c (user_id, dish_id, quantity, added_by) VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, dish_id) DO UPDATE
       SET quantity = EXCLUDED.quantity, added_by = ARRAY(SELECT DISTINCT unnest(c.added_by || EXCLUDED.added_by))`,
      [user.id, dish.id, next, guest ? [guest.name] : []],
      db,
    );
    await rows('UPDATE carts SET restaurant_id = $2 WHERE user_id = $1', [user.id, restaurant.id], db);
    const result = await bumpVersion(user, db);
    assertWithinLimit(result); // throwing here undoes the whole edit
    return cartView(user, result);
  });
}

export function assertSafe(limits: Limits, dishes: Dish[]): void {
  const found = dishes.flatMap((dish) => violations(limits, dish));
  if (found.length) {
    throw new AppError(
      `${found[0].code}_VIOLATION`,
      `Blocked for safety: ${found.map((v) => v.message).join('; ')}. This cannot be overridden. Offer a different dish.`,
      422,
      { violations: found },
    );
  }
}

/** "Under ₹300" is a promise to the user, so it is checked against the order total in code. */
export function assertWithinLimit(cart: LoadedCart): void {
  const limit = cart.row.max_total;
  if (limit !== null && cart.total > limit) {
    throw new AppError(
      'OVER_BUDGET',
      `The total would be ₹${cart.total}, over the ₹${limit} limit the user set. Offer something cheaper. Only raise max_total if the user agrees.`,
      422,
      { total: cart.total, max_total: limit },
    );
  }
}

/** Limits said in chat stick to the cart. Allergens only accumulate and diet only gets stricter. */
async function saveLimits(user: User, cart: LoadedCart, edit: CartEdit, db: Db) {
  if (!edit.exclude_allergens?.length && !edit.diet && edit.max_total === undefined) return;
  const limits = tighten(cart.limits, { diet: edit.diet, allergens: edit.exclude_allergens });
  assertSafe(limits, cart.lines);
  await rows(
    'UPDATE carts SET extra_allergens = $2, diet_override = $3, max_total = COALESCE($4, max_total) WHERE user_id = $1',
    [user.id, limits.allergens, limits.diet === 'nonveg' ? null : limits.diet, edit.max_total ?? null],
    db,
  );
}

async function bumpVersion(user: User, db: Db): Promise<LoadedCart> {
  const [{ count }] = await rows<{ count: number }>('SELECT count(*)::int AS count FROM cart_items WHERE user_id = $1', [user.id], db);
  if (count === 0) await empty(user, db);
  else await rows('UPDATE carts SET version = version + 1, updated_at = now() WHERE user_id = $1', [user.id], db);
  return loadCart(user, db);
}
