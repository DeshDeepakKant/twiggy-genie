import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { SESSION_COOKIE, TOKEN_TTL_HOURS } from './config';
import { rows } from './db';
import { AppError } from './errors';
import type { User } from './types';

const scryptAsync = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await scryptAsync(password, salt, 64)).toString('hex')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt, hash] = stored.split(':').map((part) => Buffer.from(part, 'hex'));
  return timingSafeEqual(await scryptAsync(password, salt, 64), hash);
}

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

/** Returns the raw token once. Only its hash is stored. */
export async function issueToken(userId: string, kind: keyof typeof TOKEN_TTL_HOURS): Promise<string> {
  const token = `twg_${kind}_${randomBytes(32).toString('base64url')}`;
  await rows(
    `INSERT INTO tokens (token_hash, user_id, kind, expires_at) VALUES ($1, $2, $3, now() + make_interval(hours => $4))`,
    [sha256(token), userId, kind, TOKEN_TTL_HOURS[kind]],
  );
  return token;
}

export async function revokeToken(token: string): Promise<void> {
  await rows('DELETE FROM tokens WHERE token_hash = $1', [sha256(token)]);
}

export const USER_COLUMNS = 'u.id, u.email, u.name, u.diet, u.allergens, u.default_budget, u.address, u.city, u.lat, u.lng';

export async function userFromToken(token: string): Promise<User | null> {
  const [user] = await rows<User>(
    `SELECT ${USER_COLUMNS} FROM tokens t JOIN users u ON u.id = t.user_id
     WHERE t.token_hash = $1 AND t.expires_at > now()`,
    [sha256(token)],
  );
  return user ?? null;
}

export function bearerToken(request: Request): string | null {
  return request.headers.get('authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1] ?? null;
}

export function sessionToken(request: Request): string | null {
  const cookies = request.headers.get('cookie') ?? '';
  return cookies.match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([^;]+)`))?.[1] ?? null;
}

/** The signed-in user, from an API token or the browser's session cookie. */
export async function requireUser(request: Request): Promise<User> {
  const token = bearerToken(request) ?? sessionToken(request);
  const user = token ? await userFromToken(token) : null;
  if (!user) throw new AppError('UNAUTHENTICATED', 'Sign in or send a valid bearer token', 401);
  return user;
}
