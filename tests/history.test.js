import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// Two "phones": swap the backing map to change phone.
let store = new Map();
globalThis.localStorage = {
  getItem: (k) => store.get(k) ?? null,
  setItem: (k, v) => store.set(k, String(v)),
};
const S = await import('../js/storage.js');
const { generateShifts, minutesByPerson } = await import('../js/core/engine.js');
const { generateLinked } = await import('../js/core/linked.js');
const { dawnRecord } = await import('../js/core/dawn.js');
const { toSummaryText, toWhatsAppText } = await import('../js/share.js');
const { todayISO } = await import('../js/core/time.js');

beforeEach(() => (store = new Map()));

const iso = (daysAgo) => todayISO(new Date(Date.now() - daysAgo * 86400000));
const ids = () => S.getPeople().map((p) => p.id);
const add = (...names) => names.forEach((n) => S.addPerson(n));
/** What "אשר ושמור" does. */
function approve(daysAgo = 0, dawn = false) {
  const cfg = { type: 'sg', date: iso(daysAgo), start: '20:00', end: '08:00', mode: 'single', peopleIds: ids(), exceptions: [], seed: daysAgo + 1 };
  let res;
  if (dawn) {
    const r = generateLinked(cfg, { date: cfg.date, start: '05:30', end: '07:00', others: 2, peopleIds: ids(), guardFromGroup: true, sleepGapMin: 60 },
      Object.fromEntries(S.getPeople().map((p) => [p.id, p])));
    res = { kind: 'shifts', schedule: r.schedule, issues: r.issues, dawn: r.dawn, dawnIssues: r.dawnIssues };
    S.addHistory({ scheduleId: r.dawn.id, type: 'dawn', date: cfg.date, minutesByPerson: dawnRecord(r.dawn) });
  } else res = { kind: 'shifts', ...generateShifts(cfg) };
  res.schedule.id += `_${daysAgo}${dawn ? 'd' : ''}`;
  S.addHistory({ scheduleId: res.schedule.id, type: 'sg', date: cfg.date, minutesByPerson: minutesByPerson(res.schedule) });
  S.addToArchive(res);
  return res;
}

test('archive: full list kept with its names; approving again replaces it; old ones expire', () => {
  add('דני', 'יוסי');
  const r = approve(1);
  S.addToArchive(r);
  assert.equal(S.getArchive().length, 1);
  const [first] = ids();
  S.removePerson(first);
  assert.equal(S.getArchive()[0].names[first], 'דני');
  approve(61);
  approve(0);
  assert.equal(S.getArchive().filter((e) => e.result.schedule.date === iso(61)).length, 0);
  assert.equal(S.getArchive().length, 2);
});

test('archive: deleting a list also removes its minutes and its standby', () => {
  add('דני', 'יוסי', 'אבי', 'משה');
  const r = approve(0, true);
  approve(1);
  assert.equal(S.getHistory().length, 3);
  S.removeFromArchive(r.schedule.id);
  assert.equal(S.getArchive().length, 1);
  assert.deepEqual(S.getHistory().map((h) => h.date), [iso(1)]);
});

test('archive: full storage drops the oldest lists instead of failing', () => {
  add('דני', 'יוסי');
  for (let d = 10; d > 0; d--) approve(d);
  const real = localStorage.setItem;
  const limit = store.get('gr.archive.v1').length;
  localStorage.setItem = (k, v) => { if (v.length > limit) throw new Error('quota'); real(k, v); };
  try { approve(0); } finally { localStorage.setItem = real; }
  const dates = S.getArchive().map((e) => e.result.schedule.date);
  assert.ok(dates.includes(iso(0)) && dates.length < 11);
});

test('handoff: to an empty phone, then back, nothing lost or doubled', () => {
  add('דני', 'יוסי', 'אבי');
  approve(2, true);
  const mine = store;
  const file = S.exportHandoff();
  assert.ok(S.isHandoff(file) && !S.isHandoff(S.exportAll()) && !S.isHandoff('x'));

  store = new Map();
  assert.deepEqual(S.importHandoff(file), { people: 3, lists: 1 });
  assert.deepEqual(S.importHandoff(file), { people: 0, lists: 0 });
  assert.equal(S.getHistory().length, 2);
  add('חדש');
  approve(0);
  const back = S.exportHandoff();

  store = mine;
  assert.deepEqual(S.importHandoff(back), { people: 1, lists: 1 });
  assert.equal(S.getArchive().length, 2);
  assert.equal(S.getHistory().length, 3);
});

test('handoff: same names on both phones are matched, own data stays', () => {
  add('דני', 'יוסי');
  approve(1, true);
  const file = S.exportHandoff();
  store = new Map();
  add('יוסי', 'רון');
  S.updatePerson(ids()[0], { isCommander: true });
  const [yossi] = ids();
  approve(0);
  const r = S.importHandoff(file);
  assert.deepEqual(r, { people: 1, lists: 1 });
  assert.equal(S.getPeople().filter((p) => p.name === 'יוסי').length, 1);
  assert.ok(S.getPeople().find((p) => p.id === yossi).isCommander);
  assert.ok(S.getHistory().every((h) => yossi in h.minutesByPerson));
  const known = new Set(ids());
  const e = S.getArchive().find((x) => x.result.dawn);
  assert.ok(e.result.schedule.sections[0].slots.every((s) => known.has(s.personId)));
  assert.ok(e.result.schedule.constraints.dawn.group.every((id) => known.has(id)));
  assert.equal(e.names[yossi], 'יוסי');
});

test('handoff: malformed or hostile entries are dropped', () => {
  add('דני');
  approve(0);
  const d = JSON.parse(S.exportHandoff());
  const bad = '"><img src=x onerror=alert(1)>';
  d.people.push({ id: bad, name: 'x' }, null, { id: 'ok1' });
  d.history.push({ scheduleId: 'h1', type: 'sg', date: bad, minutesByPerson: {} }, { scheduleId: 'h2', type: 'zz', date: iso(0), minutesByPerson: {} });
  d.archive.push({ id: bad, savedAt: 1, names: {}, result: {} }, { id: 'a', savedAt: 1, names: {}, result: { kind: 'dawn', roster: { id: 'r', type: 'dawn', date: iso(0), start: bad, end: '07:00', commanderId: 'q', memberIds: [] } } });
  d.settings.dawn.start = bad;
  store = new Map();
  assert.deepEqual(S.importHandoff(JSON.stringify(d)), { people: 1, lists: 1 });
  assert.ok(![...store.values()].join().includes('onerror'));
});

test('summary text: lists first, then totals per person', () => {
  add('דני', 'יוסי', 'אבי', 'משה');
  const r = approve(0, true);
  const nameOf = (id) => S.getPeople().find((p) => p.id === id).name;
  const t = toSummaryText([toWhatsAppText(r, nameOf)], S.getHistory(), nameOf, 7);
  assert.ok(t.startsWith('*שמירת ש.ג.*'));
  assert.match(t, /\*סך הכל ב-7 הימים האחרונים\*/);
  assert.match(t, /דני: 3 שעות/);
  assert.equal((t.match(/כוננות ×1/g) || []).length, 3);
});
