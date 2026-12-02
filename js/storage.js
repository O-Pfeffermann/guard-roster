// localStorage persistence: roster, settings, history, last form + last result.
import { daysBetween, todayISO } from './core/time.js';

const K = {
  people: 'gr.people.v1',
  settings: 'gr.settings.v1',
  history: 'gr.history.v1',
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

// ---- history ----
export const getHistory = () => read(K.history, []);

/** Upsert by scheduleId so confirming/sharing the same list twice counts once. */
export function addHistory(record) {
  const today = todayISO();
  const list = getHistory().filter(
    (r) => r.scheduleId !== record.scheduleId && daysBetween(r.date, today) <= HISTORY_KEEP_DAYS,
  );
  list.push(record);
  write(K.history, list);
}

export const isInHistory = (scheduleId) => getHistory().some((r) => r.scheduleId === scheduleId);

export function clearHistory() {
  write(K.history, []);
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
      people: getPeople(), settings: getSettings(), history: getHistory(), forms: getForms() },
    null,
    2,
  );
}

/** Throws on an invalid file. */
export function importAll(text) {
  const d = JSON.parse(text);
  if (d?.app !== 'guard-roster' || !Array.isArray(d.people)) throw new Error('invalid backup');
  savePeople(d.people);
  if (d.settings) saveSettings(d.settings);
  if (Array.isArray(d.history)) write(K.history, d.history);
  if (d.forms) saveForms(d.forms);
}
