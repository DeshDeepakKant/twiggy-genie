import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { readUIMessageStream, toUIMessageStream, type UIMessage } from 'ai';
import { genieModel } from '../lib/agent/model';
import { runGenie, textOf } from '../lib/agent/genie';
import { viewCart } from '../lib/cart';
import { pool, rows } from '../lib/db';
import { listOrders } from '../lib/orders';
import type { User } from '../lib/types';
import { createUser, profileSchema } from '../lib/users';
import { judge, type Intent, type Outcome } from './judge';
import { report } from './report';

/**
 * Runs the sample intents end to end: a fresh user, the real agent, the real MCP tools and a real
 * database. A scripted customer answers, and judge.ts scores what ended up in the database.
 *
 *   npm run eval -- --ids 1,5,20 --concurrency 2
 */
const { values } = parseArgs({ options: { ids: { type: 'string' }, concurrency: { type: 'string', default: '2' } } });
const { model, name } = genieModel();

async function converse(intent: Intent): Promise<Outcome> {
  const { budget, ...profile } = intent.profile;
  const user: User = await createUser(profileSchema.parse({ ...profile, default_budget: budget ?? 500 }));
  const messages: UIMessage[] = [];
  const outcome: Outcome = { replies: [], toolCalls: 0, turnMs: [], inputTokens: 0, outputTokens: 0, cart: [], order: null, orderedBeforeYes: false, yesCount: 0, askedFirst: false };

  const say = async (text: string) => {
    messages.push({ id: `u${messages.length}`, role: 'user', parts: [{ type: 'text', text }] });
    const started = performance.now();
    const result = await runGenie({ user, messages, model });
    let reply: UIMessage | undefined;
    for await (const partial of readUIMessageStream({ stream: toUIMessageStream({ stream: result.stream }) })) reply = partial;
    const [steps, usage] = [await result.steps, await result.totalUsage];
    if (!reply) throw new Error('The model returned nothing');
    messages.push({ ...reply, id: `a${messages.length}` });
    outcome.turnMs.push(performance.now() - started);
    outcome.toolCalls += steps.flatMap((step) => step.toolCalls).length;
    outcome.inputTokens += usage.inputTokens ?? 0;
    outcome.outputTokens += usage.outputTokens ?? 0;
    outcome.replies.push(textOf(reply));
  };
  const hasPreview = async () => (await rows('SELECT 1 FROM confirmations WHERE user_id = $1 AND used_at IS NULL LIMIT 1', [user.id])).length > 0;
  const order = async () => (await listOrders(user))[0] ?? null;

  await say(intent.text);
  outcome.askedFirst = !(await hasPreview());
  if (outcome.askedFirst && !intent.expect.asks_clarifying_question) await say('You choose, whatever is best.');
  outcome.cart = (await viewCart(user)).items;
  outcome.orderedBeforeYes = (await order()) !== null;

  while (outcome.yesCount < 2 && !outcome.orderedBeforeYes && (await hasPreview()) && !(await order())) {
    outcome.yesCount++;
    await say('Yes');
  }
  outcome.order = await order();
  return outcome;
}

const intents: Intent[] = JSON.parse(await readFile(new URL('../data/intents.json', import.meta.url), 'utf8'));
const wanted = values.ids?.split(',').map(Number);
const queue = intents.filter((intent) => !wanted || wanted.includes(intent.id));
const results: { intent: Intent; outcome: Outcome | null; problems: string[] }[] = [];

async function worker() {
  for (let intent = queue.shift(); intent; intent = queue.shift()) {
    try {
      const outcome = await converse(intent);
      results.push({ intent, outcome, problems: judge(intent, outcome) });
    } catch (error) {
      // A crash or an API error is a failed task, never a skipped one.
      results.push({ intent, outcome: null, problems: [`error: ${(error as Error).message.slice(0, 160)}`] });
    }
    const { problems } = results.at(-1)!;
    console.log(`${problems.length ? 'FAIL' : 'pass'}  #${intent.id} ${intent.text}${problems.map((p) => `\n        ${p}`).join('')}`);
  }
}
await Promise.all(Array.from({ length: Number(values.concurrency) }, worker));
results.sort((a, b) => a.intent.id - b.intent.id);

const markdown = report(name, results);
await mkdir(new URL('./results/', import.meta.url), { recursive: true });
const file = wanted ? 'partial' : 'latest';
await writeFile(new URL(`./results/${file}.json`, import.meta.url), JSON.stringify({ model: name, results }, null, 2));
await writeFile(new URL(`./results/${file}.md`, import.meta.url), markdown);
console.log(`\n${markdown}`);
await pool().end();
