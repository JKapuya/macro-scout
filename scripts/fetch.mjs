// Pulls menus from Purdue's public feed and writes docs/data/menu.json.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const API = 'https://api.hfs.purdue.edu/menus/v3/GraphQL';
export const HALLS = ['Earhart', 'Hillenbrand', 'Wiley', 'Windsor']; // Ford is left out on purpose
const OUT = new URL('../docs/data/menu.json', import.meta.url);
const NEAR = 8;   // always fetch this many days
const FAR = 35;   // over a break, look this far ahead for the next open day
const QUERY = `query($d:Date!){diningCourts{name dailyMenu(date:$d){meals{name status startTime endTime
 stations{name items{item{itemId name traits{name} nutritionFacts{name value label}}}}}}}}`;

export const todayInIndiana = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Indiana/Indianapolis' }).format(now);
export const addDays = (iso, n) =>
  new Date(Date.parse(iso + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);

const FACTS = { cal: 'Calories', p: 'Protein', f: 'Total fat', sf: 'Saturated fat', na: 'Sodium',
  c: 'Total Carbohydrate', fi: 'Dietary Fiber', as: 'Added Sugar' };

function cleanItem(raw) {
  const facts = Object.fromEntries((raw.nutritionFacts || []).map(x => [x.name, x]));
  const num = k => {
    const x = facts[k];
    if (!x) return null;
    if (typeof x.value === 'number') return Math.round(x.value * 10) / 10;
    const m = /[\d.]+/.exec(x.label || '');
    return m ? Number(m[0]) : null;
  };
  const item = { n: raw.name.replace(/^\s*parstock\s+(earhart|ear|hillenbrand|wiley|windsor)?\b/i, '').trim().replace(/\s+/g, ' ') };
  if ((raw.traits || []).some(t => t.name === 'Vegetarian')) item.veg = 1;
  if (num('Calories') !== null && num('Protein') !== null) {
    item.s = (facts['Serving Size']?.label || '').trim();
    for (const [k, name] of Object.entries(FACTS)) item[k] = num(name) ?? 0;
  }
  return item;
}

// Purdue sometimes types PM for AM (breakfast "8 PM to 9:30 AM"); a meal can't start after it ends.
export const fixStart = (start, end) =>
  Date.parse(start) > Date.parse(end) ? new Date(Date.parse(start) - 12 * 36e5).toISOString() : start;

export function cleanDay(data, items) {
  const halls = {};
  for (const court of data.diningCourts) {
    if (!HALLS.includes(court.name)) continue;
    const meals = [];
    for (const m of court.dailyMenu?.meals || []) {
      const list = [];
      for (const st of m.stations || []) for (const { item } of st.items) {
        items[item.itemId] = cleanItem(item);
        list.push([item.itemId, st.name]);
      }
      if (m.status === 'OPEN' && list.length && m.startTime && m.endTime)
        meals.push({ name: m.name, start: fixStart(m.startTime, m.endTime), end: m.endTime, items: list });
    }
    if (meals.length) halls[court.name] = meals;
  }
  return halls;
}

async function getDay(date) {
  for (let tryNo = 1; ; tryNo++) {
    try {
      const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: QUERY, variables: { d: date } }), signal: AbortSignal.timeout(60000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      if (!j.data?.diningCourts?.length) throw new Error('no data: ' + JSON.stringify(j.errors || '').slice(0, 200));
      return j.data;
    } catch (e) {
      if (tryNo === 3) throw e;
      await new Promise(ok => setTimeout(ok, tryNo * 4000));
    }
  }
}

async function main() {
  const today = todayInIndiana();
  const old = await readFile(OUT, 'utf8').then(JSON.parse).catch(() => ({ days: {}, items: {} }));
  const days = {}, items = {}, failed = [];
  async function load(date) {
    try { days[date] = cleanDay(await getDay(date), items); }
    catch (e) {
      failed.push(date);
      console.error(date, String(e));
      if (!old.days[date]) return;
      days[date] = old.days[date]; // keep the last good copy
      for (const meals of Object.values(days[date])) for (const m of meals)
        for (const [id] of m.items) items[id] ??= old.items[id];
    }
  }
  async function loadAll(from, to) { // three at a time, to be polite to Purdue
    const queue = Array.from({ length: to - from }, (_, i) => addDays(today, from + i));
    await Promise.all([1, 2, 3].map(async () => { while (queue.length) await load(queue.shift()); }));
  }
  const anyOpen = () => Object.values(days).some(d => Object.keys(d).length);
  await loadAll(0, NEAR);
  if (failed.length === NEAR) throw new Error('Purdue feed is down; leaving the old menu in place');
  if (!anyOpen()) {
    let n = NEAR;
    for (; n < FAR && !anyOpen(); n += 3) await loadAll(n, n + 3);
    // then fill in the week after the first open day, so reopening isn't cut short
    const first = Object.keys(days).sort().find(d => Object.keys(days[d]).length);
    if (first) await loadAll(n, Math.max(n, Math.round((Date.parse(first) - Date.parse(today)) / 864e5) + NEAR));
  }

  const sorted = Object.fromEntries(Object.entries(days).sort(([a], [b]) => a < b ? -1 : 1));
  await mkdir(new URL('.', OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify({ generated: new Date().toISOString(), days: sorted, items }));
  for (const [d, h] of Object.entries(sorted)) console.log(d, Object.keys(h).join(', ') || 'closed / not posted');
}
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) await main();
