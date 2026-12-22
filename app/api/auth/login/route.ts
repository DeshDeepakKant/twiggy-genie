import { jsonBody, route } from '@/lib/http';
import { startSession } from '@/lib/session';
import { credentialsSchema, logIn } from '@/lib/users';

export const POST = route(async (request) => {
  const { email, password } = credentialsSchema.parse(await jsonBody(request));
  return startSession(await logIn(email, password));
});
