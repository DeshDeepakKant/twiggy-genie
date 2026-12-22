import { issueToken } from './auth';
import { SESSION_COOKIE, TOKEN_TTL_HOURS } from './config';
import type { User } from './types';

const cookie = (value: string, maxAge: number) =>
  `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`;

export async function startSession(user: User): Promise<Response> {
  const token = await issueToken(user.id, 'session');
  return Response.json({ user }, { headers: { 'Set-Cookie': cookie(token, TOKEN_TTL_HOURS.session * 3600) } });
}

export const endSession = () => new Response(null, { status: 204, headers: { 'Set-Cookie': cookie('', 0) } });
