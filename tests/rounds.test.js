import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateShifts, minutesByPerson, swapSlots } from '../js/core/engine.js';
import { generateLinked } from '../js/core/linked.js';

const ids = (n) => Array.from({ length: n }, (_, i) => `p${i}`);
const cfg = (o = {}) => ({ type: 'sg', date: '2026-12-16', start: '20:00', end: '08:00', mode: 'single', peopleIds: ids(9), exceptions: [], seed: 1, rounds: 2, ...o });
const slotsOf = (r) => r.schedule.sections.flatMap((s) => s.slots);
const warns = (r) => r.issues.filter((i) => i.severity === 'warn').map((i) => i.code);
const countOf = (r) => slotsOf(r).reduce((m, s) => ((m[s.personId] = (m[s.personId] || 0) + 1), m), {});
const spread = (v) => Math.max(...v) - Math.min(...v);

test('rounds: 9 people x 2 shifts of 40 min, in full rotation', () => {
  const r = generateShifts(cfg());
  const sl = slotsOf(r);
  assert.equal(sl.length, 18);
  assert.ok(sl.every((s) => s.end - s.start === 40));
  for (let i = 0; i < 9; i++) assert.equal(sl[i].personId, sl[i + 9].personId);
  assert.deepEqual(r.issues, []);
});

test('rounds: totals stay within 5 min, whatever the split and the history', () => {
  for (const n of [4, 5, 7, 8, 11, 13])
    for (const rounds of [1, 2, 3, 5]) {
      const r = generateShifts(cfg({ peopleIds: ids(n), rounds, seed: n * rounds }), { p0: 0, p1: 300, p2: 90 });
      assert.ok(Object.values(countOf(r)).every((c) => c === rounds), `${n}x${rounds}`);
      assert.ok(spread(Object.values(minutesByPerson(r.schedule))) <= 5, `${n}x${rounds}`);
      assert.ok(spread(slotsOf(r).map((s) => s.end - s.start)) <= 5);
      let t = r.schedule.start;
      for (const s of slotsOf(r)) { assert.equal(s.start, t); assert.equal((s.end - s.start) % 5, 0); t = s.end; }
      assert.equal(t, r.schedule.end);
      assert.deepEqual(warns(r), []);
    }
});

test('rounds: a partly unavailable person still gets all shifts, not back to back', () => {
  for (let seed = 0; seed < 10; seed++) {
    const r = generateShifts(cfg({ seed, exceptions: [{ personId: 'p0', kind: 'unavailable', from: '20:00', to: '02:00' }] }));
    assert.deepEqual(warns(r), []);
    assert.equal(countOf(r).p0, 2);
  }
});

test('rounds: with sections, the count applies inside each section', () => {
  const sections = [{ id: 'a', name: 'א', start: '20:00', end: '02:00' }, { id: 'b', name: 'ב', start: '02:00', end: '08:00' }];
  const rot = generateShifts(cfg({ mode: 'rotate', sections, peopleIds: ids(6) }));
  assert.ok(Object.values(countOf(rot)).every((c) => c === 4));
  assert.deepEqual(warns(rot), []);
  const sep = generateShifts(cfg({ mode: 'separate', peopleIds: [], sections: sections.map((s, i) => ({ ...s, peopleIds: ids(8).slice(i * 4, i * 4 + 4) })) }));
  assert.ok(Object.values(countOf(sep)).every((c) => c === 2));
  assert.deepEqual(warns(sep), []);
});

test('rounds: fixed length is per shift; fixed slot is that person\'s only shift', () => {
  const len = generateShifts(cfg({ exceptions: [{ personId: 'p0', kind: 'fixedLength', lengthMin: 20 }] }));
  assert.deepEqual(slotsOf(len).filter((s) => s.personId === 'p0').map((s) => s.end - s.start), [20, 20]);
  const slot = generateShifts(cfg({ exceptions: [{ personId: 'p0', kind: 'fixedSlot', from: '23:00', to: '00:00' }] }));
  assert.equal(countOf(slot).p0, 1);
  assert.deepEqual(warns(slot), []);
  assert.ok(spread(Object.entries(minutesByPerson(slot.schedule)).filter(([id]) => id !== 'p0').map(([, m]) => m)) <= 15);
});

test('rounds: a swap that puts one person twice in a row is flagged', () => {
  const r = generateShifts(cfg());
  const sl = slotsOf(r);
  const second = sl.findIndex((s, i) => i > 0 && s.personId === sl[0].personId);
  assert.ok(swapSlots(r.schedule, [0, 1], [0, second]).some((i) => i.code === 'back_to_back'));
});

test('rounds: together with dawn standby', () => {
  const people = Object.fromEntries(ids(12).map((id, i) => [id, { isCommander: i < 2 }]));
  const dawn = { date: '2026-12-16', start: '05:30', end: '07:00', others: 5, peopleIds: ids(12), guardFromGroup: true, sleepGapMin: 240 };
  for (const n of [9, 12]) {
    let bad = 0, t0 = Date.now();
    for (let seed = 0; seed < 10; seed++) bad += warns(generateLinked(cfg({ seed, peopleIds: ids(n) }), { ...dawn, peopleIds: ids(n) }, people)).length;
    console.log(`n=${n}: ${bad} warnings, ${(Date.now() - t0) / 10}ms avg`);
    assert.equal(bad, 0);
  }
});
