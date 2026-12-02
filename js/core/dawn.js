// כוננות עם שחר: one group (1 commander + N soldiers) for the whole window, no split.
import { parseHHMM } from './time.js';
import { mulberry32 } from './rng.js';
import { issue } from './messages.js';

/**
 * config: {date, start, end, others, peopleIds, seed}; people: {id: {isCommander}};
 * counts: {id: recent dawn standbys}. Fewest recent standbys first, random among ties.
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
  const key = Object.fromEntries(ids.map((id) => [id, (counts[id] || 0) + rng() * 0.99]));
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
