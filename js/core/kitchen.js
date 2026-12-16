// מטבח: one soldier (never a commander) is sent as תורן מטבח for the day.
import { mulberry32 } from './rng.js';
import { issue } from './messages.js';

/** {personId: date of the latest kitchen duty}. exceptId: a record to leave out (the one being redone). */
export function lastKitchen(history, exceptId) {
  const last = {};
  for (const r of history)
    if (r.type === 'kitchen' && r.scheduleId !== exceptId)
      for (const id of Object.keys(r.minutesByPerson)) if (!last[id] || r.date > last[id]) last[id] = r.date;
  return last;
}

/**
 * config: {date, peopleIds, seed, skipIds?: passed over by "ערבב מחדש"}; people: {id: {isCommander}}; last: lastKitchen().
 * Longest-ago first (never = first), random among equals: everybody goes once before anybody goes again,
 * and somebody new gets one turn, not a whole backlog. Returns {roster|null, issues}.
 */
export function generateKitchen(config, people, last = {}) {
  const rng = mulberry32(config.seed >>> 0);
  const pool = [...new Set(config.peopleIds || [])].filter((id) => people[id] && !people[id].isCommander);
  if (!pool.length) return { roster: null, issues: [issue('error', 'no_soldier')] };
  let skipIds = (config.skipIds || []).filter((id) => pool.includes(id));
  if (skipIds.length >= pool.length) skipIds = []; // everybody was passed over: start again
  const [first] = pool
    .filter((id) => !skipIds.includes(id))
    .map((id) => ({ id, last: last[id] || '', r: rng() }))
    .sort((a, b) => a.last.localeCompare(b.last) || a.r - b.r);
  return {
    roster: {
      id: `k${Date.now().toString(36)}${(config.seed >>> 0).toString(36)}`,
      type: 'kitchen', date: config.date, personId: first.id,
      config: structuredClone({ ...config, skipIds }), createdAt: Date.now(), confirmedAt: null,
    },
    issues: [],
  };
}

/** History record content: one duty. */
export const kitchenRecord = (roster) => ({ [roster.personId]: 1 });
