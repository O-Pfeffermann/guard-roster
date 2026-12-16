// Tab "תוצאה": the generated list, tap-to-swap, regenerate, share, confirm.
import * as S from '../storage.js';
import { fmt, fmtDur, fmtDateHe, overlap } from '../core/time.js';
import { issueText, SEVERITY_ICON, TYPE_LABEL } from '../core/messages.js';
import { validate, swapSlots, minutesByPerson } from '../core/engine.js';
import { dawnRecord, dawnFault } from '../core/dawn.js';
import { kitchenRecord } from '../core/kitchen.js';
import { toWhatsAppText, renderCanvas, shareText, shareImage } from '../share.js';
import { runShifts, runDawn, runLinked, runKitchen } from './config-view.js';
import { esc, ltrSpan } from './dom.js';

const range = (a, b) => `${fmt(a)}–${fmt(b)}`;

function issuesCard(app, issues) {
  const shown = issues.filter((i) => i.severity !== 'info' || i.code !== 'rounded');
  if (!shown.length) return '';
  const warnish = shown.some((i) => i.severity !== 'info');
  return `<div class="card ${warnish ? 'issues' : ''}"><ul>${shown
    .map((i) => `<li>${SEVERITY_ICON[i.severity]} ${esc(issueText(i, (id) => app.nameOf(id)))}</li>`).join('')}</ul></div>`;
}

function shiftsHtml(app, s) {
  return s.sections.map((sec, si) => `
    ${sec.name ? `<div class="sec-head"><span>${esc(sec.name)}</span>${ltrSpan(range(sec.start, sec.end))}</div>` : ''}
    <ul class="list">${sec.slots.map((sl, k) => {
      const sel = app.swapSel && app.swapSel[0] === si && app.swapSel[1] === k;
      const cls = ['shift', sl.kind === 'pinned' ? 'pinned' : '', sl.warn ? 'warn' : '', sel ? 'selected' : ''].join(' ');
      return `<li class="${cls}" data-action="pick" data-si="${si}" data-k="${k}">
        <span class="time">${ltrSpan(range(sl.start, sl.end))}</span>
        <span class="name">${esc(app.nameOf(sl.personId))}</span>
        <span class="dur">${fmtDur(sl.end - sl.start)}</span>${sl.warn ? '<span>⚠️</span>' : ''}</li>`;
    }).join('')}</ul>`).join('');
}

/** schedule: the shift list this group is attached to, if any (marks who is on guard or short on sleep). */
function dawnHtml(app, r, schedule) {
  const d = schedule?.constraints.dawn;
  const slots = d ? schedule.sections.flatMap((s) => s.slots) : [];
  const row = (id, label, idx) => {
    const mine = slots.filter((s) => s.personId === id);
    const bad = mine.some((s) => dawnFault(s, d));
    const guard = mine.find((s) => overlap(s.start, s.end, d.start, d.end));
    const note = `${bad ? '⚠️ ' : ''}${guard ? `שומר ${ltrSpan(range(guard.start, guard.end))}` : 'החלף ›'}`;
    return `<li class="shift${bad ? ' warn' : ''}" data-action="dawn-pick" data-idx="${idx}">
      <span class="time">${label}</span><span class="name">${esc(app.nameOf(id))}</span><span class="dur">${note}</span></li>`;
  };
  return `<ul class="list">${row(r.commanderId, '⭐ מפקד', -1)}${r.memberIds.map((id, i) => row(id, `${i + 1}.`, i)).join('')}</ul>`;
}

const kitchenHtml = (app, r) => `<ul class="list"><li class="shift" data-action="kitchen-pick">
    <span style="font-size:1.4rem">🍽️</span><span class="name">${esc(app.nameOf(r.personId))}</span><span class="dur">החלף ›</span></li></ul>`;

