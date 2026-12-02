// Tab "אנשים": the saved roster.
import * as S from '../storage.js';
import { esc } from './dom.js';

export function render(app) {
  const people = app.people;
  const active = people.filter((p) => p.active).length;
  const cmd = people.filter((p) => p.isCommander).length;
  const rows = people
    .map(
      (p) => `
      <li class="${p.active ? '' : 'inactive'}">
        <span class="grow">${esc(p.name)}</span>
        <button class="chip" data-action="toggle-cmd" data-id="${p.id}" aria-pressed="${p.isCommander}">מפקד</button>
        <input type="checkbox" class="switch" data-change="toggle-active" data-id="${p.id}" ${p.active ? 'checked' : ''} aria-label="פעיל">
        <button class="icon-btn" data-action="del-person" data-id="${p.id}" aria-label="מחק">🗑️</button>
      </li>`,
    )
    .join('');
  return `
    <form class="card" data-submit="add-person">
      <div class="row">
        <input type="text" id="new-name" placeholder="שם החייל (אפשר כמה, מופרדים בפסיק)" autocomplete="off" enterkeyhint="done">
        <button class="btn" type="submit" style="background:var(--accent);color:var(--accent-text);border:0">+ הוסף</button>
      </div>
    </form>
    ${people.length ? `<p class="muted">פעילים: ${active} מתוך ${people.length} • מפקדים: ${cmd} • הסירו סימון "פעיל" למי שבבית</p>` : ''}
    <div class="card">
      ${people.length ? `<ul class="list">${rows}</ul>` : '<div class="empty">אין עדיין אנשים ברשימה. הוסף שמות למעלה כדי להתחיל.</div>'}
    </div>`;
}

export const handlers = {
  'add-person': (form, e, app) => {
    const input = form.querySelector('#new-name');
    const names = input.value.split(/[,\n،]/).map((s) => s.trim()).filter(Boolean);
    let added = 0, dup = 0;
    for (const n of names) (S.addPerson(n) ? added++ : dup++);
    app.refreshPeople();
    app.render();
    if (dup) app.toast(added ? `נוספו ${added}, ${dup} כבר קיימים` : 'השם כבר קיים ברשימה');
    document.getElementById('new-name')?.focus();
  },
  'toggle-cmd': (btn, e, app) => {
    const p = app.people.find((x) => x.id === btn.dataset.id);
    S.updatePerson(p.id, { isCommander: !p.isCommander });
    app.refreshPeople();
    app.render();
  },
  'toggle-active': (input, e, app) => {
    S.updatePerson(input.dataset.id, { active: input.checked });
    app.refreshPeople();
    app.render();
  },
  'del-person': (btn, e, app) => {
    const p = app.people.find((x) => x.id === btn.dataset.id);
    if (!confirm(`למחוק את ${p.name} מהרשימה?`)) return;
    S.removePerson(p.id);
    app.refreshPeople();
    app.render();
  },
};
