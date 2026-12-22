import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { jsonBody, route } from '@/lib/http';
import { placeInput } from '@/lib/mcp/schemas';
import { listOrders, placeOrder } from '@/lib/orders';

export const GET = route(async (request) => Response.json({ orders: await listOrders(await requireUser(request)) }));

export const POST = route(async (request) => {
  const user = await requireUser(request);
  const { confirmation_id } = z.object(placeInput).parse(await jsonBody(request));
  return Response.json(await placeOrder(user, confirmation_id));
});
