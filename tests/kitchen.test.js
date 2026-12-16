import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKitchen, kitchenRecord, lastKitchen } from '../js/core/kitchen.js';
import { recentMinutes, SHIFT_TYPES } from '../js/core/fairness.js';
import { toWhatsAppText, toSummaryText } from '../js/share.js';

const people = { c1: { isCommander: true }, s1: {}, s2: {}, s3: {}, s4: {} };
const ids = Object.keys(people);
const cfg = (o = {}) => ({ date: '2026-12-16', peopleIds: ids, seed: 1, ...o });

test('kitchen: never a commander', () => {
  const seen = new Set();
  for (let seed = 0; seed < 60; seed++) seen.add(generateKitchen(cfg({ seed }), people).roster.personId);
  assert.deepEqual([...seen].sort(), ['s1', 's2', 's3', 's4']);
  const none = generateKitchen(cfg({ peopleIds: ['c1'] }), people);
  assert.equal(none.roster, null);
  assert.equal(none.issues[0].code, 'no_soldier');
});

test('kitchen: everybody goes once before anybody goes again; a newcomer gets one turn', () => {
  const history = [];
  const day = (n) => `2026-11-${String(n).padStart(2, '0')}`;
  const run = (n, peopleIds) => {
    const { roster } = generateKitchen(cfg({ date: day(n), seed: n * 31, peopleIds }), people, lastKitchen(history));
    history.push({ scheduleId: `k${n}`, type: 'kitchen', date: day(n), minutesByPerson: kitchenRecord(roster) });
    return roster.personId;
  };
  const three = ['c1', 's1', 's2', 's3'];
  const picks = Array.from({ length: 9 }, (_, i) => run(i + 1, three));
  for (let i = 0; i < 9; i += 3) assert.equal(new Set(picks.slice(i, i + 3)).size, 3);
  assert.equal(run(10, ids), 's4');
  assert.notEqual(run(11, ids), 's4');
  assert.deepEqual(recentMinutes(history, SHIFT_TYPES, day(11), 30), {}); // does not touch guard fairness
});

test('kitchen: "somebody else" walks through the whole pool, then starts over', () => {
  let { roster } = generateKitchen(cfg(), people);
  const seen = [roster.personId];
  for (let i = 0; i < 3; i++) {
    ({ roster } = generateKitchen({ ...roster.config, skipIds: [...roster.config.skipIds, roster.personId] }, people));
    seen.push(roster.personId);
  }
  assert.equal(new Set(seen).size, 4);
  assert.ok(generateKitchen({ ...roster.config, skipIds: ['s1', 's2', 's3', 's4'] }, people).roster);
});

test('kitchen: texts', () => {
  const { roster } = generateKitchen(cfg({ peopleIds: ['s1'] }), people);
  const t = toWhatsAppText({ kind: 'kitchen', roster }, () => 'יוסי');
  assert.ok(t.startsWith('*תורן מטבח*') && t.includes('16/12') && t.endsWith('🍽️ יוסי'));
  const sum = toSummaryText([], [{ type: 'kitchen', minutesByPerson: kitchenRecord(roster) }], () => 'יוסי', 7);
  assert.match(sum, /יוסי: מטבח ×1$/);
});
