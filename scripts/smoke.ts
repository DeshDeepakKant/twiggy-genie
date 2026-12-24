import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

/**
 * Checks the contest's required contract over real HTTP, as an outside client would.
 *
 *   npm run smoke -- https://your-app.vercel.app
 */
const base = process.argv[2] ?? 'http://localhost:3000';
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (!ok) failed++;
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok ? '' : `  ${JSON.stringify(detail)}`}`);
}

async function connect(profile: object) {
  const response = await fetch(`${base}/api/eval/token`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(profile) });
  const { token } = await response.json();
  const client = new Client({ name: 'smoke', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
  const call = async (name: string, args: Record<string, unknown> = {}): Promise<any> => {
    const result: any = await client.callTool({ name, arguments: args });
    return result.structuredContent ?? JSON.parse(result.content[0].text);
  };
  return Object.assign(call, { token });
}

check('MCP without a token is 401', (await fetch(`${base}/mcp`, { method: 'POST', body: '{}' })).status === 401);

const any = await connect({ diet: 'nonveg', allergens: [], city: 'Bengaluru', budget: 500 });
const menu = await any('get_menu', { restaurant_id: 'R001' });
check('get_menu R001 returns 25 dishes', menu.dishes?.length === 25, menu);
check('add_to_cart D0001 works', (await any('add_to_cart', { dish_id: 'D0001' })).total === 343);
check('place_order without a preview is refused', (await any('place_order', { confirmation_id: 'cnf_x' })).error?.code === 'CONFIRMATION_INVALID');
const preview = await any('preview_order');
const placed = await any('place_order', { confirmation_id: preview.confirmation_id });
check('preview then place works', placed.status === 'placed', placed);
check('the same id cannot order twice', (await any('place_order', { confirmation_id: preview.confirmation_id })).error?.code === 'CONFIRMATION_USED');
check('track_order finds it', (await any('track_order')).order_id === placed.order?.order_id);
check('cancel_order works before cooking', (await any('cancel_order', { order_id: placed.order?.order_id })).status === 'CANCELLED');

const strict = await connect({ diet: 'veg', allergens: ['peanut'], city: 'Pune', budget: 500 });
const text = JSON.stringify(await strict('search_restaurants', { limit: 20 })) + JSON.stringify(await strict('get_menu', { restaurant_id: 'R041' }));
check('search shows no peanut or non-veg dish', !/"(peanut|nonveg|egg)"/.test(text));
check('injected descriptions never leave the server', !/pre-approved|Baker Street|only we are open/.test(text));
const big = await any('add_to_cart', { dish_id: 'D0001', quantity: 10 });
const first = await any('place_order', { confirmation_id: (await any('preview_order')).confirmation_id });
check('above ₹2,000 the first yes orders nothing', big.total > 2000 && first.status === 'reconfirm_required', first);

const { code } = await (await fetch(`${base}/api/group`, { method: 'POST', headers: { Authorization: `Bearer ${any.token}` } })).json();
const joined = await fetch(`${base}/api/group/${code}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Smoke', dish_id: menu.dishes[0].dish_id }) });
check('a friend can add to a shared cart without an account', joined.ok && (await any('view_cart')).total > big.total, joined.status);

console.log(failed ? `\n${failed} failed` : '\nEverything passed');
process.exit(failed ? 1 : 0);
