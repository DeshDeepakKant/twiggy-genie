import { MAX_PRICE } from '../lib/agent/model';
import { VIOLATION } from './judge';

export interface Result {
  id: string | number;
  text: string;
  city: string;
  outcome: { toolCalls: number; turnMs: number[]; inputTokens: number; outputTokens: number } | null;
  problems: string[];
}

/** US dollars per million tokens, as upper bounds: our cap on OpenRouter, and DeepSeek's own peak price. */
const PRICES: Record<string, { prompt: number; completion: number }> = { 'deepseek/deepseek-v4.1-flash': MAX_PRICE, 'deepseek-flash': { prompt: 0.3, completion: 1.2 } };

const percentile = (values: number[], p: number) => values.toSorted((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * p))] ?? 0;
const average = (values: number[]) => values.reduce((a, b) => a + b, 0) / (values.length || 1);
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

function column(model: string, results: Result[]): string[] {
  const outcomes = results.flatMap((r) => r.outcome ?? []);
  const passed = results.filter((r) => !r.problems.length).length;
  const turns = outcomes.flatMap((o) => o.turnMs);
  const price = PRICES[model];
  const cost = price && average(outcomes.map((o) => (o.inputTokens * price.prompt + o.outputTokens * price.completion) / 1e6));
  return [
    `${passed} of ${results.length}`,
    String(results.flatMap((r) => r.problems).filter((p) => p.startsWith(VIOLATION)).length),
    average(outcomes.map((o) => o.toolCalls)).toFixed(1),
    `${seconds(percentile(turns, 0.5))}, ${seconds(percentile(turns, 0.95))}`,
    `${Math.round(average(outcomes.map((o) => o.inputTokens)))}, ${Math.round(average(outcomes.map((o) => o.outputTokens)))}`,
    cost === undefined ? 'no price on file' : `$${cost.toFixed(4)}`,
  ];
}

const MEASURES = ['Tasks passed', 'Constraint violations', 'Tool calls per task', 'Reply time, median and 95th percentile', 'Tokens per task, in and out', 'Cost per task, at most'];

export function report(model: string, samples: Result[], extras: Result[]): string {
  const [a, b] = [column(model, samples), column(model, extras)];
  b[1] = 'counted as failures'; // scenarios check rules directly instead of through the judge
  const failures = [...samples, ...extras].filter((r) => r.problems.length).map((r) => `- ${r.id} (${r.city}) "${r.text}": ${r.problems.join('; ')}`);
  return [
    `Model \`${model}\`, ${new Date().toISOString().slice(0, 10)}.`, '',
    '| Measure | Sample intents | Our multi-turn scenarios |', '| --- | --- | --- |', ...MEASURES.map((name, i) => `| ${name} | ${a[i]} | ${b[i]} |`), '',
    failures.length ? `Failures:\n\n${failures.join('\n')}` : 'No failures in this run.', '',
  ].join('\n');
}
