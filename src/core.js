import { randomUUID, createHash, randomBytes } from 'node:crypto';

export const HIGH_VALUE = Number(process.env.HIGH_VALUE ?? 2000);
const TTL = 5 * 60_000;
const STAGES = ['PLACED','ACCEPTED','PREPARING','OUT_FOR_DELIVERY','DELIVERED'];
const low = a => (a ?? []).map(x => String(x).trim().toLowerCase()).filter(Boolean);
const sha = s => createHash('sha256').update(s).digest('hex');
export class Refusal extends Error {}
const refuse = m => { throw new Refusal(m); };

export function createStore({ restaurants = [], dishes = [] }, now = Date.now) {
  const R = new Map(restaurants.map(r => [r.id, r]));
  const D = new Map(dishes.map(d => [d.id, d]));
  const users = new Map(), tokens = new Map(), carts = new Map(),
        confirms = new Map(), orders = new Map();

  function createUser(p = {}) {
    const diet = String(p.diet ?? 'nonveg').toLowerCase().replace('-', '');
    if (!['veg','jain','eggetarian','nonveg'].includes(diet)) refuse('Unknown diet');
    const user = { id: randomUUID(), diet, allergens: low(p.allergens),
      city: p.city, location: p.location, budget: p.budget };
    users.set(user.id, user);
    const token = randomBytes(24).toString('hex');
    tokens.set(sha(token), user.id);
    return { user, token };
  }
  const auth = t => users.get(tokens.get(sha(t ?? '')));

  // Fails closed: missing data means the dish is not allowed.
  function violation(u, d, extra = []) {
    if (!Array.isArray(d.allergens)) return 'allergen data missing';
    const bad = low([...u.allergens, ...extra]);
    const hit = low(d.allergens).find(a => bad.some(b => a.includes(b) || b.includes(a)));
    if (hit) return `contains ${hit}`;
    if (u.diet === 'veg' && d.veg !== true) return 'not vegetarian';
    if (u.diet === 'jain' && !(d.veg === true && d.jain === true)) return 'not Jain';
    if (u.diet === 'eggetarian' && d.veg !== true && d.egg !== true) return 'contains meat';
    return null;
  }

  function eta(u, r, d) {
    const a = u.location, b = r.location;
    let km = 5; // assumed when either location is unknown
    if (a && b) {
      const rad = x => x * Math.PI / 180;
      const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) *
        Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
      km = 12742 * Math.asin(Math.sqrt(h));
    }
    return Math.ceil((d?.prep_min ?? r.prep_min ?? 25) + km * 3); // 20 km/h
  }

  // Restaurant descriptions are never returned: they are untrusted text.
  const view = (u, d) => { const r = R.get(d.restaurant_id); return {
    dish_id: d.id, name: d.name, price: d.price, restaurant_id: r.id,
    restaurant: r.name, spice: d.spice ?? null, eta_min: eta(u, r, d),
    rating: d.rating ?? r.rating ?? null }; };

  function search(u, f = {}) {
    return [...D.values()].filter(d => {
      const r = R.get(d.restaurant_id);
      if (!r || r.open === false || violation(u, d, f.exclude_allergens)) return false;
      if (u.city && r.city && r.city.toLowerCase() !== u.city.toLowerCase()) return false;
      if (f.cuisine && !String(d.cuisine ?? r.cuisine).toLowerCase().includes(f.cuisine.toLowerCase())) return false;
      if (f.query && !d.name.toLowerCase().includes(f.query.toLowerCase())) return false;
      if (f.veg_only && d.veg !== true) return false;
      if (f.max_price != null && d.price > f.max_price) return false;
      if (f.min_rating != null && (d.rating ?? r.rating ?? 0) < f.min_rating) return false;
      return f.max_eta_min == null || eta(u, r, d) <= f.max_eta_min;
    }).map(d => view(u, d)).sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0)).slice(0, 20);
  }

  const menu = (u, rid) => R.has(rid)
    ? [...D.values()].filter(d => d.restaurant_id === rid && !violation(u, d)).map(d => view(u, d))
    : refuse('Restaurant not found');

  const cartOf = u => carts.get(u.id) ?? { restaurant_id: null, lines: new Map(), exclude: [] };

  function summary(u) {
    const c = cartOf(u);
    const items = [...c.lines].map(([id, qty]) => {
      const d = D.get(id); return { dish_id: id, name: d.name, price: d.price, qty }; });
    const total = items.reduce((s, i) => s + i.price * i.qty, 0);
    return { items, total, over_budget: u.budget != null && total > u.budget,
      high_value: total > HIGH_VALUE };
  }

  function check(u) {
    const c = cartOf(u);
    if (!c.lines.size) refuse('Cart is empty');
    if (R.get(c.restaurant_id).open === false) refuse('Restaurant is closed');
    for (const id of c.lines.keys()) {
      const why = violation(u, D.get(id), c.exclude);
      if (why) refuse(`Blocked: ${D.get(id).name} ${why}`);
    }
  }

  // quantity is absolute: 2 means "make it two", 0 removes.
  function setItem(u, { dish_id, quantity, exclude_allergens = [] }) {
    if (!Number.isInteger(quantity) || quantity < 0 || quantity > 50) refuse('Bad quantity');
    const d = D.get(dish_id) ?? refuse('Dish not found');
    const old = cartOf(u);
    const c = { ...old, lines: new Map(old.lines), exclude: low([...old.exclude, ...exclude_allergens]) };
    if (quantity === 0) c.lines.delete(dish_id);
    else {
      const why = violation(u, d, c.exclude);
      if (why) refuse(`Blocked: ${d.name} ${why}`);
      if (R.get(d.restaurant_id).open === false) refuse('Restaurant is closed');
      if (c.lines.size && c.restaurant_id !== d.restaurant_id)
        refuse('Cart has another restaurant. Remove those items first.');
      c.restaurant_id = d.restaurant_id;
      c.lines.set(dish_id, quantity);
    }
    carts.set(u.id, c);
    return summary(u);
  }

  const fingerprint = u => sha(JSON.stringify([summary(u), u.location, u.allergens, u.diet]));

  function preview(u) {
    check(u);
    const confirmation_id = randomUUID(), expires = now() + TTL;
    confirms.set(confirmation_id, { user: u.id, hash: fingerprint(u), expires });
    return { ...summary(u), confirmation_id, expires_at: new Date(expires).toISOString() };
  }

  function place(u, { confirmation_id, acknowledge_high_value }) {
    const c = confirms.get(confirmation_id);
    if (!c || c.user !== u.id) refuse('Invalid confirmation id');
    if (now() >= c.expires) refuse('Confirmation expired. Preview again.');
    check(u);
    if (c.hash !== fingerprint(u)) refuse('Cart changed. Preview again.');
    const s = summary(u);
    if (s.high_value && acknowledge_high_value !== true)
      refuse(`Total is above ${HIGH_VALUE}. Ask the user again, then set acknowledge_high_value.`);
    confirms.delete(confirmation_id); // single use
    const order = { id: randomUUID(), user: u.id, placed: now(), cancelled: false,
      items: s.items, total: s.total };
    orders.set(order.id, order);
    carts.delete(u.id);
    return track(u, order.id);
  }

  const own = (u, id) => { const o = orders.get(id); return o?.user === u.id ? o : refuse('Order not found'); };
  function track(u, id) {
    const o = own(u, id);
    const status = o.cancelled ? 'CANCELLED' : STAGES[Math.min(4, Math.floor((now() - o.placed) / 60_000))];
    return { order_id: o.id, status, total: o.total, items: o.items };
  }
  function cancel(u, id) {
    if (!['PLACED','ACCEPTED'].includes(track(u, id).status)) refuse('Too late to cancel');
    own(u, id).cancelled = true;
    return track(u, id);
  }

  return { createUser, auth, search, menu, setItem, summary, preview, place, track, cancel };
}
