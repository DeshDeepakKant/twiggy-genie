import { rows } from '../db';
import type { User } from '../types';

export interface Usual { dish_id: string; name: string; restaurant_name: string; times: number }

/** What this user orders most, counted from past orders. This is what "my usual" means. */
export function usuals(user: User): Promise<Usual[]> {
  return rows<Usual>(
    `SELECT item->>'dish_id' AS dish_id, item->>'name' AS name, restaurant_name, count(*)::int AS times
     FROM orders, jsonb_array_elements(items) AS item
     WHERE user_id = $1 AND cancelled_at IS NULL
     GROUP BY 1, 2, 3 ORDER BY times DESC, max(placed_at) DESC LIMIT 5`,
    [user.id],
  );
}
