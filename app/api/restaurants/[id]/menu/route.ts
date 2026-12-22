import { requireUser } from '@/lib/auth';
import { getMenu } from '@/lib/catalogue';
import { route } from '@/lib/http';

export const GET = route(async (request, { params }: { params: Promise<{ id: string }> }) =>
  Response.json(await getMenu(await requireUser(request), (await params).id)));
