// Assigning people to shifts: seeded random restarts + hill-climbing on {order, counts}.
import { overlap } from './time.js';
import { mulberry32, shuffle } from './rng.js';
import { allocateCounts, deriveAll } from './split.js';
import { dawnFault } from './dawn.js';

const W_HARD = 1e6, W_REST = 1e4, W_SPREAD = 1e2;

/** Per-person rest shortfalls across all sections (slots: {start,end,personId}). */
export function restShortfalls(sections, minRest) {
  const out = [];
  if (!minRest) return out;
  const byPerson = {};
  sections.forEach((sec, si) =>
    sec.slots.forEach((s, k) => (byPerson[s.personId] ||= []).push({ ...s, si, k })),
  );
  for (const [id, list] of Object.entries(byPerson)) {
    list.sort((a, b) => a.start - b.start);
    for (let i = 1; i < list.length; i++) {
      const gap = list[i].start - list[i - 1].end;
      if (gap < minRest) out.push({ personId: id, gap, a: list[i - 1], b: list[i] });
    }
  }
  return out;
}

/** Minutes a slot overlaps the person's unavailable windows. */
export function unavailOverlap(slot, unavail) {
  const ws = unavail[slot.personId];
  if (!ws) return 0;
  let m = 0;
  for (const [a, b] of ws) m += overlap(slot.start, slot.end, a, b);
  return m;
}

/** Pairs of back-to-back shifts by the same person: [{personId, a, b}] (slots also carry si, k). */
export function backToBack(sections) {
  const all = sections.flatMap((sec, si) => sec.slots.map((s, k) => ({ ...s, si, k })));
  const out = [];
  for (let i = 1; i < all.length; i++)
    if (all[i].personId === all[i - 1].personId && all[i].start === all[i - 1].end)
      out.push({ personId: all[i].personId, a: all[i - 1], b: all[i] });
  return out;
}

/** How far an order is from a full rotation, where everybody else stands between two shifts of a person. */
function spacingDeviation(order) {
  const n = new Set(order).size;
  const last = {};
  let d = 0;
  order.forEach((id, i) => {
    if (id in last) d += Math.max(0, n - (i - last[id]));
    last[id] = i;
  });
  return d;
}

/** Spread (max - min) of total flexible minutes per person, over the given sections. */
function totalSpread(secs) {
  const t = {};
  for (const sec of secs) for (const s of sec.slots) if (s.kind === 'flex') t[s.personId] = (t[s.personId] || 0) + s.end - s.start;
  const v = Object.values(t);
  return v.length ? Math.max(...v) - Math.min(...v) : 0;
}

function score(ctxs, state, derived, g) {
  let hard = 0, rest = 0, spread = 0, dev = 0;
  derived.forEach((d, si) => {
    for (const sub of d.emptySubs) hard += (sub.end - sub.start) / 5;
    hard += d.dropped.length * 10;
    let lo = Infinity, hi = -Infinity;
    for (const s of d.slots) {
      hard += unavailOverlap(s, g.unavail) / 5;
      const f = dawnFault(s, g.dawn);
      if (f?.code === 'dawn_sleep') rest += f.minutes / 5;
      else if (f) hard += f.minutes / 5;
      if (s.kind === 'flex') {
        const L = s.end - s.start;
        lo = Math.min(lo, L);
        hi = Math.max(hi, L);
      }
    }
    if (hi - lo > 5) spread += (hi - lo - 5) / 5;
    if (g.mode === 'rotate' && g.rounds === 1 && si > 0) dev += rotationDeviation(state[si - 1].order, state[si].order);
  });
  if (g.rounds > 1) {
    rest += backToBack(derived).length * 12;
    const orders = state.map((s) => s.order);
    for (const o of g.mode === 'separate' ? orders : [orders.flat()]) dev += spacingDeviation(o);
    for (const secs of g.mode === 'separate' ? derived.map((d) => [d]) : [derived]) spread += Math.max(0, totalSpread(secs) - 5) / 5;
  }
  for (const r of restShortfalls(derived, g.minRest)) rest += (g.minRest - r.gap) / 5;
  return hard * W_HARD + rest * W_REST + spread * W_SPREAD + dev;
}

