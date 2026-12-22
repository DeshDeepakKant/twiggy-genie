import { z } from 'zod';
import { hashPassword, USER_COLUMNS, verifyPassword } from './auth';
import { rows } from './db';
import { AppError } from './errors';
import { normaliseAllergens } from './guardrails';
import type { User } from './types';

/** "non-veg", "Vegetarian" and friends all map to the four diets we store. */
export const dietSchema = z.preprocess((value) => {
  if (typeof value !== 'string') return value;
  const key = value.toLowerCase().replace(/[^a-z]/g, '');
  return { vegetarian: 'veg', nonvegetarian: 'nonveg', eggitarian: 'eggetarian' }[key] ?? key;
}, z.enum(['veg', 'jain', 'eggetarian', 'nonveg']));

export const profileSchema = z.object({
  name: z.string().trim().min(1).max(80).default('Guest'),
  diet: dietSchema.default('nonveg'),
  allergens: z.array(z.string().max(40)).max(30).default([]),
  city: z.string().trim().min(1).max(60),
  address: z.string().trim().max(300).default(''),
  default_budget: z.number().int().positive().max(100_000).default(500),
});
export type Profile = z.infer<typeof profileSchema>;

export const credentialsSchema = z.object({
  email: z.email().max(200).transform((email) => email.toLowerCase()),
  password: z.string().min(8, 'Use at least 8 characters').max(200),
});

/** The user's map position: the middle of their city's restaurants, since we take no GPS fix. */
async function locateCity(city: string) {
  const [match] = await rows<{ city: string | null; lat: number; lng: number }>(
    'SELECT min(city) AS city, avg(lat) AS lat, avg(lng) AS lng FROM restaurants WHERE lower(city) = lower($1)',
    [city],
  );
  if (!match.city) {
    const cities = await listCities();
    throw new AppError('CITY_NOT_SERVED', `Twiggy does not deliver in ${city}. Cities: ${cities.join(', ')}`, 422);
  }
  return match;
}

export async function listCities(): Promise<string[]> {
  return (await rows<{ city: string }>('SELECT DISTINCT city FROM restaurants ORDER BY city')).map((r) => r.city);
}

export async function createUser(profile: Profile, credentials?: z.infer<typeof credentialsSchema>): Promise<User> {
  const place = await locateCity(profile.city);
  const passwordHash = credentials ? await hashPassword(credentials.password) : null;
  const [user] = await rows<User>(
    `INSERT INTO users AS u (email, password_hash, name, diet, allergens, default_budget, address, city, lat, lng)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) ON CONFLICT (email) DO NOTHING RETURNING ${USER_COLUMNS}`,
    [credentials?.email ?? null, passwordHash, profile.name, profile.diet, normaliseAllergens(profile.allergens),
      profile.default_budget, profile.address, place.city, place.lat, place.lng],
  );
  if (!user) throw new AppError('EMAIL_TAKEN', 'An account with this email already exists', 409);
  return user;
}

export async function updateProfile(user: User, profile: Profile): Promise<User> {
  const place = await locateCity(profile.city);
  const [updated] = await rows<User>(
    `UPDATE users AS u SET name = $2, diet = $3, allergens = $4, default_budget = $5, address = $6, city = $7, lat = $8, lng = $9
     WHERE id = $1 RETURNING ${USER_COLUMNS}`,
    [user.id, profile.name, profile.diet, normaliseAllergens(profile.allergens), profile.default_budget,
      profile.address, place.city, place.lat, place.lng],
  );
  return updated;
}

// Compared against when the email is unknown, so both failures take equally long.
const dummyHash = hashPassword('not a real password');

export async function logIn(email: string, password: string): Promise<User> {
  const [found] = await rows<User & { password_hash: string }>(
    `SELECT ${USER_COLUMNS}, u.password_hash FROM users u WHERE u.email = $1`,
    [email],
  );
  const ok = await verifyPassword(password, found?.password_hash ?? (await dummyHash));
  if (!found || !ok) throw new AppError('BAD_LOGIN', 'Wrong email or password', 401);
  const { password_hash: _, ...user } = found;
  return user;
}
