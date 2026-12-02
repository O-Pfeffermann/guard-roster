// Tiny DOM helpers shared by the views.
export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Hebrew-safe time range: always reads start→end left-to-right. */
export const ltrSpan = (s) => `<span class="ltr-num" dir="ltr">${esc(s)}</span>`;
