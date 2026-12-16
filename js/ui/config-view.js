// Tab "יצירה": guard type, times, sections, participants, rest, exceptions -> generate.
import * as S from '../storage.js';
import { parseHHMM, fmt, fmtDur, roundTo5, rangeAbs, DAY } from '../core/time.js';
import { newSeed } from '../core/rng.js';
import { generateShifts, MAX_ROUNDS } from '../core/engine.js';
import { generateDawn } from '../core/dawn.js';
import { generateLinked } from '../core/linked.js';
import { generateKitchen, lastKitchen } from '../core/kitchen.js';
import { recentMinutes, dawnCounts, SHIFT_TYPES } from '../core/fairness.js';
import { issueText, SEVERITY_ICON } from '../core/messages.js';
import { esc } from './dom.js';
import { exceptionTag, openExceptionSheet, handlers as exHandlers } from './exceptions.js';

const TYPES = [['sg', 'ש.ג.'], ['mishtach', 'משטח'], ['kitchen', 'מטבח']];
const LETTERS = 'אבגדהוזחטי';

/** Selected people for a form: null means "all active". Always filtered to active people. */
export function effectiveIds(app, ids) {
  const act = app.activePeople().map((p) => p.id);
  return ids == null ? act : ids.filter((id) => act.includes(id));
}

const form = (app) => app.forms[app.forms.type];

function syncSections(f) {
  const s = f.sections;
  if (!f.useSections || !s.length) return;
  s[0].start = f.start;
  s[s.length - 1].end = f.end;
  for (let i = 1; i < s.length; i++) s[i].start = s[i - 1].end;
}

const chips = (app, selected, action, extra = '', only = () => true) =>
  app.activePeople().filter(only).map((p) =>
    `<button class="chip" data-action="${action}" data-id="${p.id}" ${extra} aria-pressed="${selected.includes(p.id)}">${esc(p.name)}${p.isCommander ? ' ⭐' : ''}</button>`,
  ).join('');

function peopleCard(app, f, title = 'משתתפים', only = () => true) {
  const allowed = new Set(app.activePeople().filter(only).map((p) => p.id));
  const sel = effectiveIds(app, f.peopleIds).filter((id) => allowed.has(id));
  return `<div class="card"><h2>${title} <span class="muted">${sel.length} נבחרו</span>
      <span><button class="link" data-action="ppl-all">בחר הכל</button><button class="link" data-action="ppl-none">נקה</button></span></h2>
    <div class="chips">${chips(app, sel, 'toggle-person', '', only)}</div></div>`;
}

function sectionsCard(f) {
  const rows = f.sections.map((s, i) => {
    const last = i === f.sections.length - 1;
    return `<li style="gap:6px">
      <input type="text" value="${esc(s.name)}" data-change="sec-name" data-i="${i}" style="flex:1.3" aria-label="שם הקטע">
      <span class="ltr-num muted" dir="ltr" style="min-width:52px;text-align:center">${s.start}</span>
      <span class="muted">עד</span>
      ${last ? `<span class="ltr-num muted" dir="ltr" style="min-width:52px;text-align:center">${s.end}</span>`
        : `<input type="time" step="300" value="${s.end}" data-change="sec-end" data-i="${i}" style="flex:1">`}
      ${f.sections.length > 2 ? `<button class="icon-btn" data-action="sec-del" data-i="${i}" aria-label="מחק קטע">✕</button>` : ''}
    </li>`;
  }).join('');
  return `
    <ul class="list">${rows}</ul>
    <button class="link" data-action="sec-add">+ הוסף קטע</button>
    <div class="seg small" style="margin-top:var(--space-2)">
      <button data-action="set-mode" data-mode="rotate" aria-pressed="${f.mode === 'rotate'}">אותם אנשים בכל קטע</button>
      <button data-action="set-mode" data-mode="separate" aria-pressed="${f.mode === 'separate'}">אנשים שונים לכל קטע</button>
    </div>`;
}

