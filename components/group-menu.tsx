'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/client';
import type { GroupView } from '@/lib/group';
import { FoodRules } from './profile-fields';

/** What a friend sees after opening the share link. */
export function GroupMenu({ code }: { code: string }) {
  const [view, setView] = useState<GroupView | null>(null);
  const [closed, setClosed] = useState('');
  const [notice, setNotice] = useState<{ text: string; bad?: boolean } | null>(null);
  const [adding, setAdding] = useState('');
  const form = useRef<HTMLFormElement>(null);
  const latest = useRef(0);

  const rules = () => {
    const fields = new FormData(form.current!);
    return { diet: String(fields.get('diet')), allergens: fields.getAll('allergens').map(String) };
  };
  const load = useCallback(async () => {
    const { diet, allergens } = rules();
    const query = new URLSearchParams([['diet', diet], ...allergens.map((a) => ['allergens', a])]);
    const request = ++latest.current;
    try {
      const menu = await api<GroupView>(`/api/group/${code}?${query}`);
      if (request === latest.current) setView(menu); // a slow answer to older choices must not win
    } catch (problem) {
      setClosed((problem as Error).message);
    }
  }, [code]);
  useEffect(() => { void load(); }, [load]);

  async function add(dish_id: string, dishName: string) {
    if (!form.current!.reportValidity()) return; // asks for the name first
    setAdding(dish_id);
    try {
      const name = String(new FormData(form.current!).get('name'));
      setView(await api<GroupView>(`/api/group/${code}`, 'POST', { name, dish_id, ...rules() }));
      setNotice({ text: `Added ${dishName}` });
    } catch (problem) {
      setNotice({ text: (problem as Error).message, bad: true });
    }
    setAdding('');
  }

  if (closed) {
    return <main className="mx-auto max-w-xl px-5 py-16"><h1 className="font-display text-3xl font-bold">Nothing to join here</h1><p className="mt-3 text-muted">{closed}</p></main>;
  }
  return (
    <main className="mx-auto grid max-w-xl gap-8 px-5 py-8 pb-28">
      <header>
        <p className="font-display text-xl font-bold text-leaf">Twiggy Genie</p>
        <h1 className="mt-4 font-display text-3xl font-bold text-balance">{view ? `Add to ${view.host_name}’s order from ${view.restaurant_name}` : 'Opening the group order…'}</h1>
        <p className="mt-2 text-muted">Pick what you want. {view?.host_name ?? 'Your friend'} checks the cart, orders and pays.</p>
      </header>

      <form ref={form} className="grid gap-5" onSubmit={(event) => event.preventDefault()}>
        <label className="grid gap-1.5 font-medium">Your name
          <input className="field font-normal" name="name" required maxLength={30} autoComplete="given-name" />
        </label>
        <div className="grid gap-5" onChange={() => void load()}><FoodRules /></div>
      </form>

      {view && (
        <>
          <section>
            <h2 className="font-display text-xl font-bold">Menu</h2>
            <p className="text-sm text-muted">Only dishes that fit your choices above and the rules of this order.</p>
            <ul className="mt-3 divide-y divide-line">
              {view.dishes.map((dish) => (
                <li key={dish.dish_id} className="flex items-center justify-between gap-4 py-3">
                  <span>
                    <span className="block font-medium">{dish.name}</span>
                    <span className="text-sm text-muted tabular-nums">₹{dish.price}, {{ veg: 'veg', egg: 'has egg', nonveg: 'non-veg' }[dish.veg_type]}{dish.spice_level >= 3 && ', spicy'}</span>
                  </span>
                  <button className="btn-quiet" disabled={Boolean(adding)} aria-label={`Add ${dish.name}`} onClick={() => add(dish.dish_id, dish.name)}>{adding === dish.dish_id ? 'Adding…' : 'Add'}</button>
                </li>
              ))}
            </ul>
            {!view.dishes.length && <p className="mt-3">No dish here fits all of these rules.</p>}
          </section>
          <section>
            <h2 className="font-display text-xl font-bold">In the cart</h2>
            <ul className="mt-3 grid gap-2">
              {view.items.map((item) => (
                <li key={item.dish_id}>{item.quantity} × {item.name}{item.added_by.length > 0 && <span className="text-muted">, added by {item.added_by.join(', ')}</span>}</li>
              ))}
            </ul>
            <p className="mt-3 font-bold tabular-nums">Total ₹{view.total}</p>
            <p className="mt-1 text-sm text-muted">Added something by mistake? Ask {view.host_name} to remove it.</p>
          </section>
        </>
      )}
      {notice && <p role="status" className={`fixed inset-x-5 bottom-5 mx-auto max-w-xl rounded-xl p-4 font-medium ${notice.bad ? 'bg-mirch text-white' : 'bg-leaf text-white'}`}>{notice.text}</p>}
    </main>
  );
}
