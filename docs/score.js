// All the scoring rules. Shared by the app and the tests.
export const RULES = { calCap: 650, proteinGoal: 45 };
export const key = n => n.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const RX = {
  fried: /\bfried\b(?! rice)|breaded|crispy|battered|nugget|popcorn (shrimp|chicken)|\btenders?\b|corn dog|orange chicken|general tso|sweet (and|&) sour chicken/i,
  processed: /sausage|bratwurst|\bbrat\b|hot dog|kielbasa|bacon|pepperoni|salami|chorizo|choriqueso|\bham\b|hamburger/i,
  darkMeat: /thigh|drumstick|\bleg\b|wing/i,
  mixed: /soup|pizza|dip\b|salad|sandwich|wrap|dumpling|pasta|alfredo|mac\b|quesadilla|noodle|casserole|croissant|slider/i,
  condiment: /\bsauce$|dressing|relish|margarine|jelly|\bjam\b|syrup|salsa|cream cheese|sour cream|cortes cream|chutney|gravy|\bdip\b|bacon bits|ketchup|mustard|\bmayo|glaze$|aioli|crushed red|onions?$|jalapeno peppers|shredded|grated|cheese curds|sliced cheese|peanut butter|(whipped|garlic|honey|cinnamon) butter|croutons|hummus$|guacamole|pico de gallo|chimichurri|whipped topping|sugar$/i,
  dessert: /cookie|\bcake|cheesecake|\bpie\b|brownie|pudding|donut|doughnut|danish|crumb bar|pumpkin bar|cobbler|ice cream|italian ice|sundae|cinnamon roll|cupcake|blondie|nut bread|(blueberry|chocolate|banana|pumpkin) muffin|seed'nola/i,
  bread: /\bbun\b|bagel|\bbread\b|\btoast\b|english muffin|tortilla|pita|naan|roll$|cereal|waffle|pancake/i,
  veg: /vegetables|veggies|green beans|broccoli|brussels|carrot|spinach|cauliflower|asparagus|zucchini|squash|\bkale\b|\bpeas\b|cabbage|bok choy|edamame|greens|lettuce|tomatoes$|beets|cucumber/i,
  fruit: /berries|strawberr(y|ies)$|orange wedge|pineapple chunk|melon|honeydew|cantaloupe|banana$|bananas|grapes|apples?$|pears|peaches|fruit|mango chunk/i,
  carb: /\brice\b|potato|quinoa|oatmeal|grits|pasta|penne|rotini|spaghetti|couscous|farro|beans|lentil|\bcorn\b|noodle/i,
};

// What an item is, for building a plate.
export function classify(it) {
  const known = it.cal !== undefined, text = it.n + ' ' + (it.s || '');
  const t = { known, fried: RX.fried.test(it.n), processed: RX.processed.test(it.n), chicken: '', lean: false, role: 'other' };
  const share = known && it.cal > 0 ? Math.min(1, it.p * 4 / it.cal) : 0; // share of calories from protein
  t.share = share;
  const meatChicken = /chicken/i.test(it.n) && !it.veg;
  if (meatChicken && !t.fried && !t.processed && !RX.mixed.test(it.n)) {
    if (/breast/i.test(text)) t.chicken = 'breast';
    else if (!RX.darkMeat.test(text) && share >= .4) t.chicken = 'lean';
    else t.chicken = 'other';
  }
  t.lean = known && !t.fried && it.p >= 9 && share >= .4;
  if (RX.dessert.test(it.n) || (known && /\bbar$/i.test(it.n)) || (known && it.as >= 12 && it.p < 8)) t.role = 'dessert';
  else if (RX.condiment.test(it.n) && !/chicken(?!.*dip)|stir fry/i.test(it.n)) t.role = 'condiment';
  else if (known && it.cal < 12 && it.p < 2) t.role = 'condiment'; // a spoonful of topping is not a side
  else if (known && it.p >= 9 && share >= .16 && !RX.bread.test(it.n)) t.role = 'protein';
  else if (known && it.p >= 5 && /\begg/i.test(it.n)) t.role = 'protein';
  else if (RX.bread.test(it.n)) t.role = 'bread';
  else if (!t.fried && RX.veg.test(it.n) && !RX.mixed.test(it.n) && !(it.cal > 160)) t.role = 'veg';
  else if (RX.fruit.test(it.n)) t.role = 'fruit';
  else if (RX.carb.test(it.n) && !t.fried) t.role = 'carb';
  return t;
}

const quality = t => t.chicken === 'breast' ? 1.4 : t.chicken === 'lean' ? 1.3 : t.fried ? .55 :
  t.lean ? (t.processed ? .9 : 1.1) : t.processed ? .65 : t.chicken ? .95 : .85;

const FIELDS = ['cal', 'p', 'f', 'sf', 'na', 'c', 'fi', 'as'];

function trayScore(picks) {
  const s = { cal: 0, p: 0, f: 0, sf: 0, na: 0, c: 0, fi: 0, as: 0 };
  let good = 0, produce = 0, carb = 0;
  for (const { x, q } of picks) {
    for (const k of FIELDS) s[k] += x.it[k] * q;
    good += x.it.p * q * quality(x.t);
    if (x.t.role === 'veg') produce = Math.max(produce, 1);
    if (x.t.role === 'fruit') produce = Math.max(produce, .6);
    if (x.t.role === 'carb') carb = 1;
  }
  const over = s.p > 55 ? 55 / s.p : 1; // protein past 55g in one sitting earns nothing extra
  const score = good * over + Math.min(s.fi, 12) * .8 + produce * 6 + carb * 2.5
    - Math.max(0, s.sf - 4) * .7 - Math.max(0, s.na - 800) / 1000 * 9 - Math.max(0, s.na - 1800) / 1000 * 10 - s.as * .3 - s.cal * .012;
  return { score, sum: s };
}