function separatePeople(app, f) {
  return f.sections.map((s, i) => {
    const sel = effectiveIds(app, s.peopleIds || []);
    return `<div class="card"><h2>${esc(s.name)} <span class="muted">${sel.length} נבחרו</span></h2>
      <div class="chips">${chips(app, sel, 'toggle-sec-person', `data-i="${i}"`)}</div></div>`;
  }).join('');
}

/** How many shifts each person's time is split into. */
function roundsCard(app, f) {
  const n = effectiveIds(app, f.peopleIds).length;
  let hint = 'הזמן של כל אחד מתחלק לכמה משמרות קצרות, עם הפסקה ביניהן.';
  if (!f.useSections && n && f.start && f.end) {
    const [a, b] = rangeAbs(f.start, f.end, parseHHMM(f.start));
    const each = fmtDur(roundTo5((b - a) / n / f.rounds));
    hint = f.rounds === 1 ? `כל אחד שומר פעם אחת, בערך ${each}` : `כל אחד שומר ${f.rounds} פעמים, בערך ${each} בכל פעם`;
  }
  return `<div class="card"><div class="row" style="justify-content:space-between"><span>משמרות לכל אדם${f.useSections ? ' בכל קטע' : ''}</span>
      <span class="stepper"><button data-action="rounds" data-d="-1" aria-label="פחות משמרות">−</button><output>${f.rounds}</output><button data-action="rounds" data-d="1" aria-label="יותר משמרות">+</button></span></div>
    <div class="muted" style="margin-top:var(--space-2)">${hint}</div></div>`;
}

function dawnAddCard(app, f) {
  const head = `<h2>הוסף כוננות עם שחר
      <input type="checkbox" class="switch" data-change="toggle-dawn" aria-label="הוסף כוננות עם שחר" ${f.addDawn ? 'checked' : ''}></h2>`;
  if (!f.addDawn) return `<div class="card">${head}<div class="muted">מפקד + חיילים לכוננות, יופיעו בסוף הרשימה</div></div>`;
  const sel = effectiveIds(app, f.dawnPeopleIds);
  return `<div class="card">${head}
    <div class="grid2">
      <label class="field">התחלה<input type="time" step="300" value="${f.dawnStart}" data-change="f-field" data-field="dawnStart"></label>
      <label class="field">סיום<input type="time" step="300" value="${f.dawnEnd}" data-change="f-field" data-field="dawnEnd"></label>
    </div>
    <div class="row" style="justify-content:space-between;margin-top:var(--space-3)"><span>חיילים (בנוסף למפקד)</span>
      <span class="stepper"><button data-action="dawn-others" data-d="-1">−</button><output>${f.dawnOthers}</output><button data-action="dawn-others" data-d="1">+</button></span></div>
    <label class="check"><input type="checkbox" class="switch" data-change="f-check" data-field="dawnGuard" ${f.dawnGuard ? 'checked' : ''}>
      <span>השומר בזמן הכוננות הוא מאנשי הכוננות<small class="muted">${f.dawnGuard ? 'מי שכבר ער שומר' : 'השומר לא יהיה חלק מהכוננות'}</small></span></label>
    <label class="check"><input type="checkbox" class="switch" data-change="f-check" data-field="dawnSleep" ${f.dawnSleep ? 'checked' : ''}>
      <span>זמן שינה לפני הכוננות<small class="muted">מרווח בין סוף השמירה לתחילת הכוננות</small></span></label>
    ${f.dawnSleep ? `<label class="field">שעות שינה לפחות
      <input type="number" min="0.5" max="12" step="0.5" inputmode="decimal" value="${f.dawnSleepHours}" data-change="f-field" data-field="dawnSleepHours"></label>` : ''}
    <h2 style="margin-top:var(--space-3)">מי זמין לכוננות <span class="muted">${sel.length} נבחרו</span>
      <span><button class="link" data-action="dawn-ppl-all">בחר הכל</button><button class="link" data-action="dawn-ppl-none">נקה</button></span></h2>
    <div class="chips">${chips(app, sel, 'toggle-dawn-person')}</div>
  </div>`;
}

