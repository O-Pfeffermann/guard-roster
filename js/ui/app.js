// App shell: state, rendering, event delegation, settings sheet, toast, service worker.
import * as S from '../storage.js';
import { todayISO } from '../core/time.js';
import * as rosterView from './roster-view.js';
import * as setupView from './config-view.js';
import * as resultView from './result-view.js';
import * as historyView from './history-view.js';

const views = { roster: rosterView, setup: setupView, result: resultView, history: historyView };
const TITLES = { roster: 'רשימת אנשים', setup: 'יצירת שמירה', result: 'רשימת שמירה', history: 'היסטוריה' };

export { esc } from './dom.js';

function defaultForms(settings) {
  const shift = () => ({
    date: todayISO(), start: '20:00', end: '08:00', useSections: false, mode: 'rotate',
    sections: [], peopleIds: null, rounds: 1, minRestMin: settings.minRestMin, exceptions: [],
    // optional כוננות עם שחר attached to this list
    addDawn: false, dawnStart: settings.dawn.start, dawnEnd: settings.dawn.end, dawnOthers: settings.dawn.others, dawnPeopleIds: null,
    dawnGuard: true, dawnSleep: true, dawnSleepHours: 4, // guard comes from the group; sleep before the standby
  });
  return {
    type: 'sg', sg: shift(), mishtach: shift(),
    kitchen: { date: todayISO(), peopleIds: null },
  };
}

function loadForms(settings) {
  const d = defaultForms(settings);
  const saved = S.getForms();
  const f = { ...d, ...saved };
  for (const k of ['sg', 'mishtach', 'kitchen']) {
    f[k] = { ...d[k], ...(saved[k] || {}) };
    if (f[k].date < todayISO()) f[k].date = todayISO();
  }
  if (!d[f.type]) f.type = d.type; // saved by a version that had other tabs
  return f;
}

export const app = {
  tab: 'setup',
  people: S.getPeople(),
  settings: S.getSettings(),
  forms: null,
  result: S.getResult(), // {kind:'shifts', schedule, issues, dawn?, dawnIssues?} | {kind:'dawn' | 'kitchen', roster, issues}
  swapSel: null,

  nameOf(id) {
    return this.people.find((p) => p.id === id)?.name ?? '(נמחק)';
  },
  activePeople() {
    return this.people.filter((p) => p.active);
  },
  refreshPeople() {
    this.people = S.getPeople();
  },
  saveForms() {
    S.saveForms(this.forms);
  },
  setResult(r) {
    this.result = r;
    this.swapSel = null;
    S.saveResult(r);
  },
  go(tab) {
    this.tab = tab;
    this.render();
    window.scrollTo(0, 0);
  },
  render() {
    for (const [name, view] of Object.entries(views)) {
      const el = document.getElementById(`view-${name}`);
      el.hidden = name !== this.tab;
      if (name === this.tab) el.innerHTML = view.render(this);
    }
    document.getElementById('screen-title').textContent = TITLES[this.tab];
    document.querySelectorAll('.tabbar [data-tab]').forEach((b) =>
      b.setAttribute('aria-selected', String(b.dataset.tab === this.tab)),
    );
  },
  toast(msg) {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => (t.hidden = true), 2500);
  },
  openSheet(html) {
    const d = document.getElementById('sheet');
    d.innerHTML = `<div class="sheet-handle"></div>${html}`;
    if (!d.open) d.showModal();
  },
  closeSheet() {
    const d = document.getElementById('sheet');
    if (d.open) d.close();
  },
};
app.forms = loadForms(app.settings);

