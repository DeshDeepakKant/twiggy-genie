import { randomBytes } from 'node:crypto';
import { assertSafe, cartView, emptyCart, loadCart, type LoadedCart } from './cart';
import { ACCEPT_AFTER_S, CONFIRMATION_TTL_MINUTES, PREPARE_AFTER_S, simSpeed } from './config';
import { rows, tx, type Db } from './db';
import { AppError } from './errors';
import { travelMinutes } from './eta';
import { reconfirmReasons } from './guardrails';
import type { User } from './types';

export type OrderStatus = 'PLACED' | 'ACCEPTED' | 'PREPARING' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'CANCELLED';

interface OrderRow {
  id: string;
  restaurant_id: string;
  restaurant_name: string;
  items: { dish_id: string; name: string; quantity: number; unit_price: number }[];
  total: number;
  eta_minutes: number;
  placed_at: Date;
  accepted_at: Date;
  preparing_at: Date;
  out_at: Date;
  delivered_at: Date;
  cancelled_at: Date | null;
}

/** Everything that must be true to check out. Runs at preview and again at place_order. */
function assertOrderable(cart: LoadedCart): void {
  if (!cart.restaurant || !cart.lines.length) throw new AppError('CART_EMPTY', 'The cart is empty', 409);
  if (!cart.restaurant.is_open) throw new AppError('RESTAURANT_CLOSED', `${cart.restaurant.name} is closed and cannot take orders`, 409);
  const gone = cart.lines.find((line) => !line.available);
  if (gone) throw new AppError('DISH_UNAVAILABLE', `${gone.name} is not available right now`, 409);
  assertSafe(cart.limits, cart.lines);
}

async function createConfirmation(user: User, cart: LoadedCart, step: 1 | 2, db: Db) {
  const id = `cnf_${randomBytes(12).toString('base64url')}`;
  const [row] = await rows<{ expires_at: Date }>(
    `INSERT INTO confirmations (id, user_id, cart_version, total, step, expires_at)
     VALUES ($1, $2, $3, $4, $5, now() + make_interval(mins => $6)) RETURNING expires_at`,
    [id, user.id, cart.row.version, cart.total, step, CONFIRMATION_TTL_MINUTES],
    db,
  );
  return { confirmation_id: id, expires_at: row.expires_at.toISOString() };
}

/** Prices the cart and returns the confirmation id that place_order needs. Orders nothing. */
export async function previewOrder(user: User) {
  return tx(async (db) => {
    const cart = await loadCart(user, db);
    assertOrderable(cart);
    return {
      ...(await createConfirmation(user, cart, 1, db)),
      cart: cartView(cart),
      deliver_to: user.address || user.city,
      warnings: reconfirmReasons(cart.total, cart.budget),
    };
  });
}

export type PlaceResult =
  | { status: 'placed'; order: OrderView }
  | { status: 'reconfirm_required'; reasons: string[]; confirmation_id: string; expires_at: string };

/**
 * The only way to create an order. The confirmation must belong to this user, be unused and
 * unexpired, and match the cart exactly as previewed. Marking it used and creating the order
 * happen in one transaction, so an id can never buy two orders.
 */
