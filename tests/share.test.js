import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateShifts } from '../js/core/engine.js';
import { generateDawn } from '../js/core/dawn.js';
import { toWhatsAppText } from '../js/share.js';

const names = { p1: 'דני', p2: 'יוסי', p3: 'אבי' };
const nameOf = (id) => names[id] ?? id;

test('whatsapp text: RTL marks, isolated time ranges, after-midnight times', () => {
  const { schedule } = generateShifts({
    type: 'sg', date: '2026-12-02', start: '23:00', end: '02:00', mode: 'single',
    peopleIds: ['p1', 'p2', 'p3'], exceptions: [], seed: 3,
  });
  const t = toWhatsAppText({ kind: 'shifts', schedule }, nameOf);
  assert.ok(t.startsWith('*שמירת ש.ג.*'));
  assert.ok(t.includes('⁦23:00–00:00⁩'));
  assert.ok(t.includes('⁦01:00–02:00⁩'));
  assert.equal((t.match(/‏/g) || []).length, 4); // sub-title + 3 rows
});

test('whatsapp text for dawn standby', () => {
  const people = { p1: { isCommander: true }, p2: {}, p3: {} };
  const { roster } = generateDawn({ date: '2026-12-02', start: '05:30', end: '07:00', others: 2, peopleIds: ['p1', 'p2', 'p3'], seed: 1 }, people);
  const t = toWhatsAppText({ kind: 'dawn', roster }, nameOf);
  assert.ok(t.includes('⭐ מפקד: דני'));
  assert.ok(t.includes('כוננות עם שחר'));
});
