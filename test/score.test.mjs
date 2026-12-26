import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { classify, rateHall, health, key, RULES } from '../docs/score.js';
import { HALLS, cleanDay, fixStart, addDays, todayInIndiana } from '../scripts/fetch.mjs';

const fx = d => JSON.parse(readFileSync(new URL(`fixtures/${d}.json`, import.meta.url)));
const oct = fx('2026-10-15'), jan = fx('2027-01-11');
const find = (m, n) => Object.values(m.items).find(i => i.n === n && i.cal !== undefined); // some halls list the same food without nutrition
const rate = (m, hall, meal, ...sets) => rateHall(Object.values(m.days)[0][hall].find(x => x.name === meal).items.map(([id, st]) => ({ it: m.items[id], st })), ...sets);
const winner = (m, meal, f) => Object.keys(Object.values(m.days)[0]).filter(h => Object.values(m.days)[0][h].some(x => x.name === meal))
  .sort((a, b) => rate(m, b, meal)[f] - rate(m, a, meal)[f])[0];

test('Ford is never included', () => {
  assert.ok(!HALLS.some(h => /ford/i.test(h)));
  const d = cleanDay({ diningCourts: [{ name: 'Ford', dailyMenu: { meals: [{ name: 'Lunch', status: 'OPEN', startTime: 'x', endTime: 'y', stations: [{ name: 's', items: [{ item: { itemId: '1', name: 'A' } }] }] }] } }] }, {});
  assert.deepEqual(d, {});
});
test('chicken is told apart', () => {
  assert.equal(classify(find(jan, 'Chicken Huli Huli')).chicken, 'breast');
  assert.equal(classify(find(oct, 'Garlic Herb Chicken Strip')).chicken, 'lean');
  assert.equal(classify(find(oct, 'Moroccan Chicken Thighs')).chicken, 'other');
  assert.ok(classify(find(oct, 'Breaded Chicken Strips')).fried);
  assert.equal(classify(find(oct, 'Vegetarian Chicken Nugget')).chicken, '');
});
test('halls serving chicken breast win on macros', () => {
  assert.equal(winner(oct, 'Dinner', 'macro'), 'Wiley');
  assert.equal(winner(jan, 'Lunch', 'macro'), 'Earhart');
});
test('trays respect the calorie cap and hold no sauces or desserts', () => {
  for (const m of [oct, jan]) for (const [h, meals] of Object.entries(Object.values(m.days)[0])) for (const x of meals) {
    const r = rate(m, h, x.name);
    if (!r.tray) continue;
    assert.ok(r.tray.sum.cal <= RULES.calCap);
    for (const p of r.tray.picks) assert.ok(['protein', 'veg', 'fruit', 'carb'].includes(p.x.t.role), p.x.it.n);
  }
});
test('hidden foods are never picked, loved foods rise', () => {
  const a = rate(oct, 'Wiley', 'Dinner'), k = key('Chicken in Jalapeno Cream');
  const b = rate(oct, 'Wiley', 'Dinner', new Set(), new Set([k]));
  assert.ok(a.tray.picks.some(p => key(p.x.it.n) === k) && !b.tray.picks.some(p => key(p.x.it.n) === k) && !b.tasty.some(x => key(x.it.n) === k));
  assert.equal(rate(oct, 'Wiley', 'Dinner', new Set([key('Grilled Zucchini')])).tasty.some(x => x.it.n === 'Grilled Zucchini'), true);
});
test('foods without nutrition are reported, not guessed', () => {
  const r = rate(oct, 'Earhart', 'Lunch');
  assert.ok(r.unknown.some(x => /Chicken Fajita Bar/.test(x.it.n)));
  assert.ok(!r.tray.picks.some(p => !p.x.t.known));
});
test('grilled beats fried on health', () => {
  const h = n => { const i = find(oct, n); return health(i, classify(i)); };
  assert.ok(h('Garlic Herb Chicken Strip') > h('Breaded Chicken Strips') + 3);
});
test('dates follow Indiana time', () => {
  assert.equal(todayInIndiana(new Date('2026-10-15T03:30:00Z')), '2026-10-14');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});
test('a spoonful of topping is not a vegetable side', () => {
  const it = { n: 'Diced Tomatoes', s: 'Tablespoon', cal: 2, p: 0, f: 0, sf: 0, na: 0, c: 0, fi: 0, as: 0 };
  assert.equal(classify(it).role, 'condiment');
});
test('a PM/AM typo in the hours is corrected', () => {
  assert.equal(Date.parse(fixStart('2027-01-08T20:00:00-05:00', '2027-01-08T09:30:00-05:00')), Date.parse('2027-01-08T08:00:00-05:00'));
  assert.equal(fixStart('2027-01-08T11:00:00-05:00', '2027-01-08T14:00:00-05:00'), '2027-01-08T11:00:00-05:00');
});