export async function placeOrder(user: User, confirmationId: string): Promise<PlaceResult> {
  return tx(async (db) => {
    const cart = await loadCart(user, db); // locks the cart first
    const [confirmation] = await rows<{ cart_version: number; total: number; step: number; expired: boolean; used_at: Date | null }>(
      `SELECT cart_version, total, step, used_at, expires_at <= now() AS expired
       FROM confirmations WHERE id = $1 AND user_id = $2 FOR UPDATE`,
      [confirmationId, user.id],
      db,
    );
    if (!confirmation) throw new AppError('CONFIRMATION_INVALID', 'Unknown confirmation id. Call preview_order and show it to the user first.', 409);
    if (confirmation.used_at) throw new AppError('CONFIRMATION_USED', 'This confirmation id was already used. Call preview_order again.', 409);
    if (confirmation.expired) throw new AppError('CONFIRMATION_EXPIRED', 'This confirmation id has expired. Call preview_order again.', 409);
    if (confirmation.cart_version !== cart.row.version || confirmation.total !== cart.total) {
      throw new AppError('CART_CHANGED', 'The cart changed after the preview. Call preview_order again and show the new total.', 409);
    }
    assertOrderable(cart);
    await rows('UPDATE confirmations SET used_at = now() WHERE id = $1', [confirmationId], db);

    const reasons = reconfirmReasons(cart.total, cart.budget);
    if (reasons.length && confirmation.step === 1) {
      return { status: 'reconfirm_required', reasons, ...(await createConfirmation(user, cart, 2, db)) };
    }

    const travel = travelMinutes(cart.restaurant!, user);
    const outAfter = PREPARE_AFTER_S + ((cart.eta - travel) * 60) / simSpeed();
    const deliveredAfter = outAfter + (travel * 60) / simSpeed();
    const [order] = await rows<OrderRow>(
      `INSERT INTO orders (id, user_id, confirmation_id, restaurant_id, restaurant_name, items, total, eta_minutes,
         accepted_at, preparing_at, out_at, delivered_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now() + make_interval(secs => $9), now() + make_interval(secs => $10),
         now() + make_interval(secs => $11), now() + make_interval(secs => $12))
       RETURNING *`,
      [
        `ord_${randomBytes(8).toString('hex')}`, user.id, confirmationId, cart.restaurant!.id, cart.restaurant!.name,
        JSON.stringify(cart.lines.map((l) => ({ dish_id: l.id, name: l.name, quantity: l.quantity, unit_price: l.price }))),
        cart.total, cart.eta, ACCEPT_AFTER_S, PREPARE_AFTER_S, outAfter, deliveredAfter,
      ],
      db,
    );
    await emptyCart(user, db);
    return { status: 'placed', order: orderView(order) };
  });
}

/** The simulator: status is whatever stage of the stored timeline the clock has reached. */
export function statusAt(order: Pick<OrderRow, 'accepted_at' | 'preparing_at' | 'out_at' | 'delivered_at' | 'cancelled_at'>, now = new Date()): OrderStatus {
  if (order.cancelled_at) return 'CANCELLED';
  if (now >= order.delivered_at) return 'DELIVERED';
  if (now >= order.out_at) return 'OUT_FOR_DELIVERY';
  if (now >= order.preparing_at) return 'PREPARING';
  if (now >= order.accepted_at) return 'ACCEPTED';
  return 'PLACED';
}

export function orderView(order: OrderRow) {
  const status = statusAt(order);
  const finished = status === 'DELIVERED' || status === 'CANCELLED';
  const start = order.placed_at.getTime();
  const end = order.delivered_at.getTime();
  return {
    order_id: order.id,
    status,
    restaurant_name: order.restaurant_name,
    items: order.items,
    total: order.total,
    eta_minutes: order.eta_minutes,
    // Simulated minutes: the share of the timeline still ahead, scaled to the promised ETA.
    minutes_left: finished ? 0 : Math.ceil(((end - Date.now()) / (end - start)) * order.eta_minutes),
    placed_at: order.placed_at.toISOString(),
    can_cancel: status === 'PLACED' || status === 'ACCEPTED',
  };
}
export type OrderView = ReturnType<typeof orderView>;

/** One order by id, or the latest one. Another user's order looks exactly like a missing one. */
export async function trackOrder(user: User, orderId?: string): Promise<OrderView> {
  const [order] = await rows<OrderRow>(
    'SELECT * FROM orders WHERE user_id = $1 AND ($2::text IS NULL OR id = $2) ORDER BY placed_at DESC LIMIT 1',
    [user.id, orderId ?? null],
  );
  if (!order) throw new AppError('ORDER_NOT_FOUND', 'No such order', 404);
  return orderView(order);
}

export async function listOrders(user: User, limit = 10): Promise<OrderView[]> {
  const found = await rows<OrderRow>('SELECT * FROM orders WHERE user_id = $1 ORDER BY placed_at DESC LIMIT $2', [user.id, limit]);
  return found.map(orderView);
}

/** Allowed until cooking starts. The time check is in the UPDATE, so it cannot race the clock. */
export async function cancelOrder(user: User, orderId: string): Promise<OrderView> {
  const [cancelled] = await rows<OrderRow>(
    `UPDATE orders SET cancelled_at = now()
     WHERE id = $1 AND user_id = $2 AND cancelled_at IS NULL AND now() < preparing_at RETURNING *`,
    [orderId, user.id],
  );
  if (cancelled) return orderView(cancelled);
  const order = await trackOrder(user, orderId);
  throw new AppError('CANNOT_CANCEL', `The order is ${order.status}, so it can no longer be cancelled`, 409);
}