const best = (list, n, f) => [...list].sort((a, b) => f(b) - f(a)).slice(0, n);

// Tries the sensible plates a hall can make and keeps the best one.
export function bestTray(entries) {
  const of = r => entries.filter(x => x.t.known && x.t.role === r && x.it.cal > 0);
  const one = x => trayScore([{ x, q: 1 }]).score;
  const prot = best(of('protein'), 9, one);
  const green = best([...of('veg'), ...of('fruit')], 6, one);
  const carbs = best(of('carb'), 5, one);
  const mains = [];
  prot.forEach((a, i) => {
    for (const q of [1, 2]) {
      mains.push([{ x: a, q }]);
      for (const b of prot.slice(i + 1)) for (const r of [1, 2]) mains.push([{ x: a, q }, { x: b, q: r }]);
    }
  });
  const sides = [[]];
  green.forEach((a, i) => {
    sides.push([{ x: a, q: 1 }], [{ x: a, q: 2 }]);
    for (const b of green.slice(i + 1)) sides.push([{ x: a, q: 1 }, { x: b, q: 1 }]);
  });
  let top = null;
  for (const m of mains) for (const g of sides) for (const c of [null, ...carbs]) {
    const picks = c ? [...m, ...g, { x: c, q: 1 }] : [...m, ...g];
    const r = trayScore(picks);
    if (r.sum.cal <= RULES.calCap && (!top || r.score > top.score)) top = { ...r, picks };
  }
  return top;
}

// 0-10. Rewards protein and fiber, punishes frying, salt, saturated fat and sugar.
export function health(it, t) {
  let h = 4.5 + t.share * 8 + Math.min(2, it.fi * .4);
  if (t.role === 'veg' || t.role === 'fruit') h += 2;
  if (t.fried) h -= 2.5;
  if (t.processed) h -= 1.5;
  h -= Math.max(0, it.sf - 4) * .35 + Math.max(0, it.na - 600) / 300 + it.as / 6 + Math.max(0, it.cal - 450) / 120;
  return Math.max(0, Math.min(10, h));
}

// Starting guesses for taste, 0-10. First match wins; hearts override.
const TASTE = [
  [/steak|carne asada|brisket|barbacoa|carnitas|birria|prime rib/i, 9.5],
  [/huli huli|butter chicken|tikka|teriyaki|orange chicken|bulgogi|korean/i, 9],
  [/chicken.*(jalapeno|parm|stir fry|curry|tinga|fajita|shawarma|marsala|feta)|thai|lamb|gyro/i, 8.5],
  [/salmon|shrimp|wings|\btaco|burrito|quesadilla|fajita|pulled pork/i, 8.5],
  [/lasagna|ziti|carbonara|mac(aroni)? (&|and|n)|pizza|hamburger|(?<!veg.*)\bburger$|breaded chicken|stir fry/i, 8],
  [/chicken/i, 7.5], [/tenderloin|roast beef|pot roast|turkey|pork|\bham\b/i, 7],
  [/sausage|bacon|omelet|skillet|burrito|quiche/i, 7],
  [/berries|strawberr|pineapple|mango|melon/i, 7],
  [/potato|fries|fried rice|cilantro.*rice|noodle|pancake|waffle|french toast|naan/i, 6.5],
  [/roasted|garlic|grilled/i, 6.5], [/\begg|yogurt|parfait|pasta|penne|beans/i, 6],
  [/tikkis|vegan|veggie|vegetarian|tofu/i, 4.5], [/mixed vegetables|plain|steamed|grits/i, 4],
];
export const taste = n => (TASTE.find(([rx]) => rx.test(n)) || [0, 5])[1];

export function tastyList(entries, loved) {
  const out = [];
  for (const x of entries) {
    if (!x.t.known || ['condiment', 'dessert', 'bread'].includes(x.t.role) || x.it.cal < 20) continue;
    const love = loved.has(key(x.it.n)), h = health(x.it, x.t);
    if (h < 4 && !love) continue; // tasty does not excuse everything
    const tt = love ? 11 : taste(x.it.n);
    const main = x.t.role === 'protein' ? 1 : .72;
    out.push({ ...x, h, love, score: tt ** .6 * Math.max(h, love ? 4 : 0) ** .4 * main });
  }
  return out.sort((a, b) => b.score - a.score);
}

// Everything the app shows for one hall at one meal.
export function rateHall(entries, loved = new Set(), hidden = new Set()) {
  const seen = new Set(), all = [];
  for (const { it, st } of entries) {
    const k = key(it.n);
    if (seen.has(k)) continue;
    seen.add(k);
    all.push({ it, st, t: classify(it), hidden: hidden.has(k) });
  }
  const pool = all.filter(x => !x.hidden);
  const tray = bestTray(pool), tasty = tastyList(pool, loved).slice(0, 4);
  const w = [1, .8, .6, .4];
  return {
    all, tray, tasty,
    macro: tray ? Math.max(0, tray.score) : 0,
    yum: tasty.reduce((s, x, i) => s + x.score * w[i], 0) / 2.8,
    unknown: pool.filter(x => !x.t.known && x.t.role !== 'dessert' && x.t.role !== 'condiment'),
  };
}
