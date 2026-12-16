// Public engine API: generateShifts (ש.ג. / משטח), validate (after manual swaps), minutesByPerson.
import { DAY, parseHHMM, toAbs, rangeAbs, roundTo5 } from './time.js';
import { issue } from './messages.js';
import { subIntervals } from './split.js';
import { search, restShortfalls, backToBack, unavailOverlap } from './assign.js';
import { dawnFault } from './dawn.js';

/** Upper limit for shifts per person. */
export const MAX_ROUNDS = 10;

/**
 * config: {type, date, start, end, mode:'single'|'rotate'|'separate',
 *   sections:[{id,name,start,end,peopleIds?}], peopleIds, minRestMin,
 *   rounds: shifts per person in each section (default 1; the person's time is split between them),
 *   exceptions:[{personId, kind:'fixedLength'|'fixedSlot'|'unavailable'|'exclude',
 *                sectionId?, lengthMin?, from?, to?}], seed}
 * history: {personId: recent minutes}. opts.dawn: standby rules to respect (see dawnFault), set by linked.js.
 * Returns {schedule|null, issues}.
 */
export function generateShifts(config, history = {}, opts = {}) {
  const n = normalize(config);
  if (n.issues.some((i) => i.severity === 'error')) return { schedule: null, issues: n.issues };

  const g = { mode: n.mode, unavail: n.unavail, minRest: n.minRest, rounds: n.rounds, dawn: opts.dawn };
  const { derived } = search(n.ctxs, g, history, config.seed >>> 0, opts);

  const genIssues = n.issues.slice();
  n.ctxs.forEach((ctx, si) => {
    const d = derived[si];
    if (d.dropped.length) genIssues.push(issue('warn', 'too_short', { sec: ctx.name, count: d.dropped.length }));
    for (const id of d.fixedIgnored) genIssues.push(issue('warn', 'fixed_len_ignored', { personId: id }));
  });

  const schedule = {
    id: `s${Date.now().toString(36)}${(config.seed >>> 0).toString(36)}`,
    type: config.type,
    date: config.date,
    seed: config.seed >>> 0,
    start: n.start,
    end: n.end,
    config: structuredClone(config),
    constraints: { unavail: n.unavail, minRest: n.minRest, rounds: n.rounds, dawn: opts.dawn || null },
    sections: n.ctxs.map((ctx, si) => ({
      id: ctx.id,
      name: ctx.name,
      start: ctx.start,
      end: ctx.end,
      slots: derived[si].slots.map(({ start, end, personId, kind }) => ({ start, end, personId, kind })),
    })),
    genIssues,
    createdAt: Date.now(),
    confirmedAt: null,
  };
  return { schedule, issues: validate(schedule) };
}

/** Normalize times/sections/exceptions into section contexts. Errors block generation. */
export function normalize(config) {
  const issues = [];
  const mode = config.mode === 'rotate' || config.mode === 'separate' ? config.mode : 'single';
  let rounded = false;
  const parse = (v) => {
    const m = parseHHMM(v);
    if (Number.isNaN(m)) {
      issues.push(issue('error', 'bad_time', { value: v }));
      return 0;
    }
    if (m % 5) rounded = true;
    return roundTo5(m) % DAY;
  };

  const start = parse(config.start);
  let end = toAbs(parse(config.end), start);
  if (end <= start) {
    end += DAY;
    if (end - start === DAY) issues.push(issue('info', 'zero_duration'));
  }

  // Sections
  const rawSecs =
    mode === 'single' || !config.sections?.length
      ? [{ id: 'all', name: '', start, end, peopleIds: config.peopleIds || [] }]
      : config.sections.map((s) => {
          const a = toAbs(parse(s.start), start);
          let b = toAbs(parse(s.end), start);
          if (b <= a) b += DAY;
          return { id: s.id, name: s.name || '', start: a, end: b, peopleIds: s.peopleIds || [] };
        });
  rawSecs.sort((a, b) => a.start - b.start);
  const tiles =
    rawSecs[0].start === start &&
    rawSecs[rawSecs.length - 1].end === end &&
    rawSecs.every((s, i) => i === 0 || s.start === rawSecs[i - 1].end);
  if (!tiles) issues.push(issue('error', 'sections_gap'));

  if (mode === 'separate') {
    const seen = new Set();
    for (const s of rawSecs)
      for (const id of s.peopleIds) {
        if (seen.has(id)) issues.push(issue('error', 'separate_overlap', { personId: id }));
        seen.add(id);
      }
  }

  // Exceptions
  const ex = config.exceptions || [];
  const unavail = {};
  for (const e of ex.filter((e) => e.kind === 'unavailable')) {
    const [a, b] = rangeAbs(parse(e.from), parse(e.to), start);
    (unavail[e.personId] ||= []).push([a, b], [a - DAY, b - DAY]);
  }
  const pinnedAll = [];
  for (const e of ex.filter((e) => e.kind === 'fixedSlot')) {
    const [a, b] = rangeAbs(parse(e.from), parse(e.to), start);
    const p = { start: a, end: b, personId: e.personId };
    if (a < start || b > end) issues.push(issue('error', 'fixed_outside', { personId: e.personId }));
    else if (!rawSecs.some((s) => a >= s.start && b <= s.end))
      issues.push(issue('error', 'fixed_cross_section', { personId: e.personId }));
    const clash = pinnedAll.find((q) => q.start < b && a < q.end);
    if (clash) issues.push(issue('error', 'fixed_overlap', { personId: e.personId, otherId: clash.personId }));
    pinnedAll.push(p);
  }
  if (rounded) issues.push(issue('info', 'rounded'));

  const applies = (e, secId) => e.sectionId == null || e.sectionId === '' || e.sectionId === secId;
  const ctxs = rawSecs.map((s) => {
    const pinned = pinnedAll.filter((p) => p.start >= s.start && p.end <= s.end);
    const pinnedIds = new Set(pinned.map((p) => p.personId));
    const excluded = new Set(ex.filter((e) => e.kind === 'exclude' && applies(e, s.id)).map((e) => e.personId));
    const base = mode === 'separate' ? s.peopleIds : mode === 'rotate' ? config.peopleIds || [] : s.peopleIds;
    const pool = [];
    for (const id of base) {
      if (excluded.has(id) || pinnedIds.has(id)) continue;
      if (coveredMinutes(unavail[id], s.start, s.end) >= s.end - s.start) {
        issues.push(issue('info', 'auto_excluded', { personId: id, sec: s.name }));
        continue;
      }
      pool.push(id);
    }
    const subs = subIntervals(s.start, s.end, pinned);
    if (!pool.length && subs.length) issues.push(issue('warn', 'no_people', { sec: s.name }));
    const fixedLen = {};
    for (const e of ex.filter((e) => e.kind === 'fixedLength' && applies(e, s.id)))
      if (e.lengthMin > 0) fixedLen[e.personId] = Math.max(5, roundTo5(+e.lengthMin));
    return { id: s.id, name: s.name, start: s.start, end: s.end, pool, pinned, subs, fixedLen };
  });

  const rounds = Math.min(MAX_ROUNDS, Math.max(1, Math.round(+config.rounds) || 1));
  return { start, end, mode, rounds, ctxs, unavail, minRest: Math.max(0, roundTo5(+config.minRestMin || 0)), issues };
}

