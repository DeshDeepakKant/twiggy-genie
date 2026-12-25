'use client';
import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport, getToolName, isToolUIPart, type UIMessage } from 'ai';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { WebCart } from '@/app/api/cart/route';
import { api } from '@/lib/client';
import type { User } from '@/lib/types';
import { CartPanel } from './cart-panel';
import { ToolCard, ToolStep, type ToolCall } from './tool-steps';
import { useVoice } from './use-voice';

/** Openers that suit the hour in India. */
function starters(usual: string | null): { greeting: string; ideas: string[] } {
  const hour = Number(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata', hour: 'numeric', hourCycle: 'h23' }));
  const [greeting, ...ideas] =
    hour >= 5 && hour < 11 ? ['Good morning', 'A light breakfast under ₹150', 'Kuch garam aur jaldi, 25 min mein']
    : hour >= 11 && hour < 16 ? ['Good afternoon', 'A filling lunch under ₹250', 'Something spicy in 30 minutes']
    : hour >= 16 && hour < 19 ? ['Good evening', 'An evening snack under ₹150', 'Kuch meetha khilao']
    : ['Good evening', 'Dinner for two under ₹600', 'Something spicy under ₹300 in 30 minutes'];
  return { greeting, ideas: [...(usual ? [`My usual ${usual}`] : []), ...ideas, 'Surprise me with something top rated'] };
}

function toolCall(part: Parameters<typeof isToolUIPart>[0]): ToolCall | null {
  if (!isToolUIPart(part)) return null;
  const output = part.state === 'output-available' ? part.output
    : part.state === 'output-error' ? { isError: true, content: [{ text: JSON.stringify({ error: { message: part.errorText } }) }] }
    : undefined;
  return { id: part.toolCallId, name: getToolName(part), input: (part.input ?? {}) as ToolCall['input'], output: output as ToolCall['output'] };
}
const callsIn = (message: UIMessage) => message.parts.map(toolCall).filter((call) => call !== null);

/** Says so when the free model makes everyone wait for the next minute, see lib/agent/model.ts. */
function Thinking() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 8000);
    return () => clearTimeout(timer);
  }, []);
  return <p role="status" className="animate-pulse text-muted">{slow ? 'Genie is busy right now. Your answer will come within a minute…' : 'Genie is thinking…'}</p>;
}

