// A shift list + a כוננות עם שחר group planned together, so that the guard during the standby
// comes from the group and the group gets to sleep before it.
import { generateShifts, normalize } from './engine.js';
import { generateDawn, dawnWindow, dawnFault } from './dawn.js';
import { overlap } from './time.js';

/**
 * dawnConfig: {date, start, end, others, peopleIds, seed, guardFromGroup: bool, sleepGapMin: minutes (0 = off)}
 * people/counts: as in generateDawn; history: as in generateShifts.
 * Returns {schedule|null, issues, dawn|null, dawnIssues}.
 */
export function generateLinked(config, dawnConfig, people, history = {}, counts = {}, { tries = 3, budgetMs = 200 } = {}) {
  const n = normalize(config);
  if (n.issues.some((i) => i.severity === 'error')) return { schedule: null, issues: n.issues, dawn: null, dawnIssues: [] };
  const check = generateDawn(dawnConfig, people, counts);
  if (!check.roster) return { schedule: null, issues: check.issues, dawn: null, dawnIssues: [] };

  const rules = {
    ...dawnWindow(n.start, n.end, dawnConfig.start, dawnConfig.end),
    guardFromGroup: !!dawnConfig.guardFromGroup,
    sleepGap: Math.max(0, +dawnConfig.sleepGapMin || 0),
  };
  const attempt = (seed, slots) => {
    const { roster, issues: dawnIssues } = generateDawn({ ...dawnConfig, seed, ...groupHints(slots, rules) }, people, counts);
    roster.config = structuredClone(dawnConfig); // hints are per attempt, not part of the user's setup
    const dawn = { ...rules, group: [roster.commanderId, ...roster.memberIds] };
    const { schedule, issues } = generateShifts({ ...config, seed }, history, { budgetMs, dawn });
    return { schedule, issues, dawn: roster, dawnIssues, cost: issues.filter((i) => i.severity === 'warn').length };
  };

  // 1. Pick the group by fairness and fit the shifts around it.
  // 2. If that leaves warnings, re-pick the group to suit the shifts that came out.
  const pinned = n.ctxs.flatMap((c) => c.pinned);
  let best = null;
  for (let t = 0; t < tries && best?.cost !== 0; t++) {
    const seed = ((config.seed >>> 0) + t * 7919) >>> 0;
    const a = attempt(seed, pinned);
    if (!best || a.cost < best.cost) best = a;
    if (!a.cost) break;
    const b = attempt(seed, a.schedule.sections.flatMap((s) => s.slots));
    if (b.cost < best.cost) best = b;
  }
  const { cost, ...result } = best;
  return result;
}

/** Who should (prefer) or should not (avoid) be in the group, given shifts that are already set. */
function groupHints(slots, rules) {
  const prefer = new Set(), avoid = new Set();
  for (const s of slots) {
    const during = overlap(s.start, s.end, rules.start, rules.end) > 0;
    if (during && rules.guardFromGroup) prefer.add(s.personId);
    else if (dawnFault(s, { ...rules, group: [s.personId] })) avoid.add(s.personId);
  }
  return { preferIds: [...prefer], avoidIds: [...avoid] };
}