function errorsCard(app) {
  if (!app.setupIssues?.length) return '';
  return `<div class="card issues"><ul>${app.setupIssues
    .map((i) => `<li>${SEVERITY_ICON[i.severity]} ${esc(issueText(i, (id) => app.nameOf(id)))}</li>`).join('')}</ul></div>`;
}

export function render(app) {
  const type = app.forms.type;
  const f = form(app);
  const seg = `<div class="seg">${TYPES.map(([k, l]) =>
    `<button data-action="set-type" data-type="${k}" aria-pressed="${k === type}">${l}</button>`).join('')}</div>`;
  if (!app.people.length)
    return `${seg}<div class="card empty">קודם צריך להוסיף אנשים בלשונית "אנשים".</div>`;
  const cta = `<div class="sticky-cta"><button class="btn btn-primary" data-action="generate">${type === 'kitchen' ? 'בחר תורן' : 'צור רשימה'}</button></div>`;
  const times = `<div class="card"><div class="grid3">
      <label class="field">תאריך<input type="date" value="${f.date}" data-change="f-field" data-field="date"></label>
      <label class="field">התחלה<input type="time" step="300" value="${f.start}" data-change="f-field" data-field="start"></label>
      <label class="field">סיום<input type="time" step="300" value="${f.end}" data-change="f-field" data-field="end"></label>
    </div></div>`;

  if (type === 'kitchen') {
    return `${seg}${errorsCard(app)}
      <div class="card"><label class="field">תאריך<input type="date" value="${f.date}" data-change="f-field" data-field="date"></label></div>
      ${peopleCard(app, f, 'מי זמין למטבח', (p) => !p.isCommander)}
      <p class="muted">חייל אחד נשלח למטבח: מי שהכי הרבה זמן לא היה שם. מפקדים (⭐) לא נכללים.</p>${cta}`;
  }

  const sections = `<div class="card"><h2>קטעים
      <label class="row" style="font-size:var(--text-sm);font-weight:400">חלק לקטעים
        <input type="checkbox" class="switch" data-change="toggle-sections" ${f.useSections ? 'checked' : ''}></label></h2>
      ${f.useSections ? sectionsCard(f) : '<div class="muted">לדוגמה יום ולילה עם אורכי משמרת שונים</div>'}</div>`;
  const people = f.useSections && f.mode === 'separate' ? separatePeople(app, f) : peopleCard(app, f);
  const exTags = f.exceptions.map((e, i) =>
    `<span class="tag">${esc(exceptionTag(app, f, e))}<button class="icon-btn" style="width:36px;height:36px" data-action="ex-del" data-i="${i}" aria-label="הסר">✕</button></span>`).join('');
  const rest = `<div class="card">
      <label class="field">מנוחה מינימלית בין משמרות (דקות)
        <input type="number" min="0" step="15" inputmode="numeric" value="${f.minRestMin}" data-change="f-field" data-field="minRestMin"></label>
      <h2 style="margin-top:var(--space-4)">חריגות <button class="link" data-action="ex-add">+ הוסף חריגה</button></h2>
      ${exTags ? `<div class="chips">${exTags}</div>` : '<div class="muted">אין חריגות מוגדרות.</div>'}</div>`;
  return `${seg}${errorsCard(app)}${times}${sections}${people}${roundsCard(app, f)}${rest}${dawnAddCard(app, f)}${cta}`;
}

// ---- generation (also used by "ערבב מחדש") ----
export function runShifts(app, config) {
  const history = recentMinutes(S.getHistory(), SHIFT_TYPES, config.date, app.settings.lookbackDays);
  return generateShifts({ ...config, seed: newSeed() }, history);
}