export function render(app) {
  const res = app.result;
  if (!res) return '<div class="card empty">עדיין לא נוצרה רשימה. עבור ללשונית "יצירה" ובחר משתתפים.</div>';
  const isShifts = res.kind === 'shifts';
  const obj = res.roster || res.schedule;
  const when = isShifts ? range(obj.start, obj.end) : res.kind === 'dawn' ? `${obj.start}–${obj.end}` : '';
  const body = { shifts: shiftsHtml, dawn: dawnHtml, kitchen: kitchenHtml }[res.kind];
  const banner = app.swapSel
    ? `<div class="swap-banner"><span>החלפה עם ${esc(app.nameOf(slotAt(res.schedule, app.swapSel).personId))} — בחר משמרת נוספת</span><button data-action="swap-cancel">ביטול</button></div>`
    : '';
  return `
    ${banner}
    <div class="card">
      <h2>${TYPE_LABEL[obj.type]}<span class="muted">${fmtDateHe(obj.date)}${when ? ` · ${ltrSpan(when)}` : ''}</span></h2>
      ${body(app, obj)}
      ${res.dawn ? `<div class="sec-head"><span>${TYPE_LABEL.dawn}</span>${ltrSpan(`${res.dawn.start}–${res.dawn.end}`)}</div>
        ${dawnHtml(app, res.dawn, obj)}` : ''}
      ${isShifts && !app.swapSel ? '<p class="muted" style="margin-bottom:0">לחיצה על שם ואז על שם נוסף מחליפה ביניהם.</p>' : ''}
    </div>
    ${issuesCard(app, [...(res.issues || []), ...(res.dawnIssues || [])])}
    <div class="sticky-cta"><div>
      <div class="actions">
        <button class="btn" data-action="regen">${res.kind === 'kitchen' ? '🔀 מישהו אחר' : '🔀 ערבב מחדש'}</button>
        <button class="btn" data-action="share-text">💬 וואטסאפ</button>
        <button class="btn" data-action="share-img">🖼️ תמונה</button>
      </div>
      ${obj.confirmedAt ? '<div class="confirmed">✓ נשמר בהיסטוריה</div>'
        : '<button class="btn btn-primary" data-action="confirm">אשר ושמור</button>'}
    </div></div>`;
}

const slotAt = (s, [si, k]) => s.sections[si].slots[k];
const dawnOf = (res) => res.roster || res.dawn; // standalone list, or the group attached to a shift list

function confirmResult(app, silent) {
  const res = app.result;
  const obj = res.roster || res.schedule;
  const record = { dawn: dawnRecord, kitchen: kitchenRecord, shifts: minutesByPerson }[res.kind];
  S.addHistory({
    scheduleId: obj.id, type: obj.type, date: obj.date,
    minutesByPerson: record(obj),
  });
  if (res.dawn) S.addHistory({ scheduleId: res.dawn.id, type: 'dawn', date: res.dawn.date, minutesByPerson: dawnRecord(res.dawn) });
  obj.confirmedAt = Date.now();
  S.addToArchive(res);
  app.setResult(res);
  app.render();
  if (!silent) app.toast('הרשימה אושרה ונשמרה בהיסטוריה');
}

function changed(app) {
  const res = app.result;
  (res.roster || res.schedule).confirmedAt = null;
  app.setResult(res);
  app.render();
}

const nameOf = (app) => (id) => app.nameOf(id);

