// Time helpers. All engine times are integer minutes from 00:00 of the roster date
// (values >= 1440 mean "next day").

export const DAY = 1440;

const pad = (n) => String(n).padStart(2, '0');

/** "HH:MM" -> minutes (0..1439), NaN when invalid. Numbers pass through. */
export function parseHHMM(s) {
  if (typeof s === 'number') return s;
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(s ?? '').trim());
  if (!m) return NaN;
  const h = +m[1], mi = +m[2];
  if (h > 23 || mi > 59) return NaN;
  return h * 60 + mi;
}

/** minutes (any day) -> "HH:MM" */
export function fmt(min) {
  const t = ((Math.round(min) % DAY) + DAY) % DAY;
  return `${pad(Math.floor(t / 60))}:${pad(t % 60)}`;
}

/** Time-of-day -> absolute minutes, pushed to the next day when earlier than base. */
export function toAbs(hhmm, base) {
  let m = parseHHMM(hhmm);
  if (m < base) m += DAY;
  return m;
}

/** A from–to window -> [a, b) absolute, b always after a (a window may cross midnight). */
export function rangeAbs(from, to, base) {
  const a = toAbs(from, base);
  let b = toAbs(to, base);
  while (b <= a) b += DAY;
  return [a, b];
}

export const roundTo5 = (m) => Math.round(m / 5) * 5;

export const overlap = (a1, a2, b1, b2) => Math.max(0, Math.min(a2, b2) - Math.max(a1, b1));

/** Duration in Hebrew: "55 דק׳", "שעה", "שעתיים", "1:30 ש׳" (geresh ׳ keeps RTL order intact). */
export function fmtDur(min) {
  if (min < 60) return `${min} דק׳`;
  const h = Math.floor(min / 60), m = min % 60;
  if (m) return `${h}:${pad(m)} ש׳`;
  return h === 1 ? 'שעה' : h === 2 ? 'שעתיים' : `${h} שעות`;
}

/** "YYYY-MM-DD" difference in whole days (b - a). */
export function daysBetween(a, b) {
  const da = Date.UTC(...ymd(a)), db = Date.UTC(...ymd(b));
  return Math.round((db - da) / 86400000);
}

function ymd(s) {
  const [y, m, d] = String(s).split('-').map(Number);
  return [y, m - 1, d];
}

export function todayISO(now = new Date()) {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

const HE_DAYS = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];

/** "2026-12-02" -> "יום ד׳ 02/12" */
export function fmtDateHe(iso) {
  if (!iso) return '';
  const [y, m, d] = ymd(iso);
  const wd = new Date(Date.UTC(y, m, d)).getUTCDay();
  return `יום ${HE_DAYS[wd]} ${pad(d)}/${pad(m + 1)}`;
}