export function runKitchen(app, config, redoId) {
  const map = Object.fromEntries(app.people.map((p) => [p.id, p]));
  return generateKitchen({ ...config, seed: newSeed() }, map, lastKitchen(S.getHistory(), redoId));
}

/** A standby list on its own: no longer offered in setup, but old ones can be reopened from the history. */
export function runDawn(app, config) {
  const map = Object.fromEntries(app.people.map((p) => [p.id, p]));
  const counts = dawnCounts(S.getHistory(), config.date, app.settings.lookbackDays);
  return generateDawn({ ...config, seed: newSeed() }, map, counts);
}

/** Shift list + standby group planned together. Returns a result object, or {schedule:null, issues}. */
export function runLinked(app, config, dawnConfig) {
  const map = Object.fromEntries(app.people.map((p) => [p.id, p]));
  const hist = S.getHistory(), days = app.settings.lookbackDays;
  return generateLinked({ ...config, seed: newSeed() }, dawnConfig, map,
    recentMinutes(hist, SHIFT_TYPES, config.date, days), dawnCounts(hist, dawnConfig.date, days));
}

function buildDawnConfig(app, f) {
  return {
    date: f.date, start: f.dawnStart, end: f.dawnEnd, others: f.dawnOthers, peopleIds: effectiveIds(app, f.dawnPeopleIds),
    guardFromGroup: f.dawnGuard, sleepGapMin: f.dawnSleep ? Math.round((+f.dawnSleepHours || 0) * 60) : 0,
  };
}

function buildConfig(app, type, f) {
  const sep = f.useSections && f.mode === 'separate';
  return {
    type, date: f.date, start: f.start, end: f.end,
    mode: f.useSections ? f.mode : 'single',
    sections: f.useSections ? f.sections.map((s) => ({ ...s, peopleIds: effectiveIds(app, s.peopleIds || []) })) : [],
    peopleIds: sep ? [] : effectiveIds(app, f.peopleIds),
    minRestMin: +f.minRestMin || 0,
    rounds: f.rounds,
    exceptions: f.exceptions.filter((e) => app.people.some((p) => p.id === e.personId)),
  };
}

function generate(app) {
  const type = app.forms.type;
  const f = form(app);
  app.setupIssues = null;
  if (type === 'kitchen') {
    const { roster, issues } = runKitchen(app, { date: f.date, peopleIds: effectiveIds(app, f.peopleIds) });
    if (!roster) return (app.setupIssues = issues), app.render();
    app.setResult({ kind: 'kitchen', roster, issues });
  } else {
    const cfg = buildConfig(app, type, f);
    const n = f.useSections && f.mode === 'separate' ? cfg.sections.flatMap((s) => s.peopleIds).length : cfg.peopleIds.length;
    if (!n) return app.toast('בחר לפחות משתתף אחד');
    const { schedule, issues, ...dawn } = f.addDawn ? runLinked(app, cfg, buildDawnConfig(app, f)) : runShifts(app, cfg);
    if (!schedule) return (app.setupIssues = issues), app.render(), window.scrollTo(0, 0);
    app.setResult({ kind: 'shifts', schedule, issues, ...dawn });
  }
  app.go('result');
}

function splitSections(f, count) {
  const a = parseHHMM(f.start);
  let b = parseHHMM(f.end);
  if (b <= a) b += DAY;
  const step = Math.floor((b - a) / count / 5) * 5;
  return Array.from({ length: count }, (_, i) => ({
    id: `s${Date.now().toString(36)}${i}`, name: `קטע ${LETTERS[i]}`,
    start: fmt(a + i * step), end: i === count - 1 ? f.end : fmt(a + (i + 1) * step), peopleIds: [],
  }));
}

const update = (app, fn) => { fn(form(app)); syncSections(form(app)); app.saveForms(); app.render(); };
const toggle = (list, id) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

