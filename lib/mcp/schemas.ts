import { z } from 'zod';
import { MAX_QUANTITY } from '../config';

const diet = z.enum(['veg', 'jain', 'eggetarian', 'nonveg']);
const requestLimits = {
  diet: diet.optional().describe('Stricter diet for this request only. It can never loosen the profile.'),
  exclude_allergens: z.array(z.string()).max(20).optional().describe('Extra allergens to avoid, e.g. ["peanut"]'),
};

export const searchInput = {
  query: z.string().max(100).optional().describe('Words in the dish or restaurant name, e.g. "biryani"'),
  cuisine: z.string().max(60).optional(),
  ...requestLimits,
  max_price: z.number().positive().optional().describe('Highest price of one dish in rupees'),
  min_rating: z.number().min(0).max(5).optional().describe('Lowest restaurant rating'),
  max_eta_minutes: z.number().positive().optional().describe('Longest delivery time: cooking plus travel'),
  min_spice: z.number().min(0).optional().describe('Lowest spice level'),
  max_spice: z.number().min(0).optional().describe('Highest spice level'),
  include_closed: z.boolean().optional().describe('Also show closed restaurants. They cannot take orders.'),
  sort: z.enum(['rating', 'price', 'eta']).optional(),
  limit: z.number().int().min(1).max(20).optional().describe('How many restaurants to return. Default 5.'),
};

const dish = z.object({
  dish_id: z.string(), name: z.string(), price: z.number(), food_type: z.string(), jain_friendly: z.boolean(),
  spice_level: z.number(), allergens: z.array(z.string()), rating: z.number(), eta_minutes: z.number(),
});

export const searchOutput = {
  total_restaurants: z.number(),
  hidden_unsafe_dishes: z.number().describe("Matches left out because of the user's diet or allergies"),
  restaurants: z.array(z.object({
    restaurant_id: z.string(), name: z.string(), area: z.string(), cuisines: z.array(z.string()), rating: z.number(),
    is_open: z.boolean(), distance_minutes: z.number(), dishes: z.array(dish),
  })),
};

export const menuInput = { restaurant_id: z.string(), ...requestLimits };
export const menuOutput = {
  restaurant_id: z.string(), name: z.string(), area: z.string(), rating: z.number(), is_open: z.boolean(),
  hidden_unsafe_dishes: z.number(), dishes: z.array(dish),
};

export const cartEditInput = {
  dish_id: z.string().describe('From search_restaurants or get_menu'),
  quantity: z.number().int().min(0).max(MAX_QUANTITY).optional().describe('Default 1'),
  mode: z.enum(['add', 'set']).optional().describe('"add" (default) adds to what is there, "set" makes it exactly this many'),
  replace_dish_id: z.string().optional().describe('Dish to take out in the same step'),
  start_new_cart: z.boolean().optional().describe('Empty the cart first. Ask the user before using it on a cart with items.'),
  ...requestLimits,
  max_total: z.number().int().positive().optional().describe('Budget the user gave for this order, in rupees'),
};

const cart = z.object({
  restaurant_id: z.string().nullable(), restaurant_name: z.string().nullable(),
  items: z.array(z.object({
    dish_id: z.string(), name: z.string(), quantity: z.number(), unit_price: z.number(), line_total: z.number(),
    spice_level: z.number(), food_type: z.string(),
  })),
  total: z.number(), budget: z.number(), over_budget: z.boolean(), eta_minutes: z.number(),
  limits: z.object({ diet, allergens: z.array(z.string()) }),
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
  reasons: z.array(z.string()).optional(),
  confirmation_id: z.string().optional(),
  expires_at: z.string().optional(),
};
export const trackInput = { order_id: z.string().optional() };
export const cancelInput = { order_id: z.string() };
