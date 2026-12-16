// Merging a history file from another phone into this one, without losing anything here. Pure.
import { TYPE_LABEL } from './messages.js';

// typeof first: RegExp.test turns undefined into the text "undefined", which would pass as an id.
const matches = (re) => (v) => typeof v === 'string' && re.test(v);
const isId = matches(/^[\w-]{1,60}$/), isDate = matches(/^\d{4}-\d{2}-\d{2}$/), isTime = matches(/^\d{1,2}:\d{2}$/);
const list = (v) => (Array.isArray(v) ? v : []);
const num = Number.isFinite;

// The file comes from outside, so anything malformed is dropped here, before it is stored or rendered.
export const validPerson = (p) => isId(p?.id) && typeof p.name === 'string' && !!p.name.trim();
export const validRecord = (r) =>
  isId(r?.scheduleId) && Object.hasOwn(TYPE_LABEL, r.type) && isDate(r.date) &&
  !!r.minutesByPerson && Object.entries(r.minutesByPerson).every(([id, m]) => isId(id) && num(m));
const validRoster = (r) =>
  isId(r?.id) && r.type === 'dawn' && isDate(r.date) && isTime(r.start) && isTime(r.end) &&
  (r.commanderId == null || isId(r.commanderId)) && Array.isArray(r.memberIds) && r.memberIds.every((id) => isId(id));
const validKitchen = (r) => isId(r?.id) && r.type === 'kitchen' && isDate(r.date) && isId(r.personId);
const validSchedule = (s) =>
  isId(s?.id) && (s.type === 'sg' || s.type === 'mishtach') && isDate(s.date) && num(s.start) && num(s.end) &&
  !!s.constraints?.unavail && Array.isArray(s.sections) &&
  s.sections.every((c) => num(c.start) && num(c.end) && Array.isArray(c.slots) &&
    c.slots.every((x) => num(x.start) && num(x.end) && isId(x.personId)));
export const validEntry = (e) =>
  isId(e?.id) && num(e.savedAt) && !!e.names && typeof e.names === 'object' &&
  (e.result?.kind === 'dawn' ? validRoster(e.result.roster)
    : e.result?.kind === 'kitchen' ? validKitchen(e.result.roster)
    : e.result?.kind === 'shifts' && validSchedule(e.result.schedule) && (!e.result.dawn || validRoster(e.result.dawn)));

/** Replace person ids everywhere inside a value: strings and object keys. */
function remap(v, ids) {
  if (typeof v === 'string') return ids.get(v) ?? v;
  if (Array.isArray(v)) return v.map((x) => remap(x, ids));
  if (v && typeof v === 'object')
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [ids.get(k) ?? k, remap(x, ids)]));
  return v;
}

/** Union by key; when both sides have an item, the one saved later wins (a tie keeps the local one). */
function union(mine, theirs, key) {
  const m = new Map(mine.map((x) => [x[key], x]));
  let added = 0;
  for (const x of theirs) {
    const old = m.get(x[key]);
    if (!old) added++;
    if (!old || (x.savedAt || 0) > (old.savedAt || 0)) m.set(x[key], x);
  }
  return { items: [...m.values()], added };
}

/**
 * local/incoming: {people, history, archive}. People are matched by id, then by name; unknown ones are added.
 * Returns {people, history, archive, added: {people, lists}}.
 */
export function mergeHistory(local, incoming) {
  const people = local.people.slice();
  const ids = new Map();
  for (const p of list(incoming.people).filter(validPerson)) {
    if (people.some((q) => q.id === p.id)) continue;
    const name = p.name.trim();
    const same = people.find((q) => q.name === name);
    if (same) ids.set(p.id, same.id);
    else people.push({ id: p.id, name, isCommander: !!p.isCommander, active: p.active !== false });
  }
  const history = union(local.history, list(incoming.history).filter(validRecord).map((r) => remap(r, ids)), 'scheduleId');
  const archive = union(local.archive, list(incoming.archive).filter(validEntry).map((e) => remap(e, ids)), 'id');
  return {
    people, history: history.items, archive: archive.items,
    added: { people: people.length - local.people.length, lists: archive.added },
  };
}
