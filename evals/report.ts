import { VIOLATION, type Intent, type Outcome } from './judge';

/** US dollars per million tokens: DeepSeek's peak-hour price without the cache discount, so an upper bound. */
const PRICES: Record<string, { input: number; output: number }> = { 'deepseek-flash': { input: 0.3, output: 1.2 } };

const percentile = (values: number[], p: number) => values.toSorted((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * p))] ?? 0;
const average = (values: number[]) => values.reduce((a, b) => a + b, 0) / (values.length || 1);

export function report(model: string, results: { intent: Intent; outcome: Outcome | null; problems: string[] }[]): string {
  const outcomes = results.flatMap((r) => r.outcome ?? []);
  const passed = results.filter((r) => r.problems.length === 0).length;
  const violations = results.flatMap((r) => r.problems).filter((p) => p.startsWith(VIOLATION)).length;
  const turns = outcomes.flatMap((o) => o.turnMs);
  const price = PRICES[model];
  const cost = price && average(outcomes.map((o) => (o.inputTokens * price.input + o.outputTokens * price.output) / 1e6));
  const rows = [
    ['Task success', `${passed} of ${results.length} (${Math.round((passed / results.length) * 100)}%)`],
    ['Constraint violations', String(violations)],
    ['Tool calls per task', average(outcomes.map((o) => o.toolCalls)).toFixed(1)],
    ['Reply time, median and 95th percentile', `${(percentile(turns, 0.5) / 1000).toFixed(1)} s, ${(percentile(turns, 0.95) / 1000).toFixed(1)} s`],
    ['Tokens per task, in and out', `${Math.round(average(outcomes.map((o) => o.inputTokens)))}, ${Math.round(average(outcomes.map((o) => o.outputTokens)))}`],
    ['Cost per task, at most', cost === undefined ? 'no list price on file for this model' : `$${cost.toFixed(4)}`],
  ];
  const failures = results.filter((r) => r.problems.length).map((r) => `- #${r.intent.id} "${r.intent.text}" (${r.intent.profile.city}): ${r.problems.join('; ')}`);
  return [
    `Model \`${model}\`, ${new Date().toISOString().slice(0, 10)}, ${results.length} intents.`, '',
    '| Measure | Result |', '| --- | --- |', ...rows.map(([k, v]) => `| ${k} | ${v} |`), '',
    failures.length ? `Failures:\n\n${failures.join('\n')}` : 'No failures.', '',
  ].join('\n');
}
