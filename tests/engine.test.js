import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateShifts, swapSlots } from '../js/core/engine.js';
import { deriveSub, allocateCounts } from '../js/core/split.js';
import { parseHHMM, fmt } from '../js/core/time.js';

const ppl = (n) => Array.from({ length: n }, (_, i) => `p${i + 1}`);
const base = (over = {}) => ({
  type: 'sg', date: '2026-12-02', start: '22:00', end: '05:00', mode: 'single',
  peopleIds: ppl(8), minRestMin: 0, exceptions: [], seed: 42, ...over,
});
const lens = (sec) => sec.slots.map((s) => s.end - s.start);
const errors = (issues) => issues.filter((i) => i.severity === 'error');
const warns = (issues, code) => issues.filter((i) => i.code === code);

function assertTiles(schedule) {
  for (const sec of schedule.sections) {
    let t = sec.start;
    for (const s of sec.slots) {
      assert.equal(s.start, t, 'no gaps/overlaps');
      assert.equal((s.end - s.start) % 5, 0, 'multiple of 5');
      assert.ok(s.end > s.start);
      t = s.end;
    }
    assert.equal(t, sec.end);
  }
}

test('time parsing and midnight', () => {
  assert.equal(parseHHMM('05:30'), 330);
  assert.ok(Number.isNaN(parseHHMM('25:00')));
  assert.equal(fmt(1440 + 25), '00:25');
});

test('7h over 8 people -> 4x55 + 4x50, crossing midnight', () => {
  const { schedule, issues } = generateShifts(base());
  assert.equal(errors(issues).length, 0);
  assertTiles(schedule);
  const l = lens(schedule.sections[0]).sort();
  assert.deepEqual(l, [50, 50, 50, 50, 55, 55, 55, 55]);
  assert.equal(schedule.end - schedule.start, 420);
});

test('even split 7 people -> 60 each', () => {
  const { schedule } = generateShifts(base({ peopleIds: ppl(7) }));
  assert.deepEqual(lens(schedule.sections[0]), Array(7).fill(60));
});

test('+5 extras go to lowest history', () => {
  const history = { p1: 500, p2: 500, p3: 500, p4: 500 };
  const { schedule } = generateShifts(base(), history);
  for (const s of schedule.sections[0].slots) {
    const L = s.end - s.start;
    assert.equal(L, history[s.personId] ? 50 : 55);
  }
});

test('fixed length: rest split evenly', () => {
  const ex = [{ personId: 'p1', kind: 'fixedLength', lengthMin: 30 }];
  const { schedule } = generateShifts(base({ peopleIds: ppl(7), exceptions: ex }));
  assertTiles(schedule);
  const slots = schedule.sections[0].slots;
  assert.equal(slots.find((s) => s.personId === 'p1').end - slots.find((s) => s.personId === 'p1').start, 30);
  const others = slots.filter((s) => s.personId !== 'p1').map((s) => s.end - s.start);
  assert.ok(Math.max(...others) - Math.min(...others) <= 5);
  assert.equal(others.reduce((a, b) => a + b), 390);
});

test('fixed slot pinned, others around it', () => {
  const ex = [{ personId: 'p3', kind: 'fixedSlot', from: '02:00', to: '03:00' }];
  const { schedule, issues } = generateShifts(base({ exceptions: ex }));
  assert.equal(errors(issues).length, 0);
  assertTiles(schedule);
  const p3 = schedule.sections[0].slots.filter((s) => s.personId === 'p3');
  assert.equal(p3.length, 1);
  assert.equal(fmt(p3[0].start), '02:00');
  assert.equal(fmt(p3[0].end), '03:00');
});

test('unavailable window respected when feasible', () => {
  const ex = [{ personId: 'p1', kind: 'unavailable', from: '22:00', to: '04:00' }];
  for (let seed = 1; seed < 20; seed++) {
    const { schedule, issues } = generateShifts(base({ exceptions: ex, seed }));
    assert.equal(warns(issues, 'unavailable_violated').length, 0);
    const p1 = schedule.sections[0].slots.find((s) => s.personId === 'p1');
    assert.ok(p1.start >= parseHHMM('04:00') + 1440);
  }
});

test('infeasible unavailability -> full coverage + warning', () => {
  const ex = ['p1', 'p2'].map((id) => ({ personId: id, kind: 'unavailable', from: '04:00', to: '05:00' }));
  const { schedule, issues } = generateShifts(base({ peopleIds: ['p1', 'p2'], exceptions: ex }));
  assertTiles(schedule);
  assert.ok(warns(issues, 'unavailable_violated').length > 0);
});

test('fully unavailable person is auto-excluded', () => {
  const ex = [{ personId: 'p1', kind: 'unavailable', from: '21:00', to: '06:00' }];
  const { schedule, issues } = generateShifts(base({ exceptions: ex }));
  assert.ok(!schedule.sections[0].slots.some((s) => s.personId === 'p1'));
  assert.equal(warns(issues, 'auto_excluded').length, 1);
});

const dayNight = (over = {}) => base({
  start: '08:00', end: '08:00', mode: 'rotate', peopleIds: ppl(6),
  sections: [
    { id: 'd', name: 'יום', start: '08:00', end: '20:00' },
    { id: 'n', name: 'לילה', start: '20:00', end: '08:00' },
  ], ...over,
});

