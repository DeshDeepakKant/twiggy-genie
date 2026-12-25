import { rows } from './db';
import { AppError } from './errors';
import { etaMinutes, travelMinutes } from './eta';
import { tighten, violations, type Limits } from './guardrails';
import type { Diet, Dish, Restaurant, User } from './types';

// The description is left out on purpose: some contain instructions aimed at AI agents.
const RESTAURANT_COLUMNS = 'id, name, city, cuisine, rating, lat, lng, is_open, open_hours';
const DISHES_PER_RESTAURANT = 4;
/** The lowest score that still means every word matched. See textScore. */
const FULL_MATCH = 0.98;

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

const SPICY = /\b(spicy|teekha|tikha)\b/i;
const SWEET = /^\s*(sweets?|meetha|mithai)\s*$/i;
const NOT_DISH_NAMES = /\b(spicy|teekha|tikha|mild|light|halka|not|less|kam|something|anything|kuch|food|khana|dish|dishes)\b/gi;

/**
 * Assistants sometimes search for "something spicy" as if it were a dish. No menu name contains
 * these words, so they would find nothing. They are taken out, and "spicy" becomes a filter.
 * "Something sweet" becomes desserts, or it would find whatever "Sweet Corner" sells.
 */
function readTastes(filters: SearchFilters): SearchFilters {
  const query = filters.query ?? '';
  const wantsSpicy = SPICY.test(query) && !/\b(not|less|kam)\b/i.test(query);
  return { ...filters, query: query.replace(NOT_DISH_NAMES, ' ').replace(SWEET, 'desserts'), min_spice: filters.min_spice ?? (wantsSpicy ? 3 : undefined) };
}

/** Every word that names food on some menu, in any city. */
async function foodWords(): Promise<Set<string>> {
  const found = await rows<{ name: string }>('SELECT name FROM dishes UNION SELECT cuisine FROM restaurants');
  return new Set(found.flatMap((row) => wordsOf(row.name)));
}

/**
 * How well a dish answers the query, from 0 to 1. Many restaurants are named after food they do
 * not sell: one "Dosa Junction" makes only desserts. So a restaurant's name counts only when the
 * query has a word from it that is not food. "Dosa Junction" finds the place, "dosa" finds dosas.
 */
function textScore(wanted: string[], food: Set<string>, dish: Dish, restaurant: Restaurant): number {
  if (!wanted.length) return 1;
  const share = (text: string) => {
    const words = new Set(wordsOf(text));
    return wanted.filter((word) => words.has(word)).length / wanted.length;
  };
  const byFood = share(`${dish.name} ${restaurant.cuisine}`);
  const placeWords = wordsOf(restaurant.name).filter((word) => !food.has(word));
  if (!wanted.some((word) => placeWords.includes(word))) return byFood;
  return Math.max(
    byFood,
    0.99 * share(restaurant.name),
    0.98 * share(`${dish.name} ${restaurant.name}`),
  );
}

/** Splits dishes into what this user may eat and why the rest is held back, so nobody says "not sold". */
function keepSafe<T extends Dish>(limits: Limits, dishes: T[]) {
  const safe: T[] = [];
  const reasons = new Set<string>();
  for (const dish of dishes) {
    const found = violations(limits, dish);
    if (!found.length) safe.push(dish);
    for (const { reason } of found) reasons.add(reason);
  }
  return { safe, hidden: { hidden_unsafe_dishes: dishes.length - safe.length, hidden_because: [...reasons] } };
}

const ORDER: Record<NonNullable<SearchFilters['sort']>, (a: Match, b: Match) => number> = {
  price: (a, b) => a.price - b.price,
  eta: (a, b) => a.eta - b.eta,
  rating: (a, b) => b.restaurant.rating - a.restaurant.rating || b.rating - a.rating,
};

/**
 * Dishes in the user's city that pass every filter, best first, grouped by restaurant. Unsafe
 * dishes are left out by the same rule the cart enforces. If that leaves nothing, "alternatives"
 * holds the closest dishes within the same price, time and spice limits, so an agent has
 * something real to suggest. "outside_limits" tells it when the dish is sold, but costs more or
 * takes longer than asked.
 */
