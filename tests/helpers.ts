import type { UIMessage } from 'ai';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { POST as evalToken } from '@/app/api/eval/token/route';
import { GET as mcpGet, POST as mcpPost } from '@/app/mcp/route';

export async function newToken(profile: Record<string, unknown> = {}): Promise<string> {
  const response = await evalToken(new Request('http://test/api/eval/token', {
    method: 'POST',
    body: JSON.stringify({ diet: 'nonveg', allergens: [], city: 'Bengaluru', budget: 1000, ...profile }),
  }));
  return (await response.json()).token;
}

/** The official MCP client over the real HTTP handler, minus the network socket. */
export async function connect(token: string) {
  const client = new Client({ name: 'tests', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL('http://test/mcp'), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
    fetch: async (url, init) => (init?.method === 'POST' ? mcpPost(new Request(url, init)) : mcpGet()),
  }));
  /** Calls a tool and returns its JSON, or { error } when the tool refused. */
  const call = async (name: string, args: Record<string, unknown> = {}): Promise<any> => {
    const result: any = await client.callTool({ name, arguments: args });
    return result.structuredContent ?? JSON.parse(result.content[0].text);
  };
  return { client, call };
}

export const session = async (profile: Record<string, unknown> = {}) => connect(await newToken(profile));

/** A chat where the user answers Genie, whose last message showed this preview, if any. */
export const chat = (answer: string, confirmation_id?: string): UIMessage[] => [
  ...(confirmation_id ? [{ id: '1', role: 'assistant' as const, parts: [{
    type: 'dynamic-tool' as const, toolName: 'preview_order', toolCallId: 'p', state: 'output-available' as const, input: {}, output: { structuredContent: { confirmation_id } },
  }] }] : []),
  { id: '2', role: 'user', parts: [{ type: 'text', text: answer }] },
];
