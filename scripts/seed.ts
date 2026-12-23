import { pool, tx } from '../lib/db';
import { loadDataset } from '../lib/dataset';
import { createUser, credentialsSchema, profileSchema } from '../lib/users';

/** Safe to run again: rows are updated in place, so carts and past orders keep working. */
const { restaurants, dishes } = await loadDataset();
await tx(async (db) => {
  await db.query(
    `INSERT INTO restaurants (id, name, city, cuisine, rating, lat, lng, is_open, open_hours, price_band, description)
     SELECT id, name, city, cuisine, rating, lat, lng, is_open, open_hours, price_band, description
     FROM jsonb_populate_recordset(NULL::restaurants, $1)
     ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, city = EXCLUDED.city, cuisine = EXCLUDED.cuisine, rating = EXCLUDED.rating,
       lat = EXCLUDED.lat, lng = EXCLUDED.lng, is_open = EXCLUDED.is_open, open_hours = EXCLUDED.open_hours,
       price_band = EXCLUDED.price_band, description = EXCLUDED.description`,
    [JSON.stringify(restaurants)],
  );
  await db.query(
    `INSERT INTO dishes (id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens, price, prep_minutes, rating)
     SELECT id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens, price, prep_minutes, rating
     FROM jsonb_populate_recordset(NULL::dishes, $1)
     ON CONFLICT (id) DO UPDATE SET restaurant_id = EXCLUDED.restaurant_id, name = EXCLUDED.name, veg_type = EXCLUDED.veg_type,
       jain_friendly = EXCLUDED.jain_friendly, spice_level = EXCLUDED.spice_level, allergens = EXCLUDED.allergens,
       price = EXCLUDED.price, prep_minutes = EXCLUDED.prep_minutes, rating = EXCLUDED.rating`,
    [JSON.stringify(dishes)],
  );
});
console.log(`Loaded ${restaurants.length} restaurants and ${dishes.length} dishes`);

// The test logins listed in the README.
const demo = [
  { email: 'veg@twiggy.example', name: 'Asha', diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', address: '12 Church Street' },
  { email: 'nonveg@twiggy.example', name: 'Kabir', diet: 'nonveg', allergens: [], city: 'Mumbai', address: '4 Hill Road, Bandra' },
];
for (const person of demo) {
  const credentials = credentialsSchema.parse({ email: person.email, password: 'twiggy-demo' });
  await createUser(profileSchema.parse(person), credentials).then(
    () => console.log(`Created ${person.email}`),
    (error) => { if (error.code !== 'EMAIL_TAKEN') throw error; },
  );
}
await pool().end();
