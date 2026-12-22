import { rows } from './db';
import { AppError } from './errors';
import { etaMinutes, travelMinutes } from './eta';
import { tighten, violations, type Limits } from './guardrails';
import type { Diet, Dish, Restaurant, User } from './types';

const RESTAURANT_COLUMNS = 'id, name, city, area, cuisines, rating, lat, lng, is_open';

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

export interface DishView {
  dish_id: string;
  name: string;
  price: number;
  food_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  rating: number;
  eta_minutes: number;
}

export interface RestaurantView {
  restaurant_id: string;
  name: string;
  area: string;
  cuisines: string[];
  rating: number;
  is_open: boolean;
  distance_minutes: number;
  dishes: DishView[];
}

export function dishView(dish: Dish, travel: number): DishView {
  return {
    dish_id: dish.id,
    name: dish.name,
    price: dish.price,
    food_type: dish.food_type,
    jain_friendly: dish.jain,
    spice_level: dish.spice,
    allergens: dish.allergens,
    rating: dish.rating,
    eta_minutes: etaMinutes([dish.prep_minutes], travel),
  };
}

export async function getRestaurant(id: string): Promise<Restaurant> {
  const [restaurant] = await rows<Restaurant>(`SELECT ${RESTAURANT_COLUMNS} FROM restaurants WHERE id = $1`, [id]);
  if (!restaurant) throw new AppError('RESTAURANT_NOT_FOUND', `No restaurant with id ${id}`, 404);
  return restaurant;
}

/** Every word of the query must appear in the dish name, its cuisine or the restaurant name. */
function matchesText(query: string, dish: Dish, restaurant: Restaurant): boolean {
  const text = `${dish.name} ${dish.cuisine} ${restaurant.name} ${restaurant.cuisines.join(' ')}`.toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((word) => text.includes(word));
}

/**
 * Restaurants in the user's city that have at least one dish passing every filter, with those
 * dishes. Dishes the user must not eat are left out by the same rule the cart enforces.
 */
export async function searchRestaurants(user: User, filters: SearchFilters) {
  const limits = tighten(user, { diet: filters.diet, allergens: filters.exclude_allergens });
  const restaurants = await rows<Restaurant>(
    `SELECT ${RESTAURANT_COLUMNS} FROM restaurants
     WHERE lower(city) = lower($1) AND ($2 OR is_open) AND rating >= $3`,
    [user.city, filters.include_closed ?? false, filters.min_rating ?? 0],
  );
  const dishes = await rows<Dish>(
    `SELECT * FROM dishes WHERE restaurant_id = ANY($1) AND available
       AND price <= $2 AND spice BETWEEN $3 AND $4`,
    [restaurants.map((r) => r.id), filters.max_price ?? 1_000_000, filters.min_spice ?? 0, filters.max_spice ?? 100],
  );
  const menus = Map.groupBy(dishes, (dish) => dish.restaurant_id);
  const cuisine = filters.cuisine?.toLowerCase();
  let hidden = 0;

  const results: RestaurantView[] = [];
  for (const restaurant of restaurants) {
    const travel = travelMinutes(restaurant, user);
    const matching = (menus.get(restaurant.id) ?? []).filter((dish) => {
      if (filters.query && !matchesText(filters.query, dish, restaurant)) return false;
      if (cuisine && ![dish.cuisine, ...restaurant.cuisines].some((c) => c.toLowerCase().includes(cuisine))) return false;
      if (filters.max_eta_minutes && etaMinutes([dish.prep_minutes], travel) > filters.max_eta_minutes) return false;
      if (violations(limits, dish).length) {
        hidden++;
        return false;
      }
      return true;
    });
    if (!matching.length) continue;
    results.push({
      restaurant_id: restaurant.id,
      name: restaurant.name,
      area: restaurant.area,
      cuisines: restaurant.cuisines,
      rating: restaurant.rating,
      is_open: restaurant.is_open,
      distance_minutes: travel,
      dishes: sortDishes(matching.map((dish) => dishView(dish, travel)), filters.sort),
    });
  }

  const best = (r: RestaurantView) => r.dishes[0];
  results.sort((a, b) =>
    filters.sort === 'price' ? best(a).price - best(b).price
    : filters.sort === 'eta' ? best(a).eta_minutes - best(b).eta_minutes
    : b.rating - a.rating || best(b).rating - best(a).rating);

  return {
    total_restaurants: results.length,
    hidden_unsafe_dishes: hidden,
    restaurants: results.slice(0, filters.limit ?? 5).map((r) => ({ ...r, dishes: r.dishes.slice(0, 4) })),
  };
}

function sortDishes(dishes: DishView[], sort: SearchFilters['sort']): DishView[] {
  return dishes.sort((a, b) =>
    sort === 'price' ? a.price - b.price
    : sort === 'eta' ? a.eta_minutes - b.eta_minutes
    : b.rating - a.rating);
}

/** One restaurant's menu, with unsafe dishes removed and counted. */
export async function getMenu(user: User, restaurantId: string, extra: { diet?: Diet; exclude_allergens?: string[] } = {}) {
  const restaurant = await getRestaurant(restaurantId);
  const limits: Limits = tighten(user, { diet: extra.diet, allergens: extra.exclude_allergens });
  const dishes = await rows<Dish>('SELECT * FROM dishes WHERE restaurant_id = $1 AND available ORDER BY rating DESC', [restaurantId]);
  const travel = travelMinutes(restaurant, user);
  const safe = dishes.filter((dish) => violations(limits, dish).length === 0);
  return {
    restaurant_id: restaurant.id,
    name: restaurant.name,
    area: restaurant.area,
    rating: restaurant.rating,
    is_open: restaurant.is_open,
    hidden_unsafe_dishes: dishes.length - safe.length,
    dishes: safe.map((dish) => dishView(dish, travel)),
  };
}
