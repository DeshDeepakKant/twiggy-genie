import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { userFromToken } from './auth';
import { SESSION_COOKIE } from './config';
import type { User } from './types';

/** For pages: the signed-in user, or a redirect to the login page. */
export async function pageUser(): Promise<User> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const user = token ? await userFromToken(token) : null;
  if (!user) redirect('/login');
  return user;
}
