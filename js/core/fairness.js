// Fairness from history. HistoryRecord: {scheduleId, type, date:'YYYY-MM-DD', minutesByPerson:{id:min}}
// (for dawn standby minutesByPerson holds {id: 1} — a count).
import { daysBetween } from './time.js';

const inWindow = (rec, refDate, days) => {
  const d = daysBetween(rec.date, refDate);
  return d >= 0 && d <= days;
};

/** Total recent minutes per person for the given guard types (e.g. ['sg','mishtach']). */
export function recentMinutes(history, types, refDate, days = 7) {
  const out = {};
  for (const rec of history || []) {
    if (!types.includes(rec.type) || !inWindow(rec, refDate, days)) continue;
    for (const [id, m] of Object.entries(rec.minutesByPerson || {})) out[id] = (out[id] || 0) + m;
  }
  return out;
}

/** Recent dawn-standby count per person. */
export function dawnCounts(history, refDate, days = 7) {
  return recentMinutes(history, ['dawn'], refDate, days);
}

/** Guard types whose minutes count together for fairness. */
export const SHIFT_TYPES = ['sg', 'mishtach'];
