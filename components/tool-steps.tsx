import type { CartView } from '@/lib/cart';
import type { PlaceResult } from '@/lib/orders';
import { OrderTracker } from './order-tracker';

export interface ToolCall {
  id: string;
  name: string;
  input: Record<string, any>;
  /** Undefined while the tool is running. */
  output?: { isError?: boolean; structuredContent?: any; content?: { text?: string }[] };
}

function errorOf(call: ToolCall): string | null {
  if (!call.output?.isError) return null;
  try {
    return JSON.parse(call.output.content?.[0]?.text ?? '').error.message;
  } catch {
    return 'This step failed';
  }
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** One tool call as a sentence a person can follow. */
function describe({ name, input, output }: ToolCall): string {
  const data = output?.structuredContent;
  switch (name) {
    case 'search_restaurants': {
      const filters = [
        input.query, input.cuisine, input.diet, input.max_price && `under ₹${input.max_price}`,
        input.max_eta_minutes && `within ${input.max_eta_minutes} min`, input.min_spice && 'spicy',
        input.exclude_allergens?.length && `no ${input.exclude_allergens.join(', ')}`,
      ].filter(Boolean).join(', ');
      return `Searched ${filters || 'nearby'}${data ? `: ${plural(data.total_restaurants, 'restaurant')}` : ''}`;
    }
    case 'get_menu': return data ? `Read the menu at ${data.name}` : 'Reading a menu';
    case 'add_to_cart': return data ? `Updated the cart: ₹${data.total}` : 'Updating the cart';
    case 'view_cart': return 'Checked the cart';
    case 'preview_order': return 'Prepared the order preview';
    case 'place_order': return data?.status === 'placed' ? 'Placed the order' : data ? 'Needs a second yes' : 'Placing the order';
    case 'track_order': return data ? `Checked the order: ${data.status.toLowerCase().replaceAll('_', ' ')}` : 'Checking the order';
    case 'cancel_order': return data ? 'Cancelled the order' : 'Cancelling the order';
    default: return name;
  }
}

export function ToolStep({ call }: { call: ToolCall }) {
  const error = errorOf(call);
  const icon = !call.output ? '…' : error ? '✕' : '✓';
  return (
    <details className="text-sm text-muted">
      <summary className="flex min-h-7 cursor-pointer items-center gap-2">
        <span aria-hidden className={`w-4 text-center font-bold ${error ? 'text-mirch' : 'text-leaf'} ${call.output ? '' : 'animate-pulse'}`}>{icon}</span>
        <span className={error ? 'text-mirch' : ''}>{error ?? describe(call)}</span>
      </summary>
      <pre className="my-1 ml-6 max-h-64 overflow-auto rounded-lg border border-line bg-card p-3 text-xs">
        {JSON.stringify({ tool: call.name, input: call.input, output: call.output?.structuredContent ?? error }, null, 2)}
      </pre>
    </details>
  );
}

interface CardProps { call: ToolCall; canAnswer: boolean; onAnswer: (text: string) => void }

/** Results that deserve more than a line: the preview, the second question and the live order. */
export function ToolCard({ call, canAnswer, onAnswer }: CardProps) {
  const data = call.output?.structuredContent;
  if (!data) return null;
  if (call.name === 'preview_order') {
    return <PreviewCard {...data} canAnswer={canAnswer} onAnswer={onAnswer} />;
  }
  if (call.name === 'place_order') {
    const result = data as PlaceResult;
    if (result.status === 'placed') return <OrderTracker initial={result.order} />;
    return (
      <div className="grid gap-3 rounded-xl border border-haldi bg-haldi-soft p-4">
        <p className="font-medium">Nothing is ordered yet. {result.reasons.join('. ')}.</p>
        {canAnswer && <Answers yes="Yes, I’m sure" onYes={() => onAnswer('Yes')} onNo={() => onAnswer('No, let me change it')} />}
      </div>
    );
  }
  return null;
}

function PreviewCard({ cart, deliver_to, warnings, canAnswer, onAnswer }: {
  cart: CartView; deliver_to: string; warnings: string[]; canAnswer: boolean; onAnswer: (text: string) => void;
}) {
  return (
    <div className="grid gap-3 rounded-xl border border-line bg-card p-4">
      <p className="font-display text-lg font-bold">{cart.restaurant_name}</p>
      <CartLines cart={cart} />
      <p className="text-sm text-muted">Arrives in about {cart.eta_minutes} min at {deliver_to}</p>
      {warnings.map((warning) => <p key={warning} className="rounded-lg bg-haldi-soft px-3 py-2 text-sm font-medium">{warning}</p>)}
      {canAnswer && <Answers yes={`Yes, order for ₹${cart.total}`} onYes={() => onAnswer('Yes')} onNo={() => onAnswer('No, let me change it')} />}
    </div>
  );
}

export function CartLines({ cart }: { cart: CartView }) {
  return (
    <table className="w-full tabular-nums">
      <tbody>
        {cart.items.map((item) => (
          <tr key={item.dish_id}>
            <td className="py-1 pr-3">{item.quantity} × {item.name}</td>
            <td className="py-1 text-right">₹{item.line_total}</td>
          </tr>
        ))}
        <tr className="border-t border-line font-bold"><td className="pt-2">Total</td><td className="pt-2 text-right">₹{cart.total}</td></tr>
      </tbody>
    </table>
  );
}

function Answers({ yes, onYes, onNo }: { yes: string; onYes: () => void; onNo: () => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      <button className="btn-main" onClick={onYes}>{yes}</button>
      <button className="btn-quiet" onClick={onNo}>Change it</button>
    </div>
  );
}