function rotationDeviation(prev, cur) {
  const common = prev.filter((id) => cur.includes(id));
  const curCommon = cur.filter((id) => prev.includes(id));
  let d = 0;
  common.forEach((id, i) => (d += Math.abs(curCommon.indexOf(id) - i)));
  return d;
}

function initialState(ctxs, g, rng) {
  let base = null;
  if (g.mode === 'rotate') {
    const all = [...new Set(ctxs.flatMap((c) => c.pool))];
    base = shuffle(all, rng);
  }
  return ctxs.map((c) => {
    const once = base ? base.filter((id) => c.pool.includes(id)) : shuffle(c.pool, rng);
    const order = Array.from({ length: g.rounds }, () => once).flat();
    const lengths = c.subs.map((s) => s.end - s.start);
    return { order, counts: allocateCounts(lengths, order.length) };
  });
}

const clone = (state) => state.map((s) => ({ order: s.order.slice(), counts: s.counts.slice() }));

function hillClimb(ctxs, state, g, history, deadline) {
  const evalState = () => score(ctxs, state, deriveAll(ctxs, state, history), g);
  let cur = evalState();
  const tryMove = (apply, undo) => {
    apply();
    const e = evalState();
    if (e < cur) {
      cur = e;
      return true;
    }
    undo();
    return false;
  };
  const swapIn = (arr, i, j) => ([arr[i], arr[j]] = [arr[j], arr[i]]);

  for (let pass = 0; pass < 20 && cur > 0; pass++) {
    let improved = false;
    // Several shifts per person: exchange two people everywhere at once (keeps the rotation intact).
    if (g.mode === 'rotate' || g.rounds > 1) {
      const all = state[0] ? [...new Set(state.flatMap((s) => s.order))] : [];
      for (let i = 0; i < all.length; i++)
        for (let j = i + 1; j < all.length; j++) {
          const swapAll = () =>
            state.forEach((s) => {
              if (!s.order.includes(all[i]) || !s.order.includes(all[j])) return;
              s.order.forEach((id, k) => (s.order[k] = id === all[i] ? all[j] : id === all[j] ? all[i] : id));
            });
          improved = tryMove(swapAll, swapAll) || improved;
        }
    }
    for (const s of state) {
      const n = s.order.length;
      for (let i = 0; i < n; i++)
        for (let j = i + 1; j < n; j++) {
          if (s.order[i] === s.order[j]) continue;
          const sw = () => swapIn(s.order, i, j);
          improved = tryMove(sw, sw) || improved;
        }
      // Move a sub-interval boundary: one person fewer in sub a, one more in sub b.
      for (let a = 0; a < s.counts.length; a++)
        for (let b = 0; b < s.counts.length; b++) {
          if (a === b || s.counts[a] <= 1) continue;
          const mv = () => (s.counts[a]--, s.counts[b]++);
          const back = () => (s.counts[a]++, s.counts[b]--);
          improved = tryMove(mv, back) || improved;
        }
      if (Date.now() > deadline) return cur;
    }
    if (!improved) break;
  }
  return cur;
}

/**
 * Best state over seeded restarts. ctxs: section contexts (pool/pinned/subs/fixedLen);
 * g: {mode, unavail:{id:[[a,b]]}, minRest, rounds, dawn?}; history: {id: recent minutes}.
 */
export function search(ctxs, g, history, seed, { restarts = 30, budgetMs = 300 } = {}) {
  const rng = mulberry32(seed);
  const deadline = Date.now() + budgetMs;
  let best = null;
  for (let attempt = 0; attempt < restarts; attempt++) {
    const state = initialState(ctxs, g, rng);
    const sc = hillClimb(ctxs, state, g, history, deadline);
    if (!best || sc < best.score) best = { state: clone(state), score: sc };
    if (best.score === 0 || Date.now() > deadline) break;
    // Only soft costs left (spread/rotation): a few restarts are plenty.
    if (best.score < W_REST && attempt >= 4) break;
  }
  return { state: best.state, derived: deriveAll(ctxs, best.state, history), score: best.score };
}
