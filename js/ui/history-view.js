// Tab "היסטוריה": approved lists, and handing the history over to somebody else.
import * as S from '../storage.js';
import { fmt, fmtDateHe, fmtDur, daysBetween, todayISO } from '../core/time.js';
import { TYPE_LABEL } from '../core/messages.js';
import { toRows, toWhatsAppText, toSummaryText, renderCanvas, shareText, shareImage, shareFile } from '../share.js';
import { esc, ltrSpan } from './dom.js';

const APP_URL = 'https://o-pfeffermann.github.io/guard-roster/';
const objOf = (entry) => entry.result.roster || entry.result.schedule;
// Names as they were when the list was approved, so deleting a person doesn't change old lists.
const namesOf = (app, entry) => (id) => entry.names[id] ?? app.nameOf(id);
const byNewest = (a, b) => b.date.localeCompare(a.date) || (b.savedAt || 0) - (a.savedAt || 0);

function summary(entry) {
  const o = objOf(entry);
  const { kind } = entry.result;
  const base = { id: entry.id, date: o.date, savedAt: entry.savedAt, title: TYPE_LABEL[o.type], dawn: !!entry.result.dawn };
  if (kind === 'kitchen') return { ...base, note: esc(entry.names[o.personId] ?? '') };
  const isDawn = kind === 'dawn';
  const people = isDawn ? o.memberIds.length + 1 : new Set(o.sections.flatMap((s) => s.slots.map((x) => x.personId))).size;
  const time = isDawn ? `${o.start}–${o.end}` : `${fmt(o.start)}–${fmt(o.end)}`;
  return { ...base, note: `${ltrSpan(time)} · ${people} אנשים` };
}

/** Records approved before full lists were kept: only the minutes are known. */
function minutesOnly(archive) {
  const known = new Set(archive.flatMap((e) => [e.id, e.result.dawn?.id]));
  return S.getHistory().filter((r) => !known.has(r.scheduleId))
    .map((r) => ({ id: r.scheduleId, date: r.date, savedAt: r.savedAt, title: TYPE_LABEL[r.type], note: `דקות בלבד · ${Object.keys(r.minutesByPerson).length} אנשים`, old: true }));
}

export function render() {
  const archive = S.getArchive();
  const rows = [...archive.map(summary), ...minutesOnly(archive)].sort(byNewest);
  const list = rows.map((r) => `<li class="shift" data-action="${r.old ? 'hist-old' : 'hist-open'}" data-id="${r.id}">
      <span class="grow"><b>${r.title}</b>${r.dawn ? ' <span class="badge">+ כוננות</span>' : ''}
        <span class="muted" style="display:block">${fmtDateHe(r.date)} · ${r.note}</span></span>
      <span class="muted">‹</span></li>`).join('');
  return `
    <div class="card"><h2>העברה למישהו אחר</h2>
      <div class="grid2">
        <button class="btn" data-action="hist-send">📤 שלח היסטוריה</button>
        <button class="btn" data-action="import">📥 קבל היסטוריה</button>
      </div></div>
    <div class="card"><h2>רשימות שאושרו</h2>
      ${rows.length ? `<ul class="list">${list}</ul>` : '<div class="muted">עדיין אין רשימות. כל רשימה שתאשר או תשתף תישמר כאן.</div>'}
      <p class="muted" style="margin-bottom:0">רשימות נשמרות 60 יום.</p></div>`;
}

const entryOf = (id) => S.getArchive().find((e) => e.id === id);

function openEntry(app, entry) {
  const d = toRows(entry.result, namesOf(app, entry));
  const range = (s) => esc(s).replace(/\d\d:\d\d–\d\d:\d\d/g, ltrSpan);
  const groups = d.groups.map((g) => `${g.name ? `<div class="sec-head"><span>${range(g.name)}</span></div>` : ''}
    <ul class="list">${g.rows.map((r) => `<li>${g.nameOnly ? '<span>🍽️</span>' : `<span style="min-width:108px;font-weight:600">${g.dawn ? (r.time === 'מפקד' ? '⭐ מפקד' : `${r.time}.`) : ltrSpan(r.time)}</span>`}
      <span class="grow">${esc(r.name)}</span><span class="muted">${r.dur}</span></li>`).join('')}</ul>`).join('');
  app.openSheet(`<div class="sheet-body"><h3>${d.title}</h3><div class="muted" style="margin-top:0">${range(d.sub)}</div>
      ${groups}
      <div class="grid2">
        <button class="btn" data-action="hist-text" data-id="${entry.id}">💬 וואטסאפ</button>
        <button class="btn" data-action="hist-img" data-id="${entry.id}">🖼️ תמונה</button>
        <button class="btn" data-action="hist-edit" data-id="${entry.id}">✏️ פתח לעריכה</button>
        <button class="btn btn-danger" data-action="hist-del" data-id="${entry.id}">מחק</button>
      </div></div>
    <div class="sheet-actions"><button class="btn" data-action="sheet-close" style="grid-column:1/-1">סגור</button></div>`);
}

const SEND_NOTE = `היסטוריית השמירות מצורפת. כדי להמשיך ממנה:
1. שמור את הקובץ בטלפון
2. פתח את ${APP_URL}
3. היסטוריה ← קבל היסטוריה ← בחר את הקובץ`;

