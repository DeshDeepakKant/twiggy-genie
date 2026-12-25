import { z } from 'zod';
import { MAX_QUANTITY } from '../config';

export const CUISINES = ['North Indian', 'South Indian', 'Biryani', 'Chinese', 'Street Food', 'Healthy', 'Seafood', 'Desserts'] as const;
const diet = z.enum(['veg', 'jain', 'eggetarian', 'nonveg']);
const requestLimits = {
  diet: diet.optional().describe('Stricter diet for this request only. It can never loosen the profile.'),
  exclude_allergens: z.array(z.string()).max(20).optional().describe('Extra allergens to avoid, e.g. ["peanut"]'),
};

export const searchInput = {
  query: z.string().max(100).optional().describe('Words from a dish or restaurant name, e.g. "paneer biryani". Put tastes and limits in the other filters.'),
  cuisine: z.enum(CUISINES).optional().describe('Each restaurant cooks one cuisine. Leave out if the user did not name one.'),
  ...requestLimits,
  max_price: z.number().positive().optional().describe('Highest price of one dish in rupees. For several portions divide the budget.'),
  min_rating: z.number().min(0).max(5).optional().describe('Lowest restaurant rating'),
  max_eta_minutes: z.number().positive().optional().describe('Longest delivery time: cooking plus travel'),
  min_spice: z.number().int().min(0).max(5).optional().describe('0 is mild, 5 is very hot. "Spicy" means 3 or more.'),
  max_spice: z.number().int().min(0).max(5).optional().describe('"Mild" or "light" means 1 or less'),
  include_closed: z.boolean().optional().describe('Also show closed restaurants. They cannot take orders.'),
  sort: z.enum(['rating', 'price', 'eta']).optional(),
  limit: z.number().int().min(1).max(20).optional().describe('How many restaurants to return. Default 5.'),
};

const dish = z.object({
  dish_id: z.string(), name: z.string(), price: z.number(), veg_type: z.string(), jain_friendly: z.boolean(),
  spice_level: z.number(), allergens: z.array(z.string()), rating: z.number(), eta_minutes: z.number(),
});

const hidden = {
  hidden_unsafe_dishes: z.number().describe('Dishes that match and are on sale, but that this user must not eat. Say so. Do not say they are not sold.'),
  hidden_because: z.array(z.string()).describe('Why they are held back, e.g. "contains peanut"'),
};

export const searchOutput = {
  exact_match: z.boolean().describe('False when no dish matched every word of the query, so these are the closest'),
  total_restaurants: z.number(),
  ...hidden,
  restaurants: z.array(z.object({
    restaurant_id: z.string(), name: z.string(), cuisine: z.string(), rating: z.number(), is_open: z.boolean(),
    open_hours: z.string(), travel_minutes: z.number(), dishes: z.array(dish),
  })),
  outside_limits: z.object({ name: z.string(), restaurant_name: z.string(), price: z.number(), eta_minutes: z.number(), spice_level: z.number() }).nullable()
    .describe('When not null, the dish asked for is sold and safe, but only outside the price, time or spice limit. This is the closest one. Say so. Do not say it is not sold.'),
  alternatives: z.array(dish.extend({ restaurant_id: z.string(), restaurant_name: z.string(), cuisine: z.string() }))
    .describe('Only when nothing matched: the closest safe dishes really on sale within the same limits. Suggest these by name. Ask before adding one.'),
};

export const menuInput = { restaurant_id: z.string(), ...requestLimits };
export const menuOutput = {
  restaurant_id: z.string(), name: z.string(), cuisine: z.string(), rating: z.number(), is_open: z.boolean(),
  open_hours: z.string(), travel_minutes: z.number(),
  ...hidden, dishes: z.array(dish),
};

export const cartEditInput = {
  dish_id: z.string().describe('From search_restaurants or get_menu'),
  quantity: z.number().int().min(0).max(MAX_QUANTITY).optional().describe('Default 1'),
  mode: z.enum(['add', 'set']).optional().describe('"add" (default) adds to what is there, "set" makes it exactly this many'),
  replace_dish_id: z.string().optional().describe('Dish to take out in the same step. The new dish must have a different name: "X (Large)" is still X. Only swap sizes when the user asks for a size.'),
  start_new_cart: z.boolean().optional().describe('Empty the cart first. Ask the user before using it on a cart with items.'),
  ...requestLimits,
  max_total: z.number().int().positive().optional().describe('Hard limit on the order total in rupees, when the user says "under ₹300" or similar'),
};

const cart = z.object({
  restaurant_id: z.string().nullable(), restaurant_name: z.string().nullable(),
  items: z.array(z.object({
    dish_id: z.string(), name: z.string(), quantity: z.number(), unit_price: z.number(), line_total: z.number(),
    spice_level: z.number(), veg_type: z.string(),
  })),
  total: z.number(), eta_minutes: z.number(),
  limits: z.object({ diet, allergens: z.array(z.string()), max_total: z.number().nullable() }),
  warnings: z.array(z.string()).describe('Tell the user these before asking for a yes'),
});
export const cartOutput = cart.shape;

export const previewOutput = {
  confirmation_id: z.string(), expires_at: z.string(), cart, deliver_to: z.string(), warnings: z.array(z.string()),
};

const order = z.object({
  order_id: z.string(),
  status: z.enum(['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED']),
  restaurant_name: z.string(),
  items: z.array(z.object({ dish_id: z.string(), name: z.string(), quantity: z.number(), unit_price: z.number() })),
  total: z.number(), eta_minutes: z.number(), minutes_left: z.number(), placed_at: z.string(), can_cancel: z.boolean(),
});
export const orderOutput = order.shape;

export const placeInput = { confirmation_id: z.string().describe('From preview_order') };
export const placeOutput = {
  status: z.enum(['placed', 'reconfirm_required']),
  order: order.optional(),
  reason: z.string().optional(),
  confirmation_id: z.string().optional(),
  expires_at: z.string().optional(),
};
export const trackInput = { order_id: z.string().optional() };
export const cancelInput = { order_id: z.string() };
