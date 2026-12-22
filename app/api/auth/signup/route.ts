import { jsonBody, route } from '@/lib/http';
import { startSession } from '@/lib/session';
import { createUser, credentialsSchema, profileSchema } from '@/lib/users';

export const POST = route(async (request) => {
  const body = await jsonBody(request);
  return startSession(await createUser(profileSchema.parse(body), credentialsSchema.parse(body)));
});
