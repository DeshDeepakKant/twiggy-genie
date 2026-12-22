import { revokeToken, sessionToken } from '@/lib/auth';
import { route } from '@/lib/http';
import { endSession } from '@/lib/session';

export const POST = route(async (request) => {
  const token = sessionToken(request);
  if (token) await revokeToken(token);
  return endSession();
});
