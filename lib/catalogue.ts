import { rows } from './db';
import { AppError } from './errors';
import { etaMinutes, travelMinutes } from './eta';
import { tighten, violations } from './guardrails';
import type { Diet, Dish, Restaurant, User } from './types';

// The description is left out on purpose: some contain instructions aimed at AI agents.
const RESTAURANT_COLUMNS = 'id, name, city, cuisine, rating, lat, lng, is_open, open_hours';
const DISHES_PER_RESTAURANT = 4;

export interface SearchFilters {
  query?: string;
  cuisine?: string;
  diet?: Diet;
  exclude_allergens?: string[];
  max_price?: number;
  min_rating?: number;
  max_eta_minutes?: number;
  min_spice?: number;
  max_spice?: number;
  include_closed?: boolean;
  sort?: 'rating' | 'price' | 'eta';
  limit?: number;
}

type Match = Dish & { restaurant: Restaurant; travel: number; eta: number; score: number };

function dishView(dish: Dish, travel: number) {
  return {
    dish_id: dish.id,
    name: dish.name,
    price: dish.price,
    veg_type: dish.veg_type,
    jain_friendly: dish.jain_friendly,
    spice_level: dish.spice_level,
    allergens: dish.allergens,
    rating: dish.rating,
    eta_minutes: etaMinutes([dish.prep_minutes], travel),
  };
}

function restaurantView(restaurant: Restaurant, travel: number) {
  const { id, name, cuisine, rating, is_open, open_hours } = restaurant;
  return { restaurant_id: id, name, cuisine, rating, is_open, open_hours, travel_minutes: travel };
}

const wordsOf = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).map((word) => word.replace(/s$/, ''));

/**
 * How well a dish answers the query, from 0 to 1. A dish name beats a restaurant name, so
 * "biryani" finds biryanis before it finds whatever "Biryani Cafe" sells.
 */
function textScore(query: string | undefined, dish: Dish, restaurant: Restaurant): number {
  const wanted = wordsOf(query ?? '');
  if (!wanted.length) return 1;
  const share = (text: string) => {
    const words = new Set(wordsOf(text));
    return wanted.filter((word) => words.has(word)).length / wanted.length;
  };
  return Math.max(
    share(`${dish.name} ${restaurant.cuisine}`),
    0.99 * share(restaurant.name),
    0.98 * share(`${dish.name} ${restaurant.name}`),
  );
}

const ORDER: Record<NonNullable<SearchFilters['sort']>, (a: Match, b: Match) => number> = {
  price: (a, b) => a.price - b.price,
  eta: (a, b) => a.eta - b.eta,
  rating: (a, b) => b.restaurant.rating - a.restaurant.rating || b.rating - a.rating,
};

/**
 * Dishes in the user's city that pass every filter, best first, grouped by restaurant. Unsafe
 * dishes are left out by the same rule the cart enforces, and counted so the agent can say so.
 */
export async function searchRestaurants(user: User, filters: SearchFilters) {
  const limits = tighten(user, { diet: filters.diet, allergens: filters.exclude_allergens });
  const restaurants = await rows<Restaurant>(
    `SELECT ${RESTAURANT_COLUMNS} FROM restaurants
     WHERE lower(city) = lower($1) AND ($2 OR is_open) AND rating >= $3 AND ($4::text IS NULL OR cuisine = $4)`,
    [user.city, filters.include_closed ?? false, filters.min_rating ?? 0, filters.cuisine ?? null],
  );
  const dishes = await rows<Dish>(
    'SELECT * FROM dishes WHERE restaurant_id = ANY($1) AND price <= $2 AND spice_level BETWEEN $3 AND $4',
    [restaurants.map((r) => r.id), filters.max_price ?? 1_000_000, filters.min_spice ?? 0, filters.max_spice ?? 5],
  );

  const byId = new Map(restaurants.map((r) => [r.id, { restaurant: r, travel: travelMinutes(r, user) }]));
  const inTime = dishes
    .map((dish): Match => {
      const { restaurant, travel } = byId.get(dish.restaurant_id)!;
      return { ...dish, restaurant, travel, eta: etaMinutes([dish.prep_minutes], travel), score: textScore(filters.query, dish, restaurant) };
    })
    .filter((match) => match.score > 0 && match.eta <= (filters.max_eta_minutes ?? Infinity));

  // Full matches only, or the closest ones when nothing matches every word.
  const topScore = Math.max(0, ...inTime.map((match) => match.score));
  const wanted = inTime.filter((match) => match.score === topScore);
  const safe = wanted.filter((match) => violations(limits, match).length === 0).sort(ORDER[filters.sort ?? 'rating']);
  const groups = [...Map.groupBy(safe, (match) => match.restaurant_id).values()];

  return {
    exact_match: topScore >= 0.98,
    total_restaurants: groups.length,
    hidden_unsafe_dishes: wanted.length - safe.length,
    restaurants: groups.slice(0, filters.limit ?? 5).map((group) => ({
      ...restaurantView(group[0].restaurant, group[0].travel),
      dishes: group.slice(0, DISHES_PER_RESTAURANT).map((match) => dishView(match, match.travel)),
    })),
  };
}

/** One restaurant's menu, with unsafe dishes removed and counted. */
export async function getMenu(user: User, restaurantId: string, extra: { diet?: Diet; exclude_allergens?: string[] } = {}) {
  const [restaurant] = await rows<Restaurant>(`SELECT ${RESTAURANT_COLUMNS} FROM restaurants WHERE id = $1`, [restaurantId]);
  if (!restaurant) throw new AppError('RESTAURANT_NOT_FOUND', `No restaurant with id ${restaurantId}`, 404);
  const dishes = await rows<Dish>('SELECT * FROM dishes WHERE restaurant_id = $1 ORDER BY rating DESC, id', [restaurantId]);

  const limits = tighten(user, { diet: extra.diet, allergens: extra.exclude_allergens });
  const safe = dishes.filter((dish) => violations(limits, dish).length === 0);
  const travel = travelMinutes(restaurant, user);
  return {
    ...restaurantView(restaurant, travel),
    hidden_unsafe_dishes: dishes.length - safe.length,
    dishes: safe.map((dish) => dishView(dish, travel)),
  };
}
