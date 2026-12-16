import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateLinked } from '../js/core/linked.js';
import { generateShifts, swapSlots } from '../js/core/engine.js';
import { dawnWindow, dawnFault } from '../js/core/dawn.js';

const people = { c1: { isCommander: true }, c2: { isCommander: true }, s1: {}, s2: {}, s3: {}, s4: {}, s5: {}, s6: {}, s7: {} };
const ids = Object.keys(people);
const shifts = (o = {}) => ({ type: 'mishtach', date: '2026-12-02', start: '20:00', end: '08:00', mode: 'single', peopleIds: ids, exceptions: [], seed: 1, ...o });
const dawnCfg = (o = {}) => ({ date: '2026-12-02', start: '05:30', end: '07:00', others: 5, peopleIds: ids, guardFromGroup: true, sleepGapMin: 240, ...o });
const D = 1770, E = 1860; // 05:30–07:00 next day
const slotsOf = (r) => r.schedule.sections.flatMap((s) => s.slots);
const groupOf = (r) => [r.dawn.commanderId, ...r.dawn.memberIds];
const during = (s) => s.start < E && s.end > D;
const warns = (r) => r.issues.filter((i) => i.severity === 'warn').map((i) => i.code);

test('linked: guard during standby is in the group, and the group sleeps 4h before it', () => {
  for (let seed = 0; seed < 25; seed++) {
    const r = generateLinked(shifts({ seed }), dawnCfg(), people);
    const g = groupOf(r);
    assert.deepEqual(warns(r), []);
    assert.equal(new Set(g).size, 6);
    for (const s of slotsOf(r)) {
      if (during(s)) assert.ok(g.includes(s.personId));
      else if (g.includes(s.personId) && s.end <= D) assert.ok(D - s.end >= 240);
      assert.equal((s.end - s.start) % 5, 0);
    }
    const L = slotsOf(r).map((s) => s.end - s.start);
    assert.ok(Math.max(...L) - Math.min(...L) <= 5); // the rules do not cost evenness
  }
});

test('linked: each rule can be switched off on its own', () => {
  for (let seed = 0; seed < 15; seed++) {
    const noGuard = generateLinked(shifts({ seed }), dawnCfg({ guardFromGroup: false, sleepGapMin: 60 }), people);
    const g = groupOf(noGuard);
    assert.deepEqual(warns(noGuard), []);
    assert.ok(slotsOf(noGuard).filter(during).every((s) => !g.includes(s.personId))); // not in two places
    const noSleep = generateLinked(shifts({ seed }), dawnCfg({ sleepGapMin: 0, others: 7 }), people);
    assert.deepEqual(warns(noSleep), []); // almost everybody is in the group: only possible without the gap
  }
});

test('linked: rotating day/night sections', () => {
  for (let seed = 0; seed < 8; seed++) {
    const r = generateLinked(shifts({
      seed, start: '11:00', end: '11:00', mode: 'rotate',
      sections: [{ id: 'a', name: 'א', start: '11:00', end: '23:00' }, { id: 'b', name: 'ב', start: '23:00', end: '11:00' }],
    }), dawnCfg(), people);
    assert.deepEqual(warns(r), []);
  }
});

test('linked: group adapts when fairness alone cannot satisfy the rules', () => {
  // The only people on this post did many standbys recently, so fairness would never pick them.
  const post = ['s1', 's2', 's3', 's4', 's5'];
  const counts = Object.fromEntries(post.map((id) => [id, 5]));
  const more = { ...people, x1: {}, x2: {}, x3: {} };
  const r = generateLinked(shifts({ peopleIds: post }), dawnCfg({ peopleIds: Object.keys(more) }), more, {}, counts);
  assert.deepEqual(warns(r), []);
});

test('linked: a fixed slot during the standby puts that person in the group', () => {
  const exceptions = [{ personId: 's3', kind: 'fixedSlot', from: '05:30', to: '07:00' }];
  const r = generateLinked(shifts({ exceptions }), dawnCfg(), people, {}, { s3: 9 });
  assert.ok(groupOf(r).includes('s3'));
  assert.ok(!warns(r).some((c) => c.startsWith('dawn_')));
});

test('linked: impossible sleep gap still gives a full list, with warnings', () => {
  const few = ['c1', 's1', 's2'];
  const r = generateLinked(shifts({ peopleIds: few }), dawnCfg({ peopleIds: few, others: 2, sleepGapMin: 600 }), people);
  assert.ok(warns(r).includes('dawn_sleep'));
  assert.equal(slotsOf(r).reduce((m, s) => m + s.end - s.start, 0), 720);
});

test('linked: manual swap is re-checked; a list without standby has no such rules', () => {
  const r = generateLinked(shifts(), dawnCfg(), people);
  const sl = slotsOf(r), g = groupOf(r);
  const a = sl.findIndex(during), b = sl.findIndex((s) => !g.includes(s.personId));
  assert.ok(swapSlots(r.schedule, [0, a], [0, b]).some((i) => i.code === 'dawn_guard_outside'));
  const plain = generateShifts(shifts());
  assert.equal(plain.schedule.constraints.dawn, null);
  assert.deepEqual(plain.issues, []);
});

test('linked: window and fault helpers', () => {
  assert.deepEqual(dawnWindow(1200, 1920, '05:30', '07:00'), { start: D, end: E });
  assert.deepEqual(dawnWindow(360, 1080, '05:30', '07:00'), { start: 330, end: 420 }); // list starts mid-standby
  assert.deepEqual(dawnWindow(1200, 1440, '05:30', '07:00'), { start: D, end: E }); // after the list ends
  const d = { start: D, end: E, group: ['a'], guardFromGroup: true, sleepGap: 240 };
  assert.equal(dawnFault({ start: 1400, end: 1530, personId: 'a' }, d), null); // exactly 4h
  assert.equal(dawnFault({ start: 1400, end: 1535, personId: 'a' }, d).gap, 235);
  assert.equal(dawnFault({ start: E, end: 1920, personId: 'a' }, d), null); // after the standby
});

test('linked: bad input is reported, not thrown', () => {
  assert.equal(generateLinked(shifts(), dawnCfg({ peopleIds: [] }), people).schedule, null);
  assert.equal(generateLinked(shifts(), dawnCfg({ start: 'x' }), people).issues[0].code, 'bad_time');
});