export async function searchRestaurants(user: User, request: SearchFilters) {
  const filters = readTastes(request);
  const limits = tighten(user, { diet: filters.diet, allergens: filters.exclude_allergens });
  const restaurants = await rows<Restaurant>(
    `SELECT ${RESTAURANT_COLUMNS} FROM restaurants WHERE lower(city) = lower($1) AND ($2 OR is_open) AND rating >= $3`,
    [user.city, filters.include_closed ?? false, filters.min_rating ?? 0],
  );
  const [dishes, food] = await Promise.all([
    rows<Dish>('SELECT * FROM dishes WHERE restaurant_id = ANY($1)', [restaurants.map((r) => r.id)]),
    foodWords(),
  ]);

  const words = wordsOf(filters.query ?? '');
  const byId = new Map(restaurants.map((r) => [r.id, { restaurant: r, travel: travelMinutes(r, user) }]));
  const all = dishes.map((dish): Match => {
    const { restaurant, travel } = byId.get(dish.restaurant_id)!;
    return { ...dish, restaurant, travel, eta: etaMinutes([dish.prep_minutes], travel), score: textScore(words, food, dish, restaurant) };
  });
  const isWithinLimits = (match: Match) =>
    match.price <= (filters.max_price ?? Infinity) && match.eta <= (filters.max_eta_minutes ?? Infinity) &&
    match.spice_level >= (filters.min_spice ?? 0) && match.spice_level <= (filters.max_spice ?? 5);
  const isAskedFor = (match: Match) => match.score > 0 && (!filters.cuisine || match.restaurant.cuisine === filters.cuisine);
  const withinLimits = all.filter(isWithinLimits);

  // Full matches only, or the closest ones when nothing matches every word.
  const candidates = withinLimits.filter(isAskedFor);
  const topScore = Math.max(0, ...candidates.map((match) => match.score));
  const wanted = candidates.filter((match) => match.score === topScore);
  const { safe, hidden } = keepSafe(limits, wanted);
  const best = ORDER[filters.sort ?? 'rating'];
  const found = topScore >= FULL_MATCH && safe.length > 0;
  const beyond = found ? [] : keepSafe(limits, all.filter((match) => isAskedFor(match) && match.score >= FULL_MATCH && !isWithinLimits(match))).safe;
  const groups = [...Map.groupBy(safe.sort(best), (match) => match.restaurant_id).values()];

  return {
    exact_match: topScore >= FULL_MATCH,
    total_restaurants: groups.length,
    ...hidden,
    restaurants: groups.slice(0, filters.limit ?? 5).map((group) => ({
      ...restaurantView(group[0].restaurant, group[0].travel),
      dishes: group.slice(0, DISHES_PER_RESTAURANT).map((match) => dishView(match, match.travel)),
    })),
    outside_limits: closestBeyond(beyond, filters.max_price ? ORDER.price : ORDER.eta),
    alternatives: safe.length ? [] : alternatives(keepSafe(limits, withinLimits).safe, [...wanted, ...beyond], best),
  };
}

/** Has no dish_id on purpose, so an agent can mention this dish but cannot order it by mistake. */
function closestBeyond(beyond: Match[], order: (a: Match, b: Match) => number) {
  const [match] = beyond.sort(order);
  return match ? { name: match.name, restaurant_name: match.restaurant.name, price: match.price, eta_minutes: match.eta, spice_level: match.spice_level } : null;
}

/** "Kadai Paneer (Large)" and "Kadai Paneer (Combo)" are the same dish. */
export const withoutSize = (name: string) => name.replace(/ \((Regular|Large|Combo|Special)\)$/, '');

/** Up to three different dishes: most words in common first, then the same cuisine, then the usual order. */
function alternatives(safe: Match[], wanted: Match[], best: (a: Match, b: Match) => number) {
  const cuisines = new Set(wanted.map((match) => match.restaurant.cuisine));
  const sameCuisine = (match: Match) => Number(cuisines.has(match.restaurant.cuisine));
  const ranked = safe.sort((a, b) => b.score - a.score || sameCuisine(b) - sameCuisine(a) || best(a, b));
  const byDish = Map.groupBy(ranked, (match) => withoutSize(match.name)); // one size of each
  return [...byDish.values()].slice(0, 3).map(([match]) => ({
    ...dishView(match, match.travel),
    restaurant_id: match.restaurant.id,
    restaurant_name: match.restaurant.name,
    cuisine: match.restaurant.cuisine,
  }));
}

/** One restaurant's menu, with unsafe dishes removed and counted. */
export async function getMenu(user: User, restaurantId: string, extra: { diet?: Diet; exclude_allergens?: string[] } = {}) {
  const [restaurant] = await rows<Restaurant>(`SELECT ${RESTAURANT_COLUMNS} FROM restaurants WHERE id = $1`, [restaurantId]);
  if (!restaurant) throw new AppError('RESTAURANT_NOT_FOUND', `No restaurant with id ${restaurantId}`, 404);
  const dishes = await rows<Dish>('SELECT * FROM dishes WHERE restaurant_id = $1 ORDER BY rating DESC, id', [restaurantId]);

  const limits = tighten(user, { diet: extra.diet, allergens: extra.exclude_allergens });
  const { safe, hidden } = keepSafe(limits, dishes);
  const travel = travelMinutes(restaurant, user);
  return {
    ...restaurantView(restaurant, travel),
    ...hidden,
    dishes: safe.map((dish) => dishView(dish, travel)),
  };
}

/** Tells Genie what it can honestly offer in a city. */
export async function openCuisines(city: string): Promise<string[]> {
  const found = await rows<{ cuisine: string }>('SELECT DISTINCT cuisine FROM restaurants WHERE lower(city) = lower($1) AND is_open ORDER BY cuisine', [city]);
  return found.map((r) => r.cuisine);
}
