import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { searchRestaurants } from '@/lib/catalogue';
import { route } from '@/lib/http';
import { searchInput } from '@/lib/mcp/schemas';

const NUMBERS = ['max_price', 'min_rating', 'max_eta_minutes', 'min_spice', 'max_spice', 'limit'];

/** The same filters as the MCP tool, as query parameters: ?query=biryani&max_price=300&diet=veg */
export const GET = route(async (request) => {
  const user = await requireUser(request);
  const params: Record<string, unknown> = Object.fromEntries(new URL(request.url).searchParams);
  for (const key of NUMBERS) if (key in params) params[key] = Number(params[key]);
  if ('include_closed' in params) params.include_closed = params.include_closed === 'true';
  if (typeof params.exclude_allergens === 'string') params.exclude_allergens = params.exclude_allergens.split(',');
  return Response.json(await searchRestaurants(user, z.object(searchInput).parse(params)));
});
