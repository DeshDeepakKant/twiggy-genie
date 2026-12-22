import { requireUser } from '@/lib/auth';
import { route } from '@/lib/http';
import { cancelOrder } from '@/lib/orders';

export const POST = route(async (request, { params }: { params: Promise<{ id: string }> }) =>
  Response.json(await cancelOrder(await requireUser(request), (await params).id)));
