import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { addToCart, viewCart } from '@/lib/cart';
import { jsonBody, route } from '@/lib/http';
import { cartEditInput } from '@/lib/mcp/schemas';

export const GET = route(async (request) => Response.json(await viewCart(await requireUser(request))));

export const POST = route(async (request) => {
  const user = await requireUser(request);
  return Response.json(await addToCart(user, z.object(cartEditInput).parse(await jsonBody(request))));
});
