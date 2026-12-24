'use client';
import { useState } from 'react';
import type { WebCart } from '@/app/api/cart/route';

interface Props {
  cart: WebCart | null;
  error: string;
  busy: boolean;
  onQuantity: (dishId: string, quantity: number) => void;
  onCheckout: () => void;
  onShare: (share: boolean) => void;
}

export function CartPanel({ cart, error, busy, onQuantity, onCheckout, onShare }: Props) {
  if (!cart?.items.length) {
    return <p className="text-muted">Your cart is empty. Ask Genie for something and it will appear here.</p>;
  }
  const step = 'grid size-9 place-items-center rounded-lg border border-line bg-card text-lg hover:bg-leaf-soft';
  return (
    <div className="grid gap-4">
      <p className="font-medium">{cart.restaurant_name}</p>
      <ul className="grid gap-4">
        {cart.items.map((item) => (
          <li key={item.dish_id} className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1.5">
            <span>
              {item.name}
              {cart.group?.added_by[item.dish_id] && <span className="block text-sm text-muted">Added by {cart.group.added_by[item.dish_id].join(', ')}</span>}
            </span>
            <span className="text-right tabular-nums">₹{item.line_total}</span>
            <span className="flex items-center gap-2 tabular-nums">
              <button className={step} disabled={busy} aria-label={`One less ${item.name}`} onClick={() => onQuantity(item.dish_id, item.quantity - 1)}>−</button>
              <span className="w-6 text-center">{item.quantity}</span>
              <button className={step} disabled={busy} aria-label={`One more ${item.name}`} onClick={() => onQuantity(item.dish_id, item.quantity + 1)}>+</button>
            </span>
          </li>
        ))}
      </ul>
      {error && <p role="alert" className="text-sm text-mirch">{error}</p>}
      <div className="grid gap-1 border-t border-line pt-3">
        <p className="flex justify-between text-lg font-bold"><span>Total</span><span className="tabular-nums">₹{cart.total}</span></p>
        {cart.limits.max_total && <p className="text-muted">Limit for this order: ₹{cart.limits.max_total}</p>}
        {cart.warnings.map((warning) => <p key={warning} className="rounded-lg bg-haldi-soft px-3 py-2 text-sm font-medium">{warning}</p>)}
        <p className="text-muted">Arrives in about {cart.eta_minutes} min</p>
      </div>
      <button className="btn-main" disabled={busy} onClick={onCheckout}>Review order</button>
      {cart.group ? <ShareLink code={cart.group.code} onStop={() => onShare(false)} />
        : <button className="btn-quiet" onClick={() => onShare(true)}>Order with friends</button>}
    </div>
  );
}

function ShareLink({ code, onStop }: { code: string; onStop: () => void }) {
  const [copied, setCopied] = useState(false);
  const link = `${window.location.origin}/g/${code}`;
  return (
    <div className="grid gap-2 rounded-xl border border-line p-3">
      <label className="grid gap-1.5 text-sm font-medium">Friends can add dishes with this link
        <input className="field text-sm font-normal" readOnly value={link} onFocus={(event) => event.target.select()} />
      </label>
      <div className="flex gap-2">
        <button className="btn-quiet flex-1" onClick={() => void navigator.clipboard.writeText(link).then(() => setCopied(true))}>{copied ? 'Copied' : 'Copy link'}</button>
        <button className="btn-quiet flex-1" onClick={onStop}>Stop sharing</button>
      </div>
    </div>
  );
}
