'use client';
import { useEffect, useState } from 'react';
import { api } from '@/lib/client';
import type { OrderView } from '@/lib/orders';

const STAGES = [
  ['PLACED', 'Placed'], ['ACCEPTED', 'Accepted'], ['PREPARING', 'Cooking'], ['OUT_FOR_DELIVERY', 'On the way'], ['DELIVERED', 'Delivered'],
] as const;

/** A card in the chat that the server keeps up to date over server-sent events. */
export function OrderTracker({ initial }: { initial: OrderView }) {
  const [order, setOrder] = useState(initial);
  const [error, setError] = useState('');

  useEffect(() => {
    const events = new EventSource(`/api/orders/${initial.order_id}/events`);
    events.onmessage = (event) => {
      const next: OrderView = JSON.parse(event.data);
      setOrder(next);
      if (next.status === 'DELIVERED' || next.status === 'CANCELLED') events.close();
    };
    return () => events.close();
  }, [initial.order_id]);

  async function cancel() {
    try {
      setOrder(await api<OrderView>(`/api/orders/${order.order_id}/cancel`, 'POST'));
    } catch (problem) {
      setError((problem as Error).message);
    }
  }

  const reached = STAGES.findIndex(([status]) => status === order.status);
  const cancelled = order.status === 'CANCELLED';
  return (
    <div className="grid gap-4 rounded-xl border border-line bg-card p-4">
      <div className="flex items-baseline justify-between gap-3">
        <p className="font-display text-lg font-bold">{order.restaurant_name}</p>
        <p className="font-bold tabular-nums">₹{order.total}</p>
      </div>
      <p className="text-muted">{order.items.map((item) => `${item.quantity} × ${item.name}`).join(', ')}</p>
      {cancelled ? <p className="font-medium text-mirch">Order cancelled</p> : (
        <ol className="grid grid-cols-5 gap-1.5" aria-label="Order progress">
          {STAGES.map(([status, label], index) => (
            <li key={status} aria-current={index === reached ? 'step' : undefined} className="grid gap-1.5">
              <span className={`h-1.5 rounded-full transition-colors ${index <= reached ? 'bg-leaf' : 'bg-line'}`} />
              <span className={`text-xs ${index === reached ? 'font-bold' : 'text-muted'}`}>{label}</span>
            </li>
          ))}
        </ol>
      )}
      <p role="status" className="sr-only">Order status: {order.status.toLowerCase().replaceAll('_', ' ')}</p>
      {order.can_cancel && <button className="btn-quiet justify-self-start" onClick={cancel}>Cancel order</button>}
      {error && <p role="alert" className="text-mirch">{error}</p>}
    </div>
  );
}
