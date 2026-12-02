// Per-person exceptions: bottom-sheet editor + tag text.
import { esc } from './dom.js';
import { fmtDur } from '../core/time.js';

const KINDS = [
  ['fixedLength', 'אורך משמרת קבוע'],
  ['fixedSlot', 'שעה קבועה'],
  ['unavailable', 'לא זמין בשעות'],
  ['exclude', 'לא משתתף בקטע'],
];

const secName = (f, id) => f.sections.find((s) => s.id === id)?.name ?? '';

/** Short Hebrew description shown as a tag on the setup screen. */
export function exceptionTag(app, f, e) {
  const n = app.nameOf(e.personId);
  const inSec = e.sectionId && f.useSections ? ` (${secName(f, e.sectionId)})` : '';
  switch (e.kind) {
    case 'fixedLength': return `${n}: משמרת של ${fmtDur(e.lengthMin)}${inSec}`;
    case 'fixedSlot': return `${n}: קבוע ⁦${e.from}–${e.to}⁩`;
    case 'unavailable': return `${n}: לא זמין ⁦${e.from}–${e.to}⁩`;
    case 'exclude': return `${n}: לא ב"${secName(f, e.sectionId)}"`;
    default: return n;
  }
}

let ctx = null; // {app, f}

function sectionSelect(f, allowAll) {
  return `<select id="ex-section">
    ${allowAll ? '<option value="">כל הקטעים</option>' : ''}
    ${f.sections.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select>`;
}

export function openExceptionSheet(app, f, effectiveIds) {
  ctx = { app, f };
  const sep = f.useSections && f.mode === 'separate';
  const ids = sep ? f.sections.flatMap((s) => effectiveIds(app, s.peopleIds || [])) : effectiveIds(app, f.peopleIds);
  const people = app.activePeople().filter((p) => ids.includes(p.id));
  if (!people.length) return app.toast('בחר קודם משתתפים');
  const kinds = KINDS.filter(([k]) => k !== 'exclude' || (f.useSections && !sep));
  app.openSheet(`
  <div class="sheet-body">
    <h3>חריגה לאדם</h3>
    <label class="field">חייל<select id="ex-person">${people.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></label>
    <div class="radio-list">${kinds.map(([k, l], i) =>
      `<label><input type="radio" name="ex-kind" value="${k}" data-change="ex-kind" ${i === 0 ? 'checked' : ''}>${l}</label>`).join('')}</div>
    <div data-grp="fixedLength">
      <label class="field">אורך המשמרת (דקות)<input type="number" id="ex-len" min="5" step="5" value="60" inputmode="numeric"></label>
      ${f.useSections ? `<label class="field" style="margin-top:var(--space-2)">בקטע${sectionSelect(f, true)}</label>` : ''}
    </div>
    <div data-grp="time" hidden class="grid2">
      <label class="field">מ-<input type="time" id="ex-from" step="300" value="${f.start}"></label>
      <label class="field">עד<input type="time" id="ex-to" step="300" value="${f.end}"></label>
    </div>
    <div data-grp="exclude" hidden>${f.useSections ? `<label class="field">קטע${sectionSelect(f, false).replace('ex-section', 'ex-section2')}</label>` : ''}</div>
    <p class="muted" id="ex-hint">שאר הזמן יחולק שווה בין כולם.</p>
  </div>
  <div class="sheet-actions">
    <button class="btn btn-primary" data-action="ex-save">שמור חריגה</button>
    <button class="btn" data-action="sheet-close">ביטול</button>
  </div>`);
}

const HINTS = {
  fixedLength: 'שאר הזמן יחולק שווה בין כולם.',
  fixedSlot: 'החייל ישמור בדיוק בשעות האלה, והשאר יסודרו סביבו.',
  unavailable: 'החייל לא ישובץ בשעות האלה (אם אפשר).',
  exclude: 'החייל לא ישמור בקטע הזה.',
};

export const handlers = {
  'ex-kind': (inp) => {
    const k = inp.value;
    const show = (g, on) => (document.querySelector(`[data-grp="${g}"]`).hidden = !on);
    show('fixedLength', k === 'fixedLength');
    show('time', k === 'fixedSlot' || k === 'unavailable');
    show('exclude', k === 'exclude');
    document.getElementById('ex-hint').textContent = HINTS[k];
  },
  'ex-save': () => {
    const { app, f } = ctx;
    const v = (id) => document.getElementById(id)?.value ?? '';
    const kind = document.querySelector('input[name="ex-kind"]:checked').value;
    const e = { personId: v('ex-person'), kind };
    if (kind === 'fixedLength') {
      e.lengthMin = Math.max(5, Math.round((+v('ex-len') || 0) / 5) * 5);
      e.sectionId = v('ex-section') || null;
    } else if (kind === 'exclude') {
      e.sectionId = v('ex-section2');
    } else {
      e.from = v('ex-from');
      e.to = v('ex-to');
      if (!e.from || !e.to || e.from === e.to) return app.toast('יש לבחור שעות התחלה וסיום');
    }
    f.exceptions.push(e);
    app.saveForms();
    app.closeSheet();
    app.render();
  },
};
