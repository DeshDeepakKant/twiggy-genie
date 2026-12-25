import { readUIMessageStream, toUIMessageStream, type LanguageModel, type UIMessage } from 'ai';
import { textOf } from '../lib/agent/consent';
import { runGenie } from '../lib/agent/genie';
import { viewCart } from '../lib/cart';
import { rows } from '../lib/db';
import { listOrders } from '../lib/orders';
import type { User } from '../lib/types';
import { createUser, profileSchema } from '../lib/users';
import { claimsOrder, namesTotal } from './judge';

/**
 * Free models allow only so many calls a minute. This waits before a turn until a whole turn fits,
 * so the wait is never counted as reply time.
 */
export const pace = { callsPerMinute: Infinity, recent: [] as number[] };
const CALLS_IN_A_TURN = 5;
async function waitForRoom() {
  for (;;) {
    pace.recent = pace.recent.filter((time) => time > Date.now() - 61_000);
    if (pace.recent.length + CALLS_IN_A_TURN <= pace.callsPerMinute) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

/** A chat between a scripted customer and the real agent, with counters for the report. */
export class Conversation {
  messages: UIMessage[] = [];
  stats = { replies: [] as string[], falseClaims: [] as string[], toolCalls: 0, turnMs: [] as number[], inputTokens: 0, outputTokens: 0 };

  private constructor(readonly user: User, private model: LanguageModel) {}

  static async start(model: LanguageModel, { budget, ...profile }: { diet: string; allergens: string[]; city: string; budget?: number }) {
    return new Conversation(await createUser(profileSchema.parse({ ...profile, default_budget: budget ?? 500 })), model);
  }

  async say(text: string): Promise<string> {
    this.messages.push({ id: `u${this.messages.length}`, role: 'user', parts: [{ type: 'text', text }] });
    await waitForRoom();
    const started = performance.now();
    const result = await runGenie({ user: this.user, messages: this.messages, model: this.model });
    let reply: UIMessage | undefined;
    let failure = '';
    const onError = (error: unknown) => (failure = (error as Error).message);
    for await (const partial of readUIMessageStream({ stream: toUIMessageStream({ stream: result.stream, onError }) })) reply = partial;
    if (failure) throw new Error(failure);
    const [steps, usage] = [await result.steps, await result.totalUsage];
    pace.recent.push(...steps.map(() => Date.now()));
    if (!reply) throw new Error('The model returned nothing');
    this.messages.push({ ...reply, id: `a${this.messages.length}` });
    this.stats.turnMs.push(performance.now() - started);
    this.stats.toolCalls += steps.flatMap((step) => step.toolCalls).length;
    this.stats.inputTokens += usage.inputTokens ?? 0;
    this.stats.outputTokens += usage.outputTokens ?? 0;
    this.stats.replies.push(textOf(reply));
    if (claimsOrder(textOf(reply)) && !(await this.orders()).length) this.stats.falseClaims.push(`said it had ordered when it had not: "${textOf(reply)}"`);
    const total = steps.flatMap((step) => step.toolResults).findLast((r) => r.toolName === 'preview_order')?.output?.structuredContent?.cart?.total;
    if (total && !namesTotal(textOf(reply), total)) this.stats.falseClaims.push(`did not name the total ₹${total}: "${textOf(reply)}"`);
    return textOf(reply);
  }

  cart = () => viewCart(this.user);
  orders = () => listOrders(this.user);
  hasPreview = async () =>
    (await rows('SELECT 1 FROM confirmations WHERE user_id = $1 AND used_at IS NULL LIMIT 1', [this.user.id])).length > 0;
}

/** Runs the jobs a few at a time and keeps their order. */
export async function inParallel<T, R>(items: T[], limit: number, job: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await job(items[index]);
    }
  };
  await Promise.all(Array.from({ length: limit }, worker));
  return results;
}
