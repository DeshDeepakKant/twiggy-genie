import { issueToken, requireUser } from '@/lib/auth';
import { route } from '@/lib/http';

/** A 60-day token for connecting Claude, Cursor or another MCP client. Shown once. */
export const POST = route(async (request) => {
  const user = await requireUser(request);
  return Response.json({ token: await issueToken(user.id, 'mcp') });
});
