import { addAsGuest, groupView, guestAddSchema, guestRulesSchema } from '@/lib/group';
import { jsonBody, route } from '@/lib/http';

type Context = { params: Promise<{ code: string }> };

// No sign-in: whoever has the link may look at this one cart and add to it.
export const GET = route(async (request, { params }: Context) => {
  const query = new URL(request.url).searchParams;
  const rules = guestRulesSchema.parse({ diet: query.get('diet') ?? undefined, allergens: query.getAll('allergens') });
  return Response.json(await groupView((await params).code, rules));
});

export const POST = route(async (request, { params }: Context) =>
  Response.json(await addAsGuest((await params).code, guestAddSchema.parse(await jsonBody(request)))));
