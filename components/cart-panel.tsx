'use client';
import type { CartView } from '@/lib/cart';

interface Props {
  cart: CartView | null;
  error: string;
  busy: boolean;
  onQuantity: (dishId: string, quantity: number) => void;
  onCheckout: () => void;
}

export function CartPanel({ cart, error, busy, onQuantity, onCheckout }: Props) {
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
            <span>{item.name}</span>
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
    </div>
  );
}
