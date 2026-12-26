import { rateHall, key, RULES } from './score.js';

const $ = id => document.getElementById(id);
const TZ = 'America/Indiana/Indianapolis';
const MEALS = ['Breakfast', 'Lunch', 'Dinner'];
const url = new URLSearchParams(location.search);          // ?now=... and ?data=... are for testing
const now = () => url.has('now') ? new Date(url.get('now')) : new Date();
const DATA = /^[\w.-]+\.json$/.test(url.get('data') || '') ? 'data/' + url.get('data') : 'data/menu.json';
const load = k => { try { return new Set(JSON.parse(localStorage.getItem(k)) || []); } catch { return new Set(); } };
const loved = load('loved'), hidden = load('hidden');
let menu = null, day = null, meal = null, today = null, loadedAt = 0;

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) k === 'onclick' ? (e.onclick = v) : v !== undefined && e.setAttribute(k, v);
  e.append(...kids.flat().filter(x => x !== null && x !== undefined && x !== false));
  return e;
}
const svg = d => { const s = el('span'); s.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`; return s.firstChild; };
const HEART = 'M12 20.5S3.5 15.6 3.5 9.3A4.6 4.6 0 0 1 12 6.9a4.6 4.6 0 0 1 8.5 2.4c0 6.3-8.5 11.2-8.5 11.2z';
const HIDE = 'M4 4l16 16M9.9 5.2A10 10 0 0 1 12 5c6 0 9.5 7 9.5 7a17 17 0 0 1-3 3.8M6.3 6.8A16 16 0 0 0 2.5 12S6 19 12 19a9.600 9.600 0 0 0 4.600-1.200';
const isoDay = d => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
const dayName = (iso, long) => {
  if (iso === today) return 'Today';
  const d = new Date(iso + 'T12:00:00Z');
  if ((d - new Date(today + 'T12:00:00Z')) === 864e5 && !long) return 'Tomorrow';
  return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: long ? 'long' : 'short', month: long ? 'long' : 'short', day: 'numeric' }).format(d);
};
const clock = t => new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }).format(new Date(t)).replace(':00', '');
const mealsOf = (name, start) => {
  if (/brunch/i.test(name)) return ['Breakfast', 'Lunch'];
  if (/breakfast/i.test(name)) return ['Breakfast'];
  return /lunch/i.test(name) ? ['Lunch'] : /dinner|supper/i.test(name) ? ['Dinner'] : [];
};

// Which halls serve this meal, using late lunch once regular lunch is over.
function hallsFor(d, m) {
  const t = now(), out = [];
  for (const [hall, all] of Object.entries(menu.days[d] || {})) {
    const s = all.filter(x => mealsOf(x.name).includes(m)).sort((a, b) => new Date(a.start) - new Date(b.start));
    if (!s.length) continue;
    const session = s.find(x => new Date(x.end) > t);
    const use = session || s[0];
    const r = rateHall(use.items.map(([id, st]) => ({ it: menu.items[id], st })).filter(x => x.it), loved, hidden);
    out.push({ hall, ...r, done: !session, hours: s.map(x => `${clock(x.start)}–${clock(x.end)}`).join(', '), open: new Date(use.start) <= t && t < new Date(use.end) });
  }
  if (out.every(h => h.done)) out.forEach(h => { h.done = false; h.past = true; });
  return out;
}
const hasFood = d => Object.keys(menu.days[d] || {}).length > 0;

function pickDefault() { // the meal being served now, or the next one coming up
  const t = now();
  for (const d of Object.keys(menu.days).sort()) {
    if (d < today) continue;
    for (const m of MEALS)
      if (Object.values(menu.days[d]).flat().some(x => mealsOf(x.name).includes(m) && new Date(x.end) > t)) {
        // stay on an empty today (breaks) so it is clear nothing is open
        if (d !== today && !hasFood(today)) { day = today; meal = m; } else { day = d; meal = m; }
        return;
      }
  }
  day = today; meal = 'Lunch';
}

function toggle(set, other, name) {
  const k = key(name);
  set.has(k) ? set.delete(k) : (set.add(k), other.delete(k));
  try { localStorage.setItem('loved', JSON.stringify([...loved])); localStorage.setItem('hidden', JSON.stringify([...hidden])); } catch {}
  const open = [...document.querySelectorAll('details[open]')].map(d => d.dataset.hall), y = scrollY;
  render();
  document.querySelectorAll('details').forEach(d => { d.open = open.includes(d.dataset.hall); });
  scrollTo(0, y);
}
function food(x, q) {
  const { it, t } = x, k = key(it.n), on = loved.has(k), off = hidden.has(k);
  const tag = t.chicken === 'breast' ? 'Chicken breast' : t.chicken === 'lean' ? 'Lean chicken' : t.fried && t.known ? ['Fried'] : t.lean ? 'Lean protein' : '';
  const info = t.known ? [it.s, Math.round(it.cal * (q || 1)) + ' cal'].filter(Boolean).join(', ') : 'Macros unknown';
  return el('li', { class: 'food' + (off ? ' off' : '') },
    el('div', { class: 't' }, el('div', { class: 'n' }, (q > 1 ? q + ' × ' : '') + it.n),
      el('div', { class: 'm' }, tag && el('span', { class: Array.isArray(tag) ? 'tag bad' : 'tag' }, tag + ' '), info)),
    t.known && el('div', { class: 'p' }, Math.round(it.p * (q || 1)) + 'g'),
    el('button', { class: 'act heart' + (on ? ' on' : ''), 'aria-pressed': on, 'aria-label': 'Love ' + it.n, onclick: () => toggle(loved, hidden, it.n) }, svg(HEART)),
    el('button', { class: 'act' + (off ? ' on' : ''), 'aria-pressed': off, 'aria-label': 'Never suggest ' + it.n, onclick: () => toggle(hidden, loved, it.n) }, svg(HIDE)));
}
const status = h => h.past ? `Served ${h.hours}` : h.done ? `Closed for this meal (${h.hours})` : h.open ? `Open now, ${h.hours}` : h.hours;
const unknownLine = h => {
  const u = h.unknown.filter(x => /chicken|turkey|steak|beef|fish|salmon|shrimp|pork|bar$|station|skillet/i.test(x.it.n));
  return u.length ? el('p', { class: 'unk' }, 'Also there, macros unknown: ' + u.map(x => x.it.n).join(', ')) : null;
};
const totals = s => el('div', { class: 'totals' },
  ...[[Math.round(s.p) + 'g', 'protein'], [Math.round(s.cal), 'cal'], [Math.round(s.c) + 'g', 'carbs'], [Math.round(s.f) + 'g', 'fat'], [Math.round(s.na), 'mg sodium']]
    .map(([v, l]) => el('span', {}, el('b', {}, String(v)), ' ' + l)));

function render() {
  $('days').replaceChildren(...[...new Set([today, ...Object.keys(menu.days)])].filter(d => d >= today && (d === today || hasFood(d))).sort()
    .map(d => el('button', { 'aria-pressed': d === day, onclick: () => { day = d; render(); scrollTo(0, 0); } }, dayName(d))));
  $('meals').replaceChildren(...MEALS.map(m => el('button', { 'aria-pressed': m === meal, onclick: () => { meal = m; render(); scrollTo(0, 0); } }, m)));
  const out = [], age = now() - new Date(menu.generated);
  if (!menu.days[today]) out.push(el('p', { class: 'warn' }, "Today's menu hasn't loaded. Check your connection and reopen the app."));
  else if (age > 40 * 36e5) out.push(el('p', { class: 'warn' }, `Menus last updated ${dayName(isoDay(new Date(menu.generated)), true)}. Today's may have changed.`));

  const halls = hallsFor(day, meal);
  if (!halls.length) {
    const next = Object.keys(menu.days).sort().find(d => d > day && hasFood(d));
    out.push(el('div', { class: 'msg' }, el('b', {}, hasFood(day) ? `No ${meal.toLowerCase()} ${day === today ? 'today' : 'that day'}` : 'Dining courts are closed'),
      hasFood(day) ? 'Try another meal.' : next ? `Next posted menu: ${dayName(next, true)}` : 'No upcoming menus are posted yet.',
      !hasFood(day) && next && el('div', {}, el('button', { class: 'btn', onclick: () => { day = next; meal = MEALS.find(m => hallsFor(next, m).length) || meal; render(); } }, 'See that menu'))));
  } else {
    const rank = f => [...halls].sort((a, b) => a.done - b.done || b[f] - a[f]);
    const byMacro = rank('macro'), M = byMacro[0], Y = rank('yum')[0];
    if (M.tray) out.push(el('section', { class: 'pick macro' }, el('h2', {}, 'Best macros'), el('div', { class: 'hall' }, M.hall), el('div', { class: 'sub' }, status(M)),
      totals(M.tray.sum), el('ul', {}, M.tray.picks.map(p => food(p.x, p.q))), unknownLine(M)));
    if (Y.tasty.length) out.push(el('section', { class: 'pick' }, el('h2', {}, 'Tasty and still healthy'), el('div', { class: 'hall' }, Y.hall), el('div', { class: 'sub' }, status(Y)),
      el('ul', { style: 'margin-top:12px' }, Y.tasty.map(x => food(x))), Y !== M && unknownLine(Y)));
    out.push(el('h3', {}, 'All halls by macros'));
    for (const h of byMacro) out.push(el('details', { 'data-hall': h.hall },
      el('summary', {}, el('div', { class: 't' }, el('b', {}, h.hall), el('span', { class: 'sub' }, status(h))),
        el('div', { class: 'p' }, h.tray ? Math.round(h.tray.sum.p) + 'g protein' : 'No tray', h.tray && el('div', { class: 'sub' }, Math.round(h.tray.sum.cal) + ' cal'))),
      h.tray && el('p', { class: 'sub' }, 'Best tray: ' + h.tray.picks.map(p => (p.q > 1 ? p.q + ' × ' : '') + p.x.it.n).join(', ')),
      el('ul', {}, h.all.filter(x => x.t.role !== 'condiment').sort((a, b) => b.t.known - a.t.known || (b.it.p || 0) - (a.it.p || 0)).map(x => food(x)))));
  }
  out.push(el('footer', {}, `Trays stay under ${RULES.calCap} calories. Heart foods you like and hide ones you don't; both picks adjust. Nutrition comes from Purdue Dining, and taste starts as a guess. Updated ${new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(menu.generated))}. Not affiliated with Purdue.`));
  $('main').replaceChildren(...out);
}

async function refresh() {
  try {
    const r = await fetch(DATA, { cache: 'no-cache' });
    if (!r.ok) throw new Error(r.status);
    const fresh = await r.json();
    const changed = !menu || fresh.generated !== menu.generated || today !== isoDay(now());
    loadedAt = Date.now();
    if (!changed) return;
    menu = fresh;
  } catch {
    if (!menu) { $('main').replaceChildren(el('div', { class: 'msg' }, el('b', {}, "Couldn't load the menus"), 'Check your connection.', el('div', {}, el('button', { class: 'btn', onclick: refresh }, 'Try again')))); return; }
  }
  const t = isoDay(now());
  if (t !== today || !day) { today = t; pickDefault(); }
  render();
}
// iPhones keep home-screen apps frozen in the background, so re-check on every return.
let leftAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { leftAt = Date.now(); return; }
  if (menu && Date.now() - leftAt > 20 * 6e4) { today = isoDay(now()); pickDefault(); render(); scrollTo(0, 0); }
  if (Date.now() - loadedAt > 10 * 6e4) refresh();
});
refresh();
if ('serviceWorker' in navigator && !url.has('data')) navigator.serviceWorker.register('sw.js');
