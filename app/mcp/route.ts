import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { bearerToken, userFromToken } from '@/lib/auth';
import { buildMcpServer } from '@/lib/mcp/server';

/**
 * The remote MCP endpoint (Streamable HTTP). Stateless: each request builds a server for the
 * token's user, so any serverless instance can answer any request.
 */
export async function POST(request: Request): Promise<Response> {
  const token = bearerToken(request);
  const user = token ? await userFromToken(token) : null;
  if (!user) {
    return Response.json(
      { jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Missing, invalid or expired bearer token' } },
      { status: 401, headers: { 'WWW-Authenticate': 'Bearer realm="twiggy"' } },
    );
  }
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await buildMcpServer(user).connect(transport);
  return transport.handleRequest(request);
}

// No server-initiated stream and no session to delete in stateless mode.
const notAllowed = () => new Response(null, { status: 405, headers: { Allow: 'POST' } });
export { notAllowed as GET, notAllowed as DELETE };