export const handlers = {
  ...exHandlers,
  'set-type': (b, e, app) => { app.forms.type = b.dataset.type; app.setupIssues = null; app.saveForms(); app.render(); },
  'f-field': (inp, e, app) => update(app, (f) => (f[inp.dataset.field] = inp.type === 'number' ? Math.max(0, +inp.value || 0) : inp.value)),
  'toggle-sections': (inp, e, app) => update(app, (f) => {
    f.useSections = inp.checked;
    if (inp.checked && f.sections.length < 2) f.sections = splitSections(f, 2);
  }),
  'sec-name': (inp, e, app) => update(app, (f) => (f.sections[+inp.dataset.i].name = inp.value.trim() || `קטע ${LETTERS[+inp.dataset.i]}`)),
  'sec-end': (inp, e, app) => update(app, (f) => (f.sections[+inp.dataset.i].end = inp.value)),
  'sec-add': (b, e, app) => update(app, (f) => {
    const s = f.sections, last = s[s.length - 1];
    const a = parseHHMM(last.start);
    let z = parseHHMM(last.end);
    if (z <= a) z += DAY;
    const mid = fmt(a + Math.floor((z - a) / 10) * 5);
    s.push({ id: `s${Date.now().toString(36)}`, name: `קטע ${LETTERS[s.length] || s.length + 1}`, start: mid, end: last.end, peopleIds: [] });
    last.end = mid;
  }),
  'sec-del': (b, e, app) => update(app, (f) => {
    const i = +b.dataset.i;
    if (i > 0) f.sections[i - 1].end = f.sections[i].end;
    else f.sections[1].start = f.sections[0].start;
    f.sections.splice(i, 1);
    f.exceptions = f.exceptions.filter((x) => !x.sectionId || f.sections.some((s) => s.id === x.sectionId));
  }),
  'set-mode': (b, e, app) => update(app, (f) => (f.mode = b.dataset.mode)),
  'toggle-person': (b, e, app) => update(app, (f) => (f.peopleIds = toggle(effectiveIds(app, f.peopleIds), b.dataset.id))),
  'ppl-all': (b, e, app) => update(app, (f) => (f.peopleIds = null)),
  'ppl-none': (b, e, app) => update(app, (f) => (f.peopleIds = [])),
  'toggle-sec-person': (b, e, app) => update(app, (f) => {
    const i = +b.dataset.i, id = b.dataset.id;
    const was = (f.sections[i].peopleIds || []).includes(id);
    f.sections.forEach((s) => (s.peopleIds = (s.peopleIds || []).filter((x) => x !== id)));
    if (!was) f.sections[i].peopleIds.push(id); // a person belongs to one section only
  }),
  'f-check': (inp, e, app) => update(app, (f) => (f[inp.dataset.field] = inp.checked)),
  'toggle-dawn': (inp, e, app) => update(app, (f) => (f.addDawn = inp.checked)),
  'dawn-others': (b, e, app) => update(app, (f) => (f.dawnOthers = Math.max(0, Math.min(30, (+f.dawnOthers || 0) + +b.dataset.d)))),
  'toggle-dawn-person': (b, e, app) => update(app, (f) => (f.dawnPeopleIds = toggle(effectiveIds(app, f.dawnPeopleIds), b.dataset.id))),
  'dawn-ppl-all': (b, e, app) => update(app, (f) => (f.dawnPeopleIds = null)),
  'dawn-ppl-none': (b, e, app) => update(app, (f) => (f.dawnPeopleIds = [])),
  rounds: (b, e, app) => update(app, (f) => (f.rounds = Math.max(1, Math.min(MAX_ROUNDS, (+f.rounds || 1) + +b.dataset.d)))),
  'ex-add': (b, e, app) => openExceptionSheet(app, form(app), effectiveIds),
  'ex-del': (b, e, app) => update(app, (f) => f.exceptions.splice(+b.dataset.i, 1)),
  generate: (b, e, app) => generate(app),
};
