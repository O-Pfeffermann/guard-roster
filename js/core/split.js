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
 * members: ordered ids; fixedLen: {id: minutes}; weightOf(id): recent minutes (lower = gets +5 first).
 * Returns {slots:[{start,end,personId,kind}], dropped:[ids], fixedIgnored:[ids]}.
 */
export function deriveSub(sub, members, fixedLen, weightOf) {
  const len = sub.end - sub.start;
  let fixedIds = members.filter((id) => fixedLen[id] != null);
  let flex = members.filter((id) => fixedLen[id] == null);
  let fixedSum = fixedIds.reduce((s, id) => s + fixedLen[id], 0);
  let fixedIgnored = [];

  const cannotHonour =
    fixedIds.length &&
    ((flex.length === 0 && fixedSum !== len) || len - fixedSum < 5 * flex.length);
  if (cannotHonour) {
    fixedIgnored = fixedIds;
    fixedIds = [];
    flex = members.slice();
    fixedSum = 0;
  }

  const lengths = {};
  for (const id of fixedIds) lengths[id] = fixedLen[id];

  const units = Math.max(0, Math.round((len - fixedSum) / 5));
  const m = flex.length;
  const dropped = [];
  if (m) {
    // Lowest weight first; ties keep the order of the list.
    const ranked = flex
      .map((id, i) => ({ id, i, w: weightOf(id) }))
      .sort((a, b) => a.w - b.w || a.i - b.i);
    if (units < m) {
      ranked.forEach((r, k) => (lengths[r.id] = k < units ? 5 : 0));
    } else {
      const base = Math.floor(units / m) * 5;
      const extra = units % m;
      ranked.forEach((r, k) => (lengths[r.id] = base + (k < extra ? 5 : 0)));
    }
  }

  const slots = [];
  let t = sub.start;
  for (const id of members) {
    const L = lengths[id];
    if (!L) {
      dropped.push(id);
      continue;
    }
    const kind = fixedIds.includes(id) ? 'fixedLen' : 'flex';
    slots.push({ start: t, end: t + L, personId: id, kind });
    t += L;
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