export const handlers = {
  'hist-open': (li, e, app) => openEntry(app, entryOf(li.dataset.id)),
  'hist-old': (li, e, app) => {
    const r = S.getHistory().find((x) => x.scheduleId === li.dataset.id);
    const rows = Object.entries(r.minutesByPerson)
      .map(([id, m]) => `<li><span class="grow">${esc(app.nameOf(id))}</span><span class="muted">${r.type === 'dawn' || r.type === 'kitchen' ? '' : fmtDur(m)}</span></li>`).join('');
    app.openSheet(`<div class="sheet-body"><h3>${TYPE_LABEL[r.type]}</h3>
        <div class="muted" style="margin-top:0">${fmtDateHe(r.date)} · הרשימה המלאה לא נשמרה, רק מי שמר וכמה.</div><ul class="list">${rows}</ul></div>
      <div class="sheet-actions"><button class="btn" data-action="sheet-close" style="grid-column:1/-1">סגור</button></div>`);
  },
  'hist-text': async (b, e, app) => {
    const entry = entryOf(b.dataset.id);
    if ((await shareText(toWhatsAppText(entry.result, namesOf(app, entry)))) === 'copied') app.closeSheet(), app.toast('הטקסט הועתק — הדבק בוואטסאפ');
  },
  'hist-img': async (b, e, app) => {
    const entry = entryOf(b.dataset.id), o = objOf(entry);
    const canvas = renderCanvas(entry.result, namesOf(app, entry), { dark: matchMedia('(prefers-color-scheme: dark)').matches });
    if ((await shareImage(canvas, `שמירות-${o.type}-${o.date}.png`)) === 'downloaded') app.closeSheet(), app.toast('התמונה נשמרה');
  },
  'hist-edit': (b, e, app) => {
    const cur = app.result && (app.result.roster || app.result.schedule);
    if (cur && !cur.confirmedAt && !confirm('הרשימה הנוכחית בלשונית "תוצאה" לא אושרה ותוחלף. להמשיך?')) return;
    app.setResult(entryOf(b.dataset.id).result);
    app.closeSheet();
    app.go('result');
  },
  'hist-del': (b, e, app) => {
    if (!confirm('למחוק את הרשימה? היא תוסר גם מחישוב ההוגנות, ואי אפשר לשחזר אותה.')) return;
    const id = b.dataset.id;
    S.removeFromArchive(id);
    const cur = app.result && (app.result.roster || app.result.schedule);
    if (cur?.id === id) {
      cur.confirmedAt = null;
      app.setResult(app.result);
    }
    app.closeSheet();
    app.render();
    app.toast('הרשימה נמחקה');
  },
  'hist-send': (b, e, app) => {
    if (!S.getHistory().length && !S.getArchive().length) return app.toast('עדיין אין היסטוריה לשלוח');
    app.openSheet(`<div class="sheet-body"><h3>שלח היסטוריה</h3>
        <button class="btn btn-primary" data-action="hist-send-file">📁 קובץ למי שמחליף אותי</button>
        <div class="muted">המחליף טוען את הקובץ באפליקציה וממשיך מאותה נקודה: אנשים, רשימות והוגנות.</div>
        <button class="btn" style="width:100%" data-action="hist-send-text">💬 סיכום לקריאה בוואטסאפ</button>
        <div class="muted">הרשימות מ-${app.settings.lookbackDays} הימים האחרונים וסך השמירות של כל אחד. לא צריך אפליקציה.</div></div>
      <div class="sheet-actions"><button class="btn" data-action="sheet-close" style="grid-column:1/-1">ביטול</button></div>`);
  },
  'hist-send-file': async (b, e, app) => {
    // .txt and not .json: Android browsers refuse to share .json files.
    const r = await shareFile(S.exportHandoff(), `guard-history-${todayISO()}.txt`, SEND_NOTE);
    if (r === 'cancelled') return;
    app.closeSheet();
    app.toast(r === 'downloaded' ? 'הקובץ נשמר בהורדות — שלח אותו למחליף' : 'ההיסטוריה נשלחה');
  },
  'hist-send-text': async (b, e, app) => {
    const days = app.settings.lookbackDays;
    const recent = (date) => daysBetween(date, todayISO()) <= days;
    const entries = S.getArchive().filter((x) => recent(objOf(x).date))
      .sort((x, y) => objOf(x).date.localeCompare(objOf(y).date) || x.savedAt - y.savedAt);
    const records = S.getHistory().filter((r) => recent(r.date));
    if (!entries.length && !records.length) return app.toast(`אין רשימות מ-${days} הימים האחרונים`);
    const names = Object.assign({}, ...entries.map((x) => x.names));
    const nameOf = (id) => app.people.find((p) => p.id === id)?.name ?? names[id] ?? '(נמחק)';
    const r = await shareText(toSummaryText(entries.map((x) => toWhatsAppText(x.result, namesOf(app, x))), records, nameOf, days));
    if (r === 'cancelled') return;
    app.closeSheet();
    app.toast(r === 'copied' ? 'הסיכום הועתק — הדבק בוואטסאפ' : 'הסיכום נשלח');
  },
};
