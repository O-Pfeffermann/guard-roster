// Issue code -> Hebrew text. Issues are {severity:'error'|'warn'|'info', code, params}.
import { fmt, fmtDur } from './time.js';

const T = {
  bad_time: (p) => `שעה לא תקינה: ${p.value}`,
  zero_duration: () => 'שעת ההתחלה זהה לשעת הסיום — חושב כ-24 שעות',
  sections_gap: () => 'הקטעים לא מכסים ברצף את כל זמן השמירה',
  rounded: () => 'חלק מהשעות עוגלו ל-5 דקות',
  fixed_outside: (p) => `השעה הקבועה של ${p.name} מחוץ לזמן השמירה`,
  fixed_overlap: (p) => `השעה הקבועה של ${p.name} חופפת לזו של ${p.other}`,
  fixed_cross_section: (p) => `השעה הקבועה של ${p.name} חוצה בין קטעים`,
  separate_overlap: (p) => `${p.name} נבחר ביותר מקטע אחד (במצב "אנשים שונים לכל קטע")`,
  no_people: (p) => `לא נבחרו אנשים${p.sec ? ` לקטע "${p.sec}"` : ''}`,
  auto_excluded: (p) => `${p.name} לא זמין בכל קטע "${p.sec}" — הוצא מהקטע`,
  gap: (p) => `אין מי שישמור ב-${fmt(p.from)}–${fmt(p.to)}`,
  too_short: (p) => `אין מספיק זמן${p.sec ? ` בקטע "${p.sec}"` : ''} לכל המשמרות (פחות מ-5 דק׳ למשמרת) — ${p.count} לא שובצו`,
  fixed_len_ignored: (p) => `לא ניתן לכבד את האורך הקבוע של ${p.name} — האורך הותאם`,
  unavailable_violated: (p) => `${p.name} שובץ ב-${fmt(p.from)}–${fmt(p.to)} למרות שאינו זמין — אין חלופה`,
  rest_violated: (p) => `${p.name}: רק ${fmtDur(p.gap)} מנוחה בין משמרות (מינימום ${fmtDur(p.min)})`,
  double: (p) => `${p.name} משובץ פעמיים בקטע "${p.sec}"`,
  extra_shift: (p) => `${p.name} משובץ ליותר מ-${p.max} משמרות${p.sec ? ` בקטע "${p.sec}"` : ''}`,
  back_to_back: (p) => `${p.name} שומר שתי משמרות ברצף: ${fmt(p.from)}–${fmt(p.to)}`,
  spread: (p) => `הפרש של ${p.diff} דק׳ בין אורכי המשמרות בקטע "${p.sec}" עקב שעות קבועות`,
  no_soldier: () => 'אין חייל זמין למטבח (מפקדים לא נכללים)',
  no_commander: () => 'אין מפקד זמין — נבחר חייל במקומו',
  dawn_guard_outside: (p) => `${p.name} שומר ב-${fmt(p.from)}–${fmt(p.to)}, בזמן הכוננות, אבל לא נמצא בכוננות`,
  dawn_clash: (p) => `${p.name} שומר ב-${fmt(p.from)}–${fmt(p.to)} וגם בכוננות באותו זמן`,
  dawn_sleep: (p) => `${p.name}: רק ${fmtDur(p.gap)} לשינה בין השמירה לכוננות (מינימום ${fmtDur(p.min)})`,
  too_few: (p) => `רק ${p.have} זמינים (נדרשו ${p.need})`,
};

export const SEVERITY_ICON = { error: '⛔', warn: '⚠️', info: 'ℹ️' };

/** nameOf(id) -> display name; issue params may hold personId/otherId. */
export function issueText(issue, nameOf = (id) => id) {
  const p = { ...issue.params };
  if (p.personId != null) p.name = nameOf(p.personId);
  if (p.otherId != null) p.other = nameOf(p.otherId);
  const f = T[issue.code];
  return f ? f(p) : issue.code;
}

export const issue = (severity, code, params = {}) => ({ severity, code, params });

export const TYPE_LABEL = { sg: 'שמירת ש.ג.', mishtach: 'שמירת משטח', dawn: 'כוננות עם שחר', kitchen: 'תורן מטבח' };
