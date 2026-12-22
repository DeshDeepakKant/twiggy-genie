import { requireUser } from '@/lib/auth';
import { route } from '@/lib/http';
import { previewOrder } from '@/lib/orders';

export const POST = route(async (request) => Response.json(await previewOrder(await requireUser(request))));
