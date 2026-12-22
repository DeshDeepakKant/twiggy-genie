import { requireUser } from '@/lib/auth';
import { route } from '@/lib/http';
import { trackOrder } from '@/lib/orders';

export const GET = route(async (request, { params }: { params: Promise<{ id: string }> }) =>
  Response.json(await trackOrder(await requireUser(request), (await params).id)));
