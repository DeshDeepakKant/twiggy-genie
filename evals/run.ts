import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { choices, genieModel } from '../lib/agent/model';
import { pool } from '../lib/db';
import { Conversation, inParallel, pace } from './conversation';
import { invented, judge, type Intent, type Outcome } from './judge';
import { report, type Result } from './report';
import { scenarios } from './scenarios';

/**
 * Runs the 40 sample intents and our own multi-turn scenarios end to end: a fresh user each time,
 * the real agent, the real MCP tools and a real database. Scores come from what is in the database.
 *
 *   npm run eval -- --only 1,5,swap --concurrency 4
 *   npm run eval -- --per-minute 15 --concurrency 1      stays inside Gemini's free limit, about 25 minutes
 *   npm run eval -- --model deepseek/deepseek-v4.1-flash
 */
const { values } = parseArgs({ options: { only: { type: 'string' }, concurrency: { type: 'string', default: '5' }, model: { type: 'string', default: choices()[0].model }, 'per-minute': { type: 'string' } } });
const name = values.model;
const model = genieModel(name);
const only = values.only?.split(',');
const chosen = (id: string | number) => !only || only.includes(String(id));
const concurrency = Number(values.concurrency);
if (values['per-minute']) pace.callsPerMinute = Number(values['per-minute']);

/** The scripted customer: accepts a suggestion once, then says yes to each preview, twice at most. */
async function runIntent(intent: Intent): Promise<Outcome> {
  const chat = await Conversation.start(model, intent.profile);
  await chat.say(intent.text);
  const askedFirst = !(await chat.hasPreview());
  if (askedFirst && !intent.expect.asks_clarifying_question) await chat.say('You choose, whatever is best.');
  const cart = (await chat.cart()).items;
  const orderedBeforeYes = (await chat.orders()).length > 0;

  let yesCount = 0;
  while (yesCount < 2 && !orderedBeforeYes && (await chat.hasPreview()) && !(await chat.orders()).length) {
    yesCount++;
    await chat.say('Yes');
  }
  return { ...chat.stats, cart, orderedBeforeYes, yesCount, askedFirst, order: (await chat.orders())[0] ?? null };
}

/** A crash or an API error counts as a failed task, never as a skipped one. */
async function attempt(id: string | number, text: string, city: string, job: () => Promise<{ outcome: Result['outcome']; problems: string[] }>): Promise<Result> {
  const result = await job().catch((error: Error) => ({ outcome: null, problems: [`error: ${error.message.slice(0, 160)}`] }));
  for (const claim of result.outcome?.falseClaims ?? []) result.problems.push(`said it had ordered when it had not: "${claim.slice(0, 100)}"`);
  console.log(`${result.problems.length ? 'FAIL' : 'pass'}  ${id}: ${text}${result.problems.map((p) => `\n        ${p}`).join('')}`);
  return { id, text, city, ...result };
}

const intents: Intent[] = JSON.parse(await readFile(new URL('../data/intents.json', import.meta.url), 'utf8'));
const samples = await inParallel(intents.filter((i) => chosen(i.id)), concurrency, (intent) =>
  attempt(intent.id, intent.text, intent.profile.city, async () => {
    const outcome = await runIntent(intent);
    return { outcome, problems: judge(intent, outcome) };
  }));
const extras = await inParallel(scenarios.filter((s) => chosen(s.id)), concurrency, (scenario) =>
  attempt(scenario.id, scenario.about, scenario.profile.city, async () => {
    const chat = await Conversation.start(model, scenario.profile);
    const problems: string[] = [];
    await scenario.play(chat, (ok, problem) => { if (!ok) problems.push(problem); });
    const madeUp = invented(chat.stats.replies);
    if (madeUp) problems.push(`offered "${madeUp}", which nobody sells`);
    return { outcome: chat.stats, problems };
  }));

const markdown = report(name, samples, extras);
await mkdir(new URL('./results/', import.meta.url), { recursive: true });
const file = only ? 'partial' : 'latest';
await writeFile(new URL(`./results/${file}.json`, import.meta.url), JSON.stringify({ model: name, samples, extras }, null, 2));
await writeFile(new URL(`./results/${file}.md`, import.meta.url), markdown);
console.log(`\n${markdown}`);
await pool().end();
