// Splitting time into shifts. A section's state is {order:[personId], counts:[n per free sub-interval]};
// slot times are always derived from that state, so there are never gaps/overlaps and every
// length is a multiple of 5.

/** Section [start,end) minus pinned (fixed-slot) shifts -> free sub-intervals. */
export function subIntervals(start, end, pinned) {
  const ps = pinned.slice().sort((a, b) => a.start - b.start);
  const out = [];
  let t = start;
  for (const p of ps) {
    if (p.start > t) out.push({ start: t, end: p.start });
    t = Math.max(t, p.end);
  }
  if (t < end) out.push({ start: t, end });
  return out;
}

/**
 * How many people go into each sub-interval: every sub gets one (largest first when there are
 * fewer people than subs), then each extra person goes where the per-person time is largest.
 */
export function allocateCounts(lengths, n) {
  const k = lengths.length;
  const counts = new Array(k).fill(0);
  if (!k || n <= 0) return counts;
  const bySize = lengths.map((l, i) => i).sort((a, b) => lengths[b] - lengths[a]);
  let left = n;
  for (const i of bySize) {
    if (!left) break;
    counts[i] = 1;
    left--;
  }
  while (left > 0) {
    let best = 0;
    for (let i = 1; i < k; i++) {
      if (lengths[i] / counts[i] > lengths[best] / counts[best]) best = i;
    }
    counts[best]++;
    left--;
  }
  return counts;
}

/**
 * Lengths for one free sub-interval.
 * members: ordered ids (a person may appear several times = several shifts); fixedLen: {id: minutes per shift};
 * weightOf(id): recent minutes (lower = gets +5 first).
 * Returns {slots:[{start,end,personId,kind}], dropped:[ids], fixedIgnored:[ids]}.
 */
export function deriveSub(sub, members, fixedLen, weightOf) {
  const len = sub.end - sub.start;
  const nth = {}; // id -> shifts seen so far
  const shifts = members.map((id, i) => ({ id, i, turn: (nth[id] = (nth[id] ?? -1) + 1), fixed: fixedLen[id] != null, L: 0 }));
  let flex = shifts.filter((s) => !s.fixed);
  let fixedSum = shifts.reduce((t, s) => t + (s.fixed ? fixedLen[s.id] : 0), 0);
  let fixedIgnored = [];

  const cannotHonour =
    flex.length < shifts.length &&
    ((flex.length === 0 && fixedSum !== len) || len - fixedSum < 5 * flex.length);
  if (cannotHonour) {
    fixedIgnored = [...new Set(shifts.filter((s) => s.fixed).map((s) => s.id))];
    shifts.forEach((s) => (s.fixed = false));
    flex = shifts;
    fixedSum = 0;
  }
  for (const s of shifts) if (s.fixed) s.L = fixedLen[s.id];

  const units = Math.max(0, Math.round((len - fixedSum) / 5));
  const m = flex.length;
  if (m) {
    const base = Math.floor(units / m) * 5;
    const extra = units % m;
    // +5 goes once to everybody before anyone gets a second one, so totals differ by 5 at most.
    // Within a round: lowest weight first; ties keep the order of the list.
    flex
      .map((s) => ({ s, w: weightOf(s.id) }))
      .sort((a, b) => a.s.turn - b.s.turn || a.w - b.w || a.s.i - b.s.i)
      .forEach(({ s }, k) => (s.L = base + (k < extra ? 5 : 0)));
  }

  const slots = [];
  const dropped = [];
  let t = sub.start;
  for (const s of shifts) {
    if (!s.L) {
      dropped.push(s.id);
      continue;
    }
    slots.push({ start: t, end: t + s.L, personId: s.id, kind: s.fixed ? 'fixedLen' : 'flex' });
    t += s.L;
  }
  return { slots, dropped, fixedIgnored };
}

/**
 * Derive every section's slots from the search state.
 * ctxs[i] = {start,end,pinned,subs,fixedLen}; state[i] = {order, counts}.
 * history: {id: recent minutes}. Minutes given in earlier sections count toward fairness
 * in later ones, so the same people don't keep getting the +5 extras.
 */
export function deriveAll(ctxs, state, history) {
  const prior = {};
  const weightOf = (id) => (history[id] || 0) + (prior[id] || 0);
  return ctxs.map((ctx, si) => {
    const { order, counts } = state[si];
    const slots = ctx.pinned.map((p) => ({ ...p, kind: 'pinned' }));
    const dropped = [];
    const fixedIgnored = [];
    const emptySubs = [];
    let pos = 0;
    ctx.subs.forEach((sub, k) => {
      const members = order.slice(pos, pos + counts[k]);
      pos += counts[k];
      if (!members.length) {
        emptySubs.push(sub);
        return;
      }
      const r = deriveSub(sub, members, ctx.fixedLen, weightOf);
      slots.push(...r.slots);
      dropped.push(...r.dropped);
      fixedIgnored.push(...r.fixedIgnored);
    });
    slots.sort((a, b) => a.start - b.start);
    for (const s of slots) prior[s.personId] = (prior[s.personId] || 0) + (s.end - s.start);
    return { slots, dropped, fixedIgnored, emptySubs };
  });
}
