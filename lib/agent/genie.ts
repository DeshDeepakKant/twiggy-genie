import { createMCPClient } from '@ai-sdk/mcp';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { convertToModelMessages, isStepCount, streamText, type LanguageModel, type ToolSet, type UIMessage } from 'ai';
import { openCuisines } from '../catalogue';
import { buildMcpServer } from '../mcp/server';
import type { User } from '../types';
import { readAnswer } from './consent';
import { limitToUse } from './limits';
import { usuals } from './memory';
import { systemPrompt } from './prompt';

const MAX_STEPS = 10;
const MAX_REPLY_TOKENS = 1000; // caps the cost of a runaway reply; normal ones are under 200
const HISTORY = 16;
const OUTDATED_YES = `

The user just said yes, but the cart changed or the preview expired after they saw it. NOTHING HAS BEEN ORDERED. Call preview_order now. Then say that nothing is ordered yet because the cart changed, name everything in it with the new total, and ask again.`;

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

type Execute = NonNullable<ToolSet[string]['execute']>;
const wrap = (tool: ToolSet[string], execute: (original: Execute) => Execute) => ({ ...tool, execute: execute(tool.execute!) }) as ToolSet[string];

interface Edit { dish_id: string; quantity?: number; mode?: 'add' | 'set'; start_new_cart?: boolean; max_total?: number }

/**
 * Three rules that depend on what the user said, so the MCP server cannot check them itself:
 * - place_order runs only for the preview they just agreed to.
 * - add_to_cart always carries the price limit they stated, even when the model leaves it out or raises it,
 *   and never one that the model took from their profile.
 * - One message adds a dish once. Models sometimes repeat a call, and the user would pay for two.
 */
function holdToUsersWords(tools: ToolSet, approvedId: string | null, limit: (fromModel?: number) => number | undefined): ToolSet {
  const added = new Map<string, unknown>(); // this message's adds and their results
  return {
    ...tools,
    place_order: wrap(tools.place_order, (original) => (input: { confirmation_id?: string }, options) => {
      if (approvedId && input.confirmation_id === approvedId) return original(input, options);
      const error = { code: 'WAITING_FOR_YES', message: 'Nothing was ordered. The user has not answered this preview yet. Show it and wait for their answer.' };
      return { isError: true, content: [{ type: 'text', text: JSON.stringify({ error }) }] };
    }),
    add_to_cart: wrap(tools.add_to_cart, (original) => async (input: Edit, options) => {
      const edit = { ...input, max_total: limit(input.max_total) };
      if (input.mode === 'set' || input.start_new_cart) added.clear(); // may take out what was added before
      if (input.mode === 'set') return original(edit, options);

      const key = `${input.quantity ?? 1} x ${input.dish_id}`;
      if (added.has(key)) return added.get(key);
      const result = original(edit, options);
      added.set(key, result);
      if (((await result) as { isError?: boolean }).isError) added.delete(key); // refused, so it may be tried again
      return result;
    }),
  };
}

/** One user message in, one streamed reply out, with as many tool calls as it needs. */
export async function runGenie(options: { user: User; messages: UIMessage[]; model: LanguageModel; abortSignal?: AbortSignal }) {
  const { user, messages, model, abortSignal } = options;
  // Decided before the model runs, so a preview made during this turn can never count as approved.
  const { approvedId, outdated } = await readAnswer(user, messages);
  const [{ tools: mcpTools, close }, usual, cuisines] = await Promise.all([connectTools(user), usuals(user), openCuisines(user.city)]);
  const tools = holdToUsersWords(mcpTools, approvedId, (fromModel) => limitToUse(messages, user.default_budget, fromModel));

  return streamText({
    model,
    instructions: systemPrompt(user, usual, cuisines) + (approvedId ? `\n\nThe user just said yes. Call place_order with confirmation_id "${approvedId}".` : '') + (outdated ? OUTDATED_YES : ''),
    messages: await convertToModelMessages(messages.slice(-HISTORY), { tools }),
    tools,
    activeTools: outdated ? Object.keys(tools).filter((name) => name !== 'place_order') : undefined,
    stopWhen: isStepCount(MAX_STEPS),
    temperature: 0.2,
    maxOutputTokens: MAX_REPLY_TOKENS,
    abortSignal,
    onEnd: close,
    onError: async ({ error }) => {
      // The message only: the full error object holds the whole conversation and the user's profile.
      console.error('Genie failed:', error instanceof Error ? error.message.slice(0, 200) : 'unknown error');
      await close();
    },
  });
}
