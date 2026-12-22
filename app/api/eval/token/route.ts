import { z } from 'zod';
import { issueToken } from '@/lib/auth';
import { jsonBody, route } from '@/lib/http';
import { createUser, dietSchema, profileSchema } from '@/lib/users';

const input = z.object({
  diet: dietSchema.default('nonveg'),
  allergens: z.array(z.string().max(40)).max(30).default([]),
  city: z.string(),
  budget: z.number().positive().default(500),
});

/** Required by the contest's tests: a fresh user with this profile, and a 24-hour token for it. */
export const POST = route(async (request) => {
  const { budget, ...profile } = input.parse(await jsonBody(request));
  const user = await createUser(profileSchema.parse({ ...profile, name: 'Eval user', default_budget: Math.round(budget) }));
  return Response.json({ token: await issueToken(user.id, 'eval') });
});
