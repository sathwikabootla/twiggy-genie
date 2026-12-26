import test from 'node:test';
import assert from 'node:assert';
import { createStore } from '../src/core.js';

function setup() {
  let t = 0;
  const s = createStore({ restaurants: [{ id: 'r', name: 'R' }], dishes: [
    { id: 'ok', restaurant_id: 'r', name: 'Dal', price: 200, veg: true, allergens: [] },
    { id: 'nut', restaurant_id: 'r', name: 'Satay', price: 200, veg: true, allergens: ['Peanuts'] },
    { id: 'meat', restaurant_id: 'r', name: 'Kebab', price: 200, veg: false, allergens: [] }] }, () => t);
  const u = s.createUser({ diet: 'veg', allergens: ['peanut'] }).user;
  return { s, u, wait: ms => { t += ms; } };
}

test('allergen and diet traps are blocked', () => {
  const { s, u } = setup();
  assert.throws(() => s.setItem(u, { dish_id: 'nut', quantity: 1 }), /contains/);
  assert.throws(() => s.setItem(u, { dish_id: 'meat', quantity: 1 }), /vegetarian/);
  assert.deepEqual(s.search(u).map(d => d.dish_id), ['ok']);
});

test('confirmation id: changed cart, expiry, other user, reuse', () => {
  const { s, u, wait } = setup();
  const add = q => s.setItem(u, { dish_id: 'ok', quantity: q });
  const go = (id, who = u) => s.place(who, { confirmation_id: id });
  add(1); let p = s.preview(u); add(2);
  assert.throws(() => go(p.confirmation_id), /changed/);
  p = s.preview(u); wait(300_000);
  assert.throws(() => go(p.confirmation_id), /expired/);
  p = s.preview(u);
  assert.throws(() => go(p.confirmation_id, s.createUser().user), /Invalid/);
  assert.equal(go(p.confirmation_id).status, 'PLACED');
  assert.throws(() => go(p.confirmation_id), /Invalid/);
});

test('high value needs a second acknowledgement', () => {
  const { s, u } = setup();
  s.setItem(u, { dish_id: 'ok', quantity: 11 });
  const { confirmation_id } = s.preview(u);
  assert.throws(() => s.place(u, { confirmation_id }), /above/);
  assert.equal(s.place(u, { confirmation_id, acknowledge_high_value: true }).total, 2200);
});
