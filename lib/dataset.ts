import { readFile } from 'node:fs/promises';
import { z } from 'zod';

const restaurant = z.object({
  id: z.string(), name: z.string(), city: z.string(), cuisine: z.string(), description: z.string(), lat: z.number(), lng: z.number(),
  rating: z.number(), open_hours: z.string(), is_open: z.boolean(), price_band: z.number(),
});
const dish = z.object({
  id: z.string(), restaurant_id: z.string(), name: z.string(), veg_type: z.enum(['veg', 'egg', 'nonveg']), jain_friendly: z.boolean(),
  spice_level: z.number(), allergens: z.array(z.string()), price: z.number(), prep_minutes: z.number(), rating: z.number(),
});

const read = async (file: string) => JSON.parse(await readFile(new URL(`../data/${file}`, import.meta.url), 'utf8'));

/** The contest dataset, checked field by field, with one gap in its labels filled. */
export async function loadDataset() {
  const restaurants = z.array(restaurant).parse(await read('restaurants.json'));
  const dishes = z.array(dish).parse(await read('dishes.json')).map((d) => ({
    ...d,
    // All 93 "Fish Fry" dishes list no allergens, which would be unsafe for someone allergic to fish.
    allergens: /\bfish\b/i.test(d.name) ? [...new Set([...d.allergens, 'fish'])] : d.allergens,
  }));
  return { restaurants, dishes };
}
