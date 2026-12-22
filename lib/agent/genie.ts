import { createMCPClient } from '@ai-sdk/mcp';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { convertToModelMessages, isStepCount, streamText, type LanguageModel, type ToolSet, type UIMessage } from 'ai';
import { buildMcpServer } from '../mcp/server';
import type { User } from '../types';
import { approvedConfirmation } from './consent';
import { usuals } from './memory';
import { systemPrompt } from './prompt';

const MAX_STEPS = 10;
const HISTORY = 16;

export const textOf = (message?: UIMessage) =>
  message?.parts.map((part) => (part.type === 'text' ? part.text : '')).join(' ').trim() ?? '';

/**
 * Genie is an MCP client of the same server that external assistants use. The two ends are
 * joined in memory, which skips a network hop but keeps the protocol, schemas and checks.
 */
async function connectTools(user: User) {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const server = buildMcpServer(user);
  await server.connect(serverSide);
  const client = await createMCPClient({ transport: clientSide, protocolVersionDiscovery: false });
  return { tools: (await client.tools()) as ToolSet, close: () => client.close() };
}

/** Lets place_order through only for the confirmation the user has just said yes to. */
function requireConsent(tools: ToolSet, approvedId: string | null): ToolSet {
  const original = tools.place_order.execute!;
  return {
    ...tools,
    place_order: {
      ...tools.place_order,
      execute: async (input: { confirmation_id?: string }, options: Parameters<typeof original>[1]) => {
        if (!approvedId || input.confirmation_id !== approvedId) {
          const error = { code: 'WAITING_FOR_YES', message: 'The user has not said yes to this preview yet. Show it and wait for their answer.' };
          return { isError: true, content: [{ type: 'text', text: JSON.stringify({ error }) }] };
        }
        return original(input as never, options);
      },
    } as ToolSet[string],
  };
}

/** One user message in, one streamed reply out, with as many tool calls as it needs. */
export async function runGenie(options: { user: User; messages: UIMessage[]; model: LanguageModel; abortSignal?: AbortSignal }) {
  const { user, messages, model, abortSignal } = options;
  // Decided before the model runs, so a preview made during this turn can never count as approved.
  const approvedId = await approvedConfirmation(user, textOf(messages.findLast((m) => m.role === 'user')));
  const [{ tools: mcpTools, close }, usual] = await Promise.all([connectTools(user), usuals(user)]);
  const tools = requireConsent(mcpTools, approvedId);

  return streamText({
    model,
    instructions: systemPrompt(user, usual) + (approvedId ? `\n\nThe user just said yes. Call place_order with confirmation_id "${approvedId}".` : ''),
    messages: await convertToModelMessages(messages.slice(-HISTORY), { tools }),
    tools,
    stopWhen: isStepCount(MAX_STEPS),
    temperature: 0.2,
    abortSignal,
    onEnd: close,
    onError: async ({ error }) => {
      console.error(error);
      await close();
    },
  });
}
