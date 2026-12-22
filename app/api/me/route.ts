import { requireUser } from '@/lib/auth';
import { jsonBody, route } from '@/lib/http';
import { profileSchema, updateProfile } from '@/lib/users';

export const GET = route(async (request) => Response.json({ user: await requireUser(request) }));

export const PUT = route(async (request) => {
  const user = await requireUser(request);
  return Response.json({ user: await updateProfile(user, profileSchema.parse(await jsonBody(request))) });
});
