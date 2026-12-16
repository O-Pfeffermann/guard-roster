// כוננות עם שחר: one group (1 commander + N soldiers) for the whole window, no split.
import { DAY, parseHHMM, rangeAbs, overlap } from './time.js';
import { mulberry32 } from './rng.js';
import { issue } from './messages.js';

/**
 * config: {date, start, end, others, peopleIds, seed}; people: {id: {isCommander}};
 * counts: {id: recent dawn standbys}. Fewest recent standbys first, random among ties.
 * Optional config.preferIds / avoidIds: picked before / after everybody else (see linked.js).
 * Returns {roster, issues}.
 */
export function generateDawn(config, people, counts = {}) {
  const rng = mulberry32(config.seed >>> 0);
  const issues = [];
  for (const v of [config.start, config.end])
    if (Number.isNaN(parseHHMM(v))) issues.push(issue('error', 'bad_time', { value: v }));
  if (issues.length) return { roster: null, issues };

  const ids = [...new Set(config.peopleIds || [])].filter((id) => people[id]);
  if (!ids.length) return { roster: null, issues: [issue('error', 'no_people', {})] };

  // count + random jitter < 1 keeps fairness strict and only randomises ties.
  const prefer = new Set(config.preferIds || []), avoid = new Set(config.avoidIds || []);
  const tier = (id) => (avoid.has(id) ? 1e6 : prefer.has(id) ? -1e6 : 0);
  const key = Object.fromEntries(ids.map((id) => [id, tier(id) + (counts[id] || 0) + rng() * 0.99]));
  const byFair = (a, b) => key[a] - key[b];

  const commanders = ids.filter((id) => people[id].isCommander).sort(byFair);
  let commanderId = commanders[0] ?? null;
  const rest = ids.filter((id) => id !== commanderId).sort(byFair);
  if (!commanderId) {
    issues.push(issue('warn', 'no_commander'));
    commanderId = rest.shift() ?? null;
  }
  const need = Math.max(0, +config.others || 0);
  const memberIds = rest.slice(0, need);
  if (memberIds.length < need) issues.push(issue('warn', 'too_few', { have: memberIds.length + 1, need: need + 1 }));

  return {
    roster: {
      id: `d${Date.now().toString(36)}${(config.seed >>> 0).toString(36)}`,
      type: 'dawn',
      date: config.date,
      start: config.start,
      end: config.end,
      seed: config.seed >>> 0,
      config: structuredClone(config),
      commanderId,
      memberIds,
      createdAt: Date.now(),
      confirmedAt: null,
    },
    issues,
  };
}

/** History minutesByPerson for a dawn roster: one standby each. */
export function dawnRecord(roster) {
  const m = {};
  for (const id of [roster.commanderId, ...roster.memberIds]) if (id) m[id] = 1;
  return m;
}

/** Absolute {start, end} of the standby nearest to a list running listStart–listEnd. */
export function dawnWindow(listStart, listEnd, from, to) {
  let [start, end] = rangeAbs(from, to, listStart);
  // A list that starts mid-standby (e.g. 06:00–18:00): use this morning's standby, not tomorrow's.
  if (start >= listEnd && end - DAY > listStart) [start, end] = [start - DAY, end - DAY];
  return { start, end };
}

/**
 * Does this shift break a standby rule? dawn: {start, end, group:[ids], guardFromGroup, sleepGap}.
 * Returns null or {code, minutes (size of the breach), gap?}.
 */
export function dawnFault(slot, dawn) {
  if (!dawn) return null;
  const inGroup = dawn.group.includes(slot.personId);
  const during = overlap(slot.start, slot.end, dawn.start, dawn.end);
  if (during) {
    if (inGroup === dawn.guardFromGroup) return null;
    return { code: dawn.guardFromGroup ? 'dawn_guard_outside' : 'dawn_clash', minutes: during };
  }
  const gap = dawn.start - slot.end;
  if (inGroup && gap >= 0 && gap < dawn.sleepGap) return { code: 'dawn_sleep', minutes: dawn.sleepGap - gap, gap };
  return null;
}