// ---- settings sheet ----
function settingsHtml() {
  const s = app.settings;
  return `
  <div class="sheet-body">
    <h3>הגדרות</h3>
    <label class="field">ימי חישוב הוגנות (כמה ימים אחורה)
      <input type="number" id="set-lookback" min="1" max="60" value="${s.lookbackDays}" inputmode="numeric"></label>
    <label class="field">מנוחה מינימלית ברירת מחדל (דקות)
      <input type="number" id="set-rest" min="0" step="5" value="${s.minRestMin}" inputmode="numeric"></label>
    <div class="muted">ברירת מחדל לכוננות עם שחר</div>
    <div class="grid3">
      <label class="field">התחלה<input type="time" id="set-dawn-start" step="300" value="${s.dawn.start}"></label>
      <label class="field">סיום<input type="time" id="set-dawn-end" step="300" value="${s.dawn.end}"></label>
      <label class="field">חיילים<input type="number" id="set-dawn-others" min="0" value="${s.dawn.others}" inputmode="numeric"></label>
    </div>
    <div class="muted">גיבוי (מומלץ — הנתונים שמורים רק בטלפון)</div>
    <div class="grid2">
      <button class="btn" data-action="export">ייצוא JSON</button>
      <button class="btn" data-action="import">ייבוא JSON</button>
    </div>
    <button class="btn btn-danger" data-action="clear-history" style="width:100%">איפוס היסטוריית הוגנות</button>
  </div>
  <div class="sheet-actions">
    <button class="btn btn-primary" data-action="save-settings">שמור</button>
    <button class="btn" data-action="sheet-close">ביטול</button>
  </div>`;
}

const globalActions = {
  tab: (t) => app.go(t.dataset.tab),
  'open-settings': () => app.openSheet(settingsHtml()),
  'sheet-close': () => app.closeSheet(),
  'save-settings': () => {
    const v = (id) => document.getElementById(id).value;
    app.settings = {
      ...app.settings,
      lookbackDays: Math.max(1, +v('set-lookback') || 7),
      minRestMin: Math.max(0, +v('set-rest') || 0),
      dawn: { start: v('set-dawn-start') || '05:30', end: v('set-dawn-end') || '07:00', others: Math.max(0, +v('set-dawn-others') || 0) },
    };
    S.saveSettings(app.settings);
    app.closeSheet();
    app.toast('ההגדרות נשמרו');
  },
  export: async () => {
    const blob = new Blob([S.exportAll()], { type: 'application/json' });
    const name = `guard-backup-${todayISO()}.json`;
    const file = new File([blob], name, { type: 'application/json' });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return; } catch (e) { if (e?.name === 'AbortError') return; }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
  },
  import: () => document.getElementById('import-file').click(),
  'clear-history': () => {
    if (!confirm('לאפס את חישוב ההוגנות? הרשימות השמורות יישארו בלשונית "היסטוריה", אבל לא ייספרו.')) return;
    S.clearHistory();
    app.toast('ההיסטוריה אופסה');
  },
};

document.getElementById('import-file').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  const text = await f.text();
  // A history from somebody else is added to what is here; a backup replaces everything.
  const handoff = S.isHandoff(text);
  if (!handoff && !confirm('זה קובץ גיבוי: הוא יחליף את כל הנתונים הקיימים. להמשיך?')) return;
  try {
    const added = handoff ? S.importHandoff(text) : S.importAll(text);
    app.refreshPeople();
    app.settings = S.getSettings();
    app.forms = loadForms(app.settings);
    app.closeSheet();
    app.render();
    app.toast(handoff ? `ההיסטוריה נוספה: ${added.lists} רשימות חדשות, ${added.people} אנשים חדשים` : 'הגיבוי יובא בהצלחה');
  } catch {
    app.toast('הקובץ לא תקין');
  }
});

// ---- event delegation: data-action (click), data-change (change), data-submit (submit) ----
function dispatch(kind, e) {
  const t = e.target.closest(`[data-${kind}]`);
  if (!t) return;
  const name = t.dataset[kind];
  const handler =
    kind === 'action' && globalActions[name]
      ? globalActions[name]
      : Object.values(views).map((v) => v.handlers?.[name]).find(Boolean);
  if (!handler) return;
  if (kind === 'submit') e.preventDefault();
  handler(t, e, app);
}
document.addEventListener('click', (e) => dispatch('action', e));
document.addEventListener('change', (e) => dispatch('change', e));
document.addEventListener('submit', (e) => dispatch('submit', e));
document.getElementById('sheet').addEventListener('click', (e) => {
  if (e.target.id === 'sheet') app.closeSheet(); // tap on backdrop
});

// A list approved before full lists were kept: save it now, while it is still here.
const current = app.result && (app.result.roster || app.result.schedule);
if (current?.confirmedAt && !S.getArchive().some((x) => x.id === current.id)) S.addToArchive(app.result);

app.render();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