function coveredMinutes(windows, a, b) {
  if (!windows) return 0;
  const parts = windows
    .map(([x, y]) => [Math.max(a, x), Math.min(b, y)])
    .filter(([x, y]) => y > x)
    .sort((p, q) => p[0] - q[0]);
  let total = 0, curEnd = a;
  for (const [x, y] of parts) {
    if (y <= curEnd) continue;
    total += y - Math.max(x, curEnd);
    curEnd = y;
  }
  return total;
}

/**
 * Re-check a schedule (also after manual swaps). Marks slot.warn and returns
 * generation issues + current violations. Each issue may carry params.refs [[si, k], ...].
 */
export function validate(schedule) {
  const { unavail, minRest, dawn, rounds = 1 } = schedule.constraints;
  const out = (schedule.genIssues || []).slice();
  schedule.sections.forEach((sec) => sec.slots.forEach((s) => (s.warn = false)));

  schedule.sections.forEach((sec, si) => {
    let t = sec.start;
    const seen = {};
    sec.slots.forEach((s, k) => {
      if (s.start > t) out.push(issue('warn', 'gap', { from: t, to: s.start }));
      t = Math.max(t, s.end);
      if (unavailOverlap(s, unavail) > 0) {
        s.warn = true;
        out.push(issue('warn', 'unavailable_violated', { personId: s.personId, from: s.start, to: s.end, refs: [[si, k]] }));
      }
      const f = dawnFault(s, dawn);
      if (f) {
        s.warn = true;
        out.push(issue('warn', f.code, { personId: s.personId, from: s.start, to: s.end, gap: f.gap, min: dawn.sleepGap }));
      }
      seen[s.personId] = (seen[s.personId] || 0) + 1;
      if (seen[s.personId] > rounds) {
        s.warn = true;
        out.push(issue('warn', rounds > 1 ? 'extra_shift' : 'double', { personId: s.personId, sec: sec.name, max: rounds }));
      }
    });
    if (t < sec.end) out.push(issue('warn', 'gap', { from: t, to: sec.end }));
    const flex = sec.slots.filter((s) => s.kind === 'flex').map((s) => s.end - s.start);
    const diff = flex.length ? Math.max(...flex) - Math.min(...flex) : 0;
    if (diff > 5) out.push(issue('info', 'spread', { diff, sec: sec.name }));
  });

  if (rounds > 1)
    for (const r of backToBack(schedule.sections)) {
      schedule.sections[r.b.si].slots[r.b.k].warn = true;
      out.push(issue('warn', 'back_to_back', { personId: r.personId, from: r.a.start, to: r.b.end }));
    }
  for (const r of restShortfalls(schedule.sections, minRest)) {
    schedule.sections[r.b.si].slots[r.b.k].warn = true;
    out.push(issue('warn', 'rest_violated', { personId: r.personId, gap: Math.max(0, r.gap), min: minRest }));
  }
  return out;
}

/** {personId: minutes} for history. */
export function minutesByPerson(schedule) {
  const m = {};
  for (const sec of schedule.sections)
    for (const s of sec.slots) m[s.personId] = (m[s.personId] || 0) + (s.end - s.start);
  return m;
}

/** Manual swap of the people in two slots (times stay). Returns new issues. */
export function swapSlots(schedule, [si1, k1], [si2, k2]) {
  const a = schedule.sections[si1].slots[k1], b = schedule.sections[si2].slots[k2];
  [a.personId, b.personId] = [b.personId, a.personId];
  return validate(schedule);
}
