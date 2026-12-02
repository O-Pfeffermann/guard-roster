import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateDawn, dawnRecord } from '../js/core/dawn.js';
import { recentMinutes, dawnCounts } from '../js/core/fairness.js';

const people = {
  c1: { isCommander: true }, c2: { isCommander: true },
  s1: {}, s2: {}, s3: {}, s4: {}, s5: {}, s6: {}, s7: {},
};
const ids = Object.keys(people);
const cfg = (over = {}) => ({ date: '2026-12-02', start: '05:30', end: '07:00', others: 5, peopleIds: ids, seed: 1, ...over });

test('dawn: 1 commander + 5, no duplicates', () => {
  const { roster, issues } = generateDawn(cfg(), people);
  assert.equal(issues.length, 0);
  assert.ok(people[roster.commanderId].isCommander);
  assert.equal(roster.memberIds.length, 5);
  assert.equal(new Set([roster.commanderId, ...roster.memberIds]).size, 6);
});

test('dawn: fewest recent standbys picked first', () => {
  const counts = { c1: 3, s1: 2, s2: 2, s3: 2 };
  for (let seed = 0; seed < 10; seed++) {
    const { roster } = generateDawn(cfg({ seed }), people, counts);
    assert.equal(roster.commanderId, 'c2');
    // c1 (unused commander, count 3) and s1-s3 (count 2) come after the zero-count people.
    assert.deepEqual(roster.memberIds.slice().sort(), ['s4', 's5', 's6', 's7', roster.memberIds.find((m) => ['s1', 's2', 's3'].includes(m))].sort());
  }
});

test('dawn: no commander and too few warnings', () => {
  const { roster, issues } = generateDawn(cfg({ peopleIds: ['s1', 's2', 's3'] }), people);
  assert.ok(issues.some((i) => i.code === 'no_commander'));
  assert.ok(issues.some((i) => i.code === 'too_few'));
  assert.equal(roster.memberIds.length, 2);
  assert.deepEqual(Object.keys(dawnRecord(roster)).length, 3);
});

test('fairness lookback window and type filter', () => {
  const history = [
    { type: 'sg', date: '2026-12-02', minutesByPerson: { a: 60 } },
    { type: 'mishtach', date: '2026-11-25', minutesByPerson: { a: 30, b: 10 } }, // 7 days: counted
    { type: 'sg', date: '2026-11-24', minutesByPerson: { a: 1000 } }, // 8 days: not counted
    { type: 'dawn', date: '2026-12-01', minutesByPerson: { a: 1 } },
  ];
  assert.deepEqual(recentMinutes(history, ['sg', 'mishtach'], '2026-12-02', 7), { a: 90, b: 10 });
  assert.deepEqual(recentMinutes(history, ['sg'], '2026-12-02', 7), { a: 60 });
  assert.deepEqual(dawnCounts(history, '2026-12-02', 7), { a: 1 });
});