test('rotate mode: everyone once per section, same order', () => {
  const { schedule, issues } = generateShifts(dayNight());
  assert.equal(errors(issues).length, 0);
  assertTiles(schedule);
  const [d, n] = schedule.sections;
  assert.deepEqual(d.slots.map((s) => s.personId), n.slots.map((s) => s.personId));
  assert.deepEqual(lens(d), Array(6).fill(120));
});

test('rotate mode respects min rest when feasible', () => {
  const { issues } = generateShifts(dayNight({ minRestMin: 240 }));
  assert.equal(warns(issues, 'rest_violated').length, 0);
});

test('rotate mode: extras spread across sections', () => {
  // 7 people over 2 sections of 12h + 1h: 725 min/7 people per section.
  const { schedule } = generateShifts(dayNight({ peopleIds: ppl(7), sections: [
    { id: 'd', name: 'יום', start: '08:00', end: '20:05' },
    { id: 'n', name: 'לילה', start: '20:05', end: '08:00' },
  ] }));
  const total = {};
  for (const sec of schedule.sections) for (const s of sec.slots) total[s.personId] = (total[s.personId] || 0) + s.end - s.start;
  const v = Object.values(total);
  assert.ok(Math.max(...v) - Math.min(...v) <= 5);
});

test('separate mode: disjoint people, overlap is an error', () => {
  const sections = [
    { id: 'd', name: 'יום', start: '08:00', end: '20:00', peopleIds: ['p1', 'p2', 'p3'] },
    { id: 'n', name: 'לילה', start: '20:00', end: '08:00', peopleIds: ['p4', 'p5', 'p6'] },
  ];
  const { schedule } = generateShifts(dayNight({ mode: 'separate', sections }));
  assert.deepEqual(schedule.sections[1].slots.map((s) => s.personId).sort(), ['p4', 'p5', 'p6']);
  sections[1].peopleIds.push('p1');
  const bad = generateShifts(dayNight({ mode: 'separate', sections }));
  assert.equal(bad.schedule, null);
  assert.equal(errors(bad.issues)[0].code, 'separate_overlap');
});

test('exclude from section', () => {
  const ex = [{ personId: 'p1', kind: 'exclude', sectionId: 'n' }];
  const { schedule } = generateShifts(dayNight({ exceptions: ex }));
  assert.ok(schedule.sections[0].slots.some((s) => s.personId === 'p1'));
  assert.ok(!schedule.sections[1].slots.some((s) => s.personId === 'p1'));
});

test('sections that do not tile are an error', () => {
  const { schedule, issues } = generateShifts(dayNight({ sections: [
    { id: 'd', name: 'יום', start: '08:00', end: '19:00' },
    { id: 'n', name: 'לילה', start: '20:00', end: '08:00' },
  ] }));
  assert.equal(schedule, null);
  assert.equal(errors(issues)[0].code, 'sections_gap');
});

test('same seed is deterministic, different seed differs', () => {
  const order = (seed) => generateShifts(base({ seed })).schedule.sections[0].slots.map((s) => s.personId).join();
  assert.equal(order(7), order(7));
  assert.ok([1, 2, 3, 4, 5].some((s) => order(s) !== order(7)));
});

test('manual swap flags unavailability', () => {
  const ex = [{ personId: 'p1', kind: 'unavailable', from: '22:00', to: '23:00' }];
  const { schedule } = generateShifts(base({ exceptions: ex }));
  const slots = schedule.sections[0].slots;
  const k = slots.findIndex((s) => s.personId === 'p1');
  const issues = swapSlots(schedule, [0, 0], [0, k]);
  assert.ok(warns(issues, 'unavailable_violated').length > 0);
  assert.ok(slots[0].warn);
});

test('too many people for the time -> some dropped, still tiles', () => {
  const { schedule, issues } = generateShifts(base({ start: '22:00', end: '22:20', peopleIds: ppl(8) }));
  assertTiles(schedule);
  assert.equal(warns(issues, 'too_short').length, 1);
});

test('helpers', () => {
  assert.deepEqual(allocateCounts([60, 300], 6), [1, 5]);
  const r = deriveSub({ start: 0, end: 20 }, ['a', 'b'], { a: 30 }, () => 0);
  assert.deepEqual(r.fixedIgnored, ['a']);
});

test('fuzz: always tiles, fast', () => {
  for (let i = 0; i < 300; i++) {
    const n = 2 + (i % 15);
    const sh = (i * 37) % 24, dur = 1 + ((i * 13) % 23);
    const cfg = base({
      seed: i, peopleIds: ppl(n), start: `${sh}:00`, end: `${(sh + dur) % 24}:${String((i % 12) * 5).padStart(2, '0')}`,
      minRestMin: (i % 3) * 60,
      exceptions: i % 2 ? [{ personId: 'p1', kind: 'unavailable', from: `${sh}:00`, to: `${(sh + 2) % 24}:00` }] : [],
    });
    const t0 = Date.now();
    const { schedule, issues } = generateShifts(cfg);
    assert.ok(Date.now() - t0 < 1000);
    assert.equal(errors(issues).length, 0, JSON.stringify(cfg));
    assertTiles(schedule);
  }
});
