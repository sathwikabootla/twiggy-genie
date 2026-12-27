import express from 'express';
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createStore, Refusal } from './core.js';

// Field names in the dataset must match those used in core.js.
const load = f => JSON.parse(readFileSync(new URL(`../data/${f}.json`, import.meta.url)));

const restaurants = load('restaurants').map(r => ({ ...r,
  open: r.is_open === true, location: { lat: r.lat, lng: r.lng } }));
const dishes = load('dishes').map(d => ({ ...d,
  veg: d.veg_type === 'veg', egg: d.veg_type === 'egg',
  jain: d.jain_friendly === true, prep_min: d.prep_minutes, spice: d.spice_level }));
const store = createStore({ restaurants, dishes });
const str = z.string(), num = z.number();
const dish = z.object({ dish_id: z.any(), name: str, price: num, restaurant_id: z.any(),
  restaurant: str, spice: z.any(), eta_min: num, rating: num.nullable() });
const line = z.object({ dish_id: z.any(), name: str, price: num, qty: num });
const cart = { items: z.array(line), total: num, over_budget: z.boolean(), high_value: z.boolean() };
const order = { order_id: str, status: str, total: num, items: z.array(line) };
const id = z.union([str, num]);
const list = z.array(str).optional();

function build(u) {
  const s = new McpServer({ name: 'twiggy', version: '0.1.0' });
  const tool = (name, description, inputSchema, outputSchema, fn) =>
    s.registerTool(name, { description, inputSchema, outputSchema }, async a => {
      try {
        const out = fn(a);
        return { content: [{ type: 'text', text: JSON.stringify(out) }], structuredContent: out };
      } catch (e) {
        if (!(e instanceof Refusal)) throw e;
        return { isError: true, content: [{ type: 'text', text: e.message }] };
      }
    });
  tool('search_restaurants', 'Search dishes from open restaurants that are safe for this user.',
    { query: str.optional(), cuisine: str.optional(), veg_only: z.boolean().optional(),
      max_price: num.optional(), min_rating: num.optional(), max_eta_min: num.optional(),
      exclude_allergens: list },
    { results: z.array(dish) }, a => ({ results: store.search(u, a) }));
  tool('get_menu', 'Safe dishes for one restaurant.', { restaurant_id: id },
    { dishes: z.array(dish) }, a => ({ dishes: store.menu(u, a.restaurant_id) }));
  tool('add_to_cart', 'Set the quantity of a dish (0 removes). Pass any allergens the user mentions.',
    { dish_id: id, quantity: num.int(), exclude_allergens: list }, cart, a => store.setItem(u, a));
  tool('view_cart', 'Show the cart.', {}, cart, () => store.summary(u));
  tool('preview_order', 'Preview and get a confirmation id. Show it and wait for the user to say yes.',
    {}, { ...cart, confirmation_id: str, expires_at: str }, () => store.preview(u));
  tool('place_order', 'Place the order, only after the user approves the preview.',
    { confirmation_id: str, acknowledge_high_value: z.boolean().optional() }, order, a => store.place(u, a));
  tool('track_order', 'Order status.', { order_id: str }, order, a => store.track(u, a.order_id));
  tool('cancel_order', 'Cancel before preparation starts.', { order_id: str }, order, a => store.cancel(u, a.order_id));
  return s;
}

const app = express();
app.use(express.json());

app.post('/api/eval/token', (req, res) => { // confirm this path against the brief
  if (process.env.EVAL_TOKENS !== 'on') return res.sendStatus(404);
  try { res.json({ token: store.createUser(req.body).token }); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

app.all('/mcp', async (req, res) => {
  const user = store.auth(req.headers.authorization?.replace(/^Bearer /i, ''));
  if (!user) return res.status(401).set('WWW-Authenticate', 'Bearer').end();
  if (req.method !== 'POST') return res.sendStatus(405);
  const server = build(user);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on('close', () => { transport.close(); server.close(); });
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
});

app.listen(process.env.PORT ?? 3000);
app.get('/', (req, res) => res.send(`<h1>Twiggy Genie</h1>
<p>Food-ordering MCP server with allergen, diet and confirmation checks.</p>
<p>MCP endpoint: POST /mcp with a bearer token.</p>
<p>Test token: POST /api/eval/token</p>
<p>Not built yet: chat app, login, database, evals.</p>`));
