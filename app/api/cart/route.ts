import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { addToCart, viewCart, type CartView } from '@/lib/cart';
import { groupOf } from '@/lib/group';
import { jsonBody, route } from '@/lib/http';
import { cartEditInput } from '@/lib/mcp/schemas';
import type { User } from '@/lib/types';

const withGroup = async (user: User, cart: CartView) => ({ ...cart, group: await groupOf(user) });
export type WebCart = Awaited<ReturnType<typeof withGroup>>;

export const GET = route(async (request) => {
  const user = await requireUser(request);
  return Response.json(await withGroup(user, await viewCart(user)));
});

export const POST = route(async (request) => {
  const user = await requireUser(request);
  const cart = await addToCart(user, z.object(cartEditInput).parse(await jsonBody(request)));
  return Response.json(await withGroup(user, cart));
});
