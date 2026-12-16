// localStorage persistence: roster, settings, history, last form + last result.
import { daysBetween, todayISO } from './core/time.js';
import { mergeHistory, validPerson, validRecord, validEntry } from './core/merge.js';

const K = {
  people: 'gr.people.v1',
  settings: 'gr.settings.v1',
  history: 'gr.history.v1',
  archive: 'gr.archive.v1',
  forms: 'gr.forms.v1',
  result: 'gr.result.v1',
};

export const DEFAULT_SETTINGS = {
  lookbackDays: 7,
  minRestMin: 0,
  dawn: { start: '05:30', end: '07:00', others: 5 },
};

const HISTORY_KEEP_DAYS = 60;

function read(key, fallback) {
  try {
    const v = localStorage.getItem(key);
    return v == null ? fallback : JSON.parse(v);
  } catch {
    return fallback;
  }
}
const write = (key, v) => localStorage.setItem(key, JSON.stringify(v));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

// ---- people ----
export const getPeople = () => read(K.people, []);
export const savePeople = (list) => write(K.people, list);

/** Returns the new person, or null when the name already exists / is empty. */
export function addPerson(name) {
  const n = name.trim().replace(/\s+/g, ' ');
  const list = getPeople();
  if (!n || list.some((p) => p.name === n)) return null;
  const p = { id: uid(), name: n, isCommander: false, active: true };
  list.push(p);
  savePeople(list);
  return p;
}

export function updatePerson(id, patch) {
  savePeople(getPeople().map((p) => (p.id === id ? { ...p, ...patch } : p)));
}

export function removePerson(id) {
  savePeople(getPeople().filter((p) => p.id !== id));
}

// ---- settings ----
export function getSettings() {
  const s = read(K.settings, {});
  return { ...DEFAULT_SETTINGS, ...s, dawn: { ...DEFAULT_SETTINGS.dawn, ...(s.dawn || {}) } };
}
export const saveSettings = (s) => write(K.settings, s);

/** Settings from a file: known fields only, with the right types. */
function cleanSettings(s) {
  const d = DEFAULT_SETTINGS, w = s.dawn || {};
  const n = (v, or) => (Number.isFinite(+v) && v != null ? Math.max(0, +v) : or);
  const t = (v, or) => (/^\d{2}:\d{2}$/.test(v) ? v : or);
  return {
    lookbackDays: n(s.lookbackDays, d.lookbackDays) || d.lookbackDays, minRestMin: n(s.minRestMin, d.minRestMin),
    dawn: { start: t(w.start, d.dawn.start), end: t(w.end, d.dawn.end), others: n(w.others, d.dawn.others) },
  };
}

const isRecent = (date, days = HISTORY_KEEP_DAYS) => daysBetween(date, todayISO()) <= days;

// ---- history (minutes per person, for fairness) ----
export const getHistory = () => read(K.history, []);

/** Upsert by scheduleId so confirming/sharing the same list twice counts once. */
export function addHistory(record) {
  const list = getHistory().filter((r) => r.scheduleId !== record.scheduleId && isRecent(r.date));
  list.push({ ...record, savedAt: Date.now() });
  write(K.history, list);
}

export const isInHistory = (scheduleId) => getHistory().some((r) => r.scheduleId === scheduleId);

export function clearHistory() {
  write(K.history, []);
}

// ---- archive: the approved lists themselves ----
// Entry: {id, savedAt, names: {personId: name at the time}, result} (result as in app.result).
export const getArchive = () => read(K.archive, []);
const resultDate = (r) => (r.roster || r.schedule).date;

function saveArchive(list) {
  const l = list.slice().sort((a, b) => a.savedAt - b.savedAt);
  for (;;) {
    try {
      return write(K.archive, l);
    } catch (e) {
      if (l.length < 2) throw e;
      l.splice(0, Math.ceil(l.length / 4)); // storage full: let go of the oldest lists
    }
  }
}

export function addToArchive(result) {
  const { id } = result.roster || result.schedule;
  const list = getArchive().filter((e) => e.id !== id && isRecent(resultDate(e.result)));
  const names = Object.fromEntries(getPeople().map((p) => [p.id, p.name]));
  saveArchive([...list, { id, savedAt: Date.now(), names, result }]);
}

/** Removes the list and its minutes (and those of an attached standby group). */
export function removeFromArchive(id) {
  const gone = new Set([id, getArchive().find((e) => e.id === id)?.result.dawn?.id]);
  write(K.history, getHistory().filter((r) => !gone.has(r.scheduleId)));
  saveArchive(getArchive().filter((e) => e.id !== id));
}

// ---- last form values per guard type + last result ----
export const getForms = () => read(K.forms, {});
export const saveForms = (f) => write(K.forms, f);
export const getResult = () => read(K.result, null);
export const saveResult = (r) => write(K.result, r);

// ---- backup ----
export function exportAll() {
  return JSON.stringify(
    { app: 'guard-roster', version: 1, exportedAt: new Date().toISOString(),
      people: getPeople(), settings: getSettings(), history: getHistory(), archive: getArchive(), forms: getForms() },
    null,
    2,
  );
}

/** Throws on an invalid file. */
export function importAll(text) {
  const d = JSON.parse(text);
  if (d?.app !== 'guard-roster' || !Array.isArray(d.people)) throw new Error('invalid backup');
  savePeople(d.people.filter(validPerson));
  if (d.settings) saveSettings(cleanSettings(d.settings));
  if (Array.isArray(d.history)) write(K.history, d.history.filter(validRecord));
  if (Array.isArray(d.archive)) saveArchive(d.archive.filter(validEntry));
  if (d.forms) saveForms(d.forms);
}

// ---- handing the history over to somebody else ----
export function exportHandoff() {
  return JSON.stringify({
    app: 'guard-roster', version: 1, kind: 'handoff', exportedAt: new Date().toISOString(),
    people: getPeople(), settings: getSettings(), history: getHistory(), archive: getArchive(),
  });
}

export function isHandoff(text) {
  try {
    const d = JSON.parse(text);
    return d?.app === 'guard-roster' && d.kind === 'handoff';
  } catch {
    return false;
  }
}

/** Adds a handed-over history to what is already here. Returns {people, lists}: how many were new. */
export function importHandoff(text) {
  const d = JSON.parse(text);
  const fresh = !getPeople().length;
  const m = mergeHistory({ people: getPeople(), history: getHistory(), archive: getArchive() }, d);
  savePeople(m.people);
  write(K.history, m.history.filter((r) => isRecent(r.date)));
  saveArchive(m.archive.filter((e) => isRecent(resultDate(e.result))));
  if (fresh && d.settings) saveSettings(cleanSettings(d.settings)); // first use on this phone: same defaults too
  return m.added;
}