export function Genie({ user, usual }: { user: User; usual: string | null }) {
  const [input, setInput] = useState('');
  const [cart, setCart] = useState<WebCart | null>(null);
  const [cartError, setCartError] = useState('');
  const [speaking, setSpeaking] = useState(false);
  const [welcome, setWelcome] = useState<ReturnType<typeof starters> | null>(null);
  const [showCart, setShowCart] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);

  const { messages, sendMessage, status, error, regenerate } = useChat({
    transport: new DefaultChatTransport({ api: '/api/chat' }),
    onFinish: ({ message }) => {
      const text = message.parts.map((part) => (part.type === 'text' ? part.text : '')).join(' ');
      if (speaking && text) voice.speak(text);
    },
  });
  const ready = status === 'ready' || status === 'error';

  const send = (text: string) => {
    if (!text.trim() || !ready) return;
    setShowCart(false);
    setInput('');
    void sendMessage({ text });
  };
  const voice = useVoice((text) => {
    setSpeaking(true); // someone who talks probably wants to hear the answer
    send(text);
  });

  const refreshCart = useCallback(() => api<WebCart>('/api/cart').then(setCart, () => {}), []);
  const finishedCalls = messages.flatMap(callsIn).filter((call) => call.output).length;
  useEffect(() => { void refreshCart(); }, [refreshCart, finishedCalls]);
  const sharing = Boolean(cart?.group);
  useEffect(() => { // friends add dishes from their own phones
    if (!sharing) return;
    const timer = setInterval(() => { if (!document.hidden) void refreshCart(); }, 4000);
    return () => clearInterval(timer);
  }, [sharing, refreshCart]);
  useEffect(() => { setWelcome(starters(usual)); }, [usual]);
  useEffect(() => {
    // Braces matter: newer browsers return a promise here, and React would treat it as a cleanup function.
    bottom.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, status]);

  async function editCart(change: () => Promise<unknown>) {
    try {
      await change();
      setCartError('');
    } catch (problem) {
      setCartError((problem as Error).message);
    }
    await refreshCart();
  }
  const setQuantity = (dish_id: string, quantity: number) => editCart(() => api('/api/cart', 'POST', { dish_id, quantity, mode: 'set' }));
  const share = (on: boolean) => editCart(() => api('/api/group', on ? 'POST' : 'DELETE'));

  const count = cart?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0;
  const panel = <CartPanel cart={cart} error={cartError} busy={!ready} onQuantity={setQuantity} onCheckout={() => send('Show me the order preview')} onShare={share} />;

  return (
    <div className="grid h-dvh grid-rows-[auto_1fr] lg:grid-cols-[1fr_22rem]">
      <header className="flex items-center justify-between gap-4 border-b border-line px-5 py-3 lg:col-span-2">
        <p className="font-display text-xl font-bold text-leaf">Twiggy Genie</p>
        <div className="flex items-center gap-4 text-sm">
          <span className="hidden text-muted sm:inline">
            {user.city}, {user.diet}{user.allergens.length > 0 && `, no ${user.allergens.join(', ').replaceAll('_', ' ')}`}
          </span>
          <Link href="/settings" className="font-medium text-leaf underline underline-offset-4">Settings</Link>
        </div>
      </header>

      <main className="grid min-h-0 grid-rows-[1fr_auto]">
        <div className="overflow-y-auto px-5 py-6">
          <div className="mx-auto grid max-w-2xl gap-6">
            {messages.length === 0 && welcome && (
              <section className="grid gap-6 pt-[12vh]">
                <h1 className="font-display text-4xl leading-tight font-bold text-balance">{welcome.greeting}, {user.name.split(' ')[0]}. What are you craving?</h1>
                <ul className="flex flex-wrap gap-2">
                  {welcome.ideas.map((idea) => <li key={idea}><button className="btn-quiet" onClick={() => send(idea)}>{idea}</button></li>)}
                </ul>
              </section>
            )}
            {messages.map((message, index) => (
              <Message key={message.id} message={message} canAnswer={ready && index === messages.length - 1} onAnswer={send} />
            ))}
            {!ready && <Thinking />}
            {error && (
              <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl bg-mirch-soft p-4 text-mirch">
                <span>{error.message || 'Genie could not answer just now.'}</span>
                <button className="btn-quiet text-ink" onClick={() => void regenerate()}>Try again</button>
              </div>
            )}
            <div ref={bottom} />
          </div>
        </div>

        <div className="border-t border-line px-5 py-3">
          {showCart && <section aria-label="Cart" className="mx-auto mb-3 max-h-[50dvh] max-w-2xl overflow-y-auto rounded-xl border border-line bg-card p-4 lg:hidden">{panel}</section>}
          <form className="mx-auto flex max-w-2xl flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); send(input); }}>
            <input
              className="field min-w-0 flex-1" value={input} onChange={(event) => setInput(event.target.value)}
              aria-label="Message Genie" placeholder={voice.listening ? 'Listening…' : 'Spicy biryani under ₹300…'} maxLength={1000}
            />
            {voice.supported && (
              <button type="button" className={voice.listening ? 'btn bg-mirch text-white' : 'btn-quiet'} aria-pressed={voice.listening} disabled={!ready} onClick={voice.toggle}>
                {voice.listening ? 'Stop' : 'Speak'}
              </button>
            )}
            <button className="btn-main" disabled={!ready || !input.trim()}>Send</button>
            <button type="button" className="btn-quiet w-full lg:hidden" aria-expanded={showCart} onClick={() => setShowCart(!showCart)}>
              {showCart ? 'Hide cart' : count ? `Cart: ${count} items, ₹${cart!.total}` : 'Cart is empty'}
            </button>
          </form>
          {voice.supported && (
            <label className="mx-auto mt-2 flex max-w-2xl items-center gap-2 text-sm text-muted">
              <input type="checkbox" checked={speaking} onChange={(event) => setSpeaking(event.target.checked)} className="accent-leaf" />Read replies aloud
            </label>
          )}
        </div>
      </main>

      <aside aria-label="Cart" className="hidden overflow-y-auto border-l border-line bg-card p-5 lg:block">
        <h2 className="mb-4 font-display text-xl font-bold">Your cart</h2>
        {panel}
      </aside>
    </div>
  );
}

function Message({ message, canAnswer, onAnswer }: { message: UIMessage; canAnswer: boolean; onAnswer: (text: string) => void }) {
  if (message.role === 'user') {
    const text = message.parts.map((part) => (part.type === 'text' ? part.text : '')).join('');
    return <p className="max-w-[85%] justify-self-end rounded-2xl rounded-br-md bg-leaf px-4 py-2.5 whitespace-pre-wrap text-white">{text}</p>;
  }
  const calls = callsIn(message);
  // Only the newest preview matters. Older ones in the same reply no longer match the cart.
  const cards = calls.filter((call, i) => call.name !== 'preview_order' || !calls.slice(i + 1).some((c) => c.name === 'preview_order'));
  return (
    <div className="grid gap-3">
      {calls.length > 0 && <div>{calls.map((call) => <ToolStep key={call.id} call={call} />)}</div>}
      {cards.map((call) => <ToolCard key={call.id} call={call} canAnswer={canAnswer} onAnswer={onAnswer} />)}
      {message.parts.map((part, i) => part.type === 'text' && part.text.trim() && <p key={i} className="max-w-prose whitespace-pre-wrap">{part.text}</p>)}
    </div>
  );
}
