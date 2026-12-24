import { requireUser } from '@/lib/auth';
import { closeGroup, openGroup } from '@/lib/group';
import { route } from '@/lib/http';

export const POST = route(async (request) => Response.json({ code: await openGroup(await requireUser(request)) }));

export const DELETE = route(async (request) => {
  await closeGroup(await requireUser(request));
  return new Response(null, { status: 204 });
});