export const handlers = {
  pick: (li, e, app) => {
    const s = app.result.schedule;
    const at = [+li.dataset.si, +li.dataset.k];
    if (slotAt(s, at).kind === 'pinned') return app.toast('משמרת קבועה (חריגה) — לא ניתן להחליף');
    if (!app.swapSel) {
      app.swapSel = at;
      return app.render();
    }
    if (app.swapSel[0] === at[0] && app.swapSel[1] === at[1]) {
      app.swapSel = null;
      return app.render();
    }
    const from = app.swapSel;
    app.result.issues = swapSlots(s, from, at);
    changed(app);
    for (const [si, k] of [from, at])
      document.querySelector(`[data-si="${si}"][data-k="${k}"]`)?.classList.add('flash');
    app.toast('המשמרות הוחלפו');
  },
  'swap-cancel': (b, e, app) => { app.swapSel = null; app.render(); },
  'kitchen-pick': (li, e, app) => {
    const r = app.result.roster;
    const pool = app.activePeople().filter((p) => !p.isCommander && p.id !== r.personId);
    app.openSheet(`<div class="sheet-body"><h3>להחליף את ${esc(app.nameOf(r.personId))} ב:</h3>
      <div class="chips">${pool.map((p) => `<button class="chip" data-action="kitchen-replace" data-id="${p.id}">${esc(p.name)}</button>`).join('') || '<span class="muted">אין חיילים נוספים</span>'}</div></div>
      <div class="sheet-actions"><button class="btn" data-action="sheet-close" style="grid-column:1/-1">ביטול</button></div>`);
  },
  'kitchen-replace': (b, e, app) => {
    app.result.roster.personId = b.dataset.id;
    app.closeSheet();
    changed(app);
  },
  'dawn-pick': (li, e, app) => {
    const r = dawnOf(app.result);
    const idx = +li.dataset.idx;
    const inList = new Set([r.commanderId, ...r.memberIds]);
    const pool = app.activePeople().filter((p) => !inList.has(p.id) && (r.config.peopleIds || []).includes(p.id));
    const others = app.activePeople().filter((p) => !inList.has(p.id) && !pool.includes(p));
    const btn = (p) => `<button class="chip" data-action="dawn-replace" data-idx="${idx}" data-id="${p.id}">${esc(p.name)}${p.isCommander ? ' ⭐' : ''}</button>`;
    app.openSheet(`<div class="sheet-body"><h3>להחליף את ${esc(app.nameOf(idx < 0 ? r.commanderId : r.memberIds[idx]))} ב:</h3>
      <div class="chips">${pool.map(btn).join('') || '<span class="muted">אין זמינים נוספים</span>'}</div>
      ${others.length ? `<div class="muted">לא סומנו כזמינים:</div><div class="chips">${others.map(btn).join('')}</div>` : ''}</div>
      <div class="sheet-actions"><button class="btn" data-action="sheet-close" style="grid-column:1/-1">ביטול</button></div>`);
  },
  'dawn-replace': (b, e, app) => {
    const r = dawnOf(app.result);
    const idx = +b.dataset.idx;
    if (idx < 0) r.commanderId = b.dataset.id;
    else r.memberIds[idx] = b.dataset.id;
    const s = app.result.schedule;
    if (s?.constraints.dawn) {
      s.constraints.dawn.group = [r.commanderId, ...r.memberIds];
      app.result.issues = validate(s);
    }
    app.closeSheet();
    changed(app);
  },
  regen: (b, e, app) => {
    const res = app.result;
    const old = res.roster || res.schedule;
    const out = res.kind === 'dawn' ? runDawn(app, old.config)
      : res.kind === 'kitchen' ? runKitchen(app, { ...old.config, skipIds: [...(old.config.skipIds || []), old.personId] }, old.id)
      : res.dawn ? runLinked(app, old.config, res.dawn.config) : runShifts(app, old.config);
    const fresh = out.roster || out.schedule;
    if (!fresh) return app.toast('לא ניתן ליצור מחדש — בדוק את ההגדרות');
    fresh.id = old.id; // same id: history entry gets replaced, not doubled
    const next = res.roster ? { kind: res.kind, roster: fresh, issues: out.issues } : { kind: 'shifts', schedule: fresh, issues: out.issues };
    if (out.dawn) Object.assign(next, { dawn: { ...out.dawn, id: res.dawn.id }, dawnIssues: out.dawnIssues });
    app.setResult(next);
    if (old.confirmedAt) app.toast('שים לב: יש לאשר שוב כדי לעדכן את ההיסטוריה');
    app.render();
  },
  'share-text': async (b, e, app) => {
    const r = await shareText(toWhatsAppText(app.result, nameOf(app)));
    if (r === 'cancelled') return;
    confirmResult(app, true);
    app.toast(r === 'copied' ? 'הטקסט הועתק — הדבק בוואטסאפ' : 'נשמר להיסטוריה');
  },
  'share-img': async (b, e, app) => {
    const dark = matchMedia('(prefers-color-scheme: dark)').matches;
    const canvas = renderCanvas(app.result, nameOf(app), { dark });
    const obj = app.result.roster || app.result.schedule;
    const r = await shareImage(canvas, `שמירות-${obj.type}-${obj.date}.png`);
    if (r === 'cancelled') return;
    confirmResult(app, true);
    app.toast(r === 'downloaded' ? 'התמונה נשמרה' : 'נשמר להיסטוריה');
  },
  confirm: (b, e, app) => confirmResult(app, false),
};

// Re-validate a stored schedule on load (warn flags are not trusted from storage).
export function revalidate(app) {
  if (app.result?.kind === 'shifts') app.result.issues = validate(app.result.schedule);
}
