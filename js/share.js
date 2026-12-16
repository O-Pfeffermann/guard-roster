// Sharing: WhatsApp-friendly text and a PNG image of the list.
import { fmt, fmtDur, fmtDateHe } from './core/time.js';
import { TYPE_LABEL } from './core/messages.js';

const RLM = '\u200F', LRI = '\u2066', PDI = '\u2069';
const ltr = (s) => `${LRI}${s}${PDI}`;
const range = (a, b) => `${fmt(a)}–${fmt(b)}`;

const dawnRows = (r, nameOf) => [
  { time: 'מפקד', name: nameOf(r.commanderId), dur: '' },
  ...r.memberIds.map((id, i) => ({ time: String(i + 1), name: nameOf(id), dur: '' })),
];

/**
 * Normalised rows for text + image.
 * result = {kind:'shifts', schedule, dawn?} | {kind:'dawn' | 'kitchen', roster}. `dawn` is a standby group attached to a shift list.
 */
export function toRows(result, nameOf) {
  if (result.kind === 'dawn') {
    const r = result.roster;
    return {
      title: TYPE_LABEL.dawn,
      sub: `${fmtDateHe(r.date)} · ${r.start}–${r.end}`,
      groups: [{ name: '', dawn: true, rows: dawnRows(r, nameOf) }],
    };
  }
  if (result.kind === 'kitchen') {
    const r = result.roster;
    return {
      title: TYPE_LABEL.kitchen, sub: fmtDateHe(r.date),
      groups: [{ name: '', nameOnly: true, rows: [{ time: '', name: nameOf(r.personId), dur: '' }] }],
    };
  }
  const s = result.schedule;
  const groups = s.sections.map((sec) => ({
    name: sec.name ? `${sec.name} (${range(sec.start, sec.end)})` : '',
    rows: sec.slots.map((sl) => ({
      time: range(sl.start, sl.end),
      name: nameOf(sl.personId),
      dur: fmtDur(sl.end - sl.start),
    })),
  }));
  const d = result.dawn;
  if (d) groups.push({ name: `${TYPE_LABEL.dawn} (${d.start}–${d.end})`, dawn: true, rows: dawnRows(d, nameOf) });
  return { title: TYPE_LABEL[s.type], sub: `${fmtDateHe(s.date)} · ${range(s.start, s.end)}`, groups };
}

export function toWhatsAppText(result, nameOf) {
  const d = toRows(result, nameOf);
  const lines = [`*${d.title}*`, RLM + d.sub.replace(/\d\d:\d\d–\d\d:\d\d/g, ltr), ''];
  for (const g of d.groups) {
    if (g.name) lines.push(`*${g.name.replace(/\d\d:\d\d–\d\d:\d\d/g, ltr)}*`);
    for (const r of g.rows) {
      if (g.dawn) lines.push(`${RLM}${r.time === 'מפקד' ? '⭐ מפקד:' : `${r.time}.`} ${r.name}`);
      else lines.push(g.nameOnly ? `${RLM}🍽️ ${r.name}` : `${RLM}${ltr(r.time)}  ${r.name}`);
    }
    lines.push('');
  }
  return lines.join('\n').trim();
}

// ---- image ----
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';

export function renderCanvas(result, nameOf, { dark = false } = {}) {
  const d = toRows(result, nameOf);
  const W = 720, PAD = 32, ROW = 52, HEAD = 120, GH = 50, DPR = 2;
  const rowsCount = d.groups.reduce((n, g) => n + g.rows.length, 0);
  const groupsWithName = d.groups.filter((g) => g.name).length;
  const H = HEAD + rowsCount * ROW + groupsWithName * GH + PAD;
  const c = document.createElement('canvas');
  c.width = W * DPR;
  c.height = H * DPR;
  const x = c.getContext('2d');
  x.scale(DPR, DPR);
  const col = dark
    ? { bg: '#161b17', text: '#edf2ee', muted: '#9aa89c', line: '#333d35', accent: '#4ade80', band: '#222923' }
    : { bg: '#ffffff', text: '#0f1410', muted: '#465047', line: '#c5ccc3', accent: '#1b5e20', band: '#e6eae5' };
  x.fillStyle = col.bg;
  x.fillRect(0, 0, W, H);

  const txt = (s, X, Y, { size = 22, weight = 400, color = col.text, align = 'right', dir = 'rtl' } = {}) => {
    x.font = `${weight} ${size}px ${FONT}`;
    x.fillStyle = color;
    x.direction = dir;
    x.textAlign = align;
    // Keep "20:00–08:00" in reading order inside RTL text (LRE … PDF embedding).
    if (dir === 'rtl') s = s.replace(/\d\d:\d\d–\d\d:\d\d/g, (m) => `\u202A${m}\u202C`);
    x.fillText(s, X, Y);
  };

  txt(d.title, W - PAD, 52, { size: 32, weight: 700, color: col.accent });
  txt(d.sub, W - PAD, 90, { size: 20, color: col.muted });
  let y = HEAD;
  for (const g of d.groups) {
    if (g.name) {
      x.fillStyle = col.band;
      x.fillRect(PAD, y + 6, W - 2 * PAD, GH - 12);
      txt(g.name, W - PAD - 12, y + GH / 2 + 7, { size: 20, weight: 700 });
      y += GH;
    }
    const isDawnTime = !!g.dawn;
    const timeW = g.nameOnly ? 0 : isDawnTime ? 90 : 170;
    g.rows.forEach((r, i) => {
      const base = y + ROW / 2 + 8;
      txt(r.time, W - PAD, base, {
        weight: 600, color: isDawnTime && i === 0 ? col.accent : col.text,
        dir: isDawnTime ? 'rtl' : 'ltr', align: 'right', size: isDawnTime ? 20 : 22,
      });
      txt(r.name, W - PAD - timeW, base, { size: 24, weight: 600 });
      if (r.dur) txt(r.dur, PAD, base, { size: 18, color: col.muted, align: 'left' });
      x.fillStyle = col.line;
      x.fillRect(PAD, y + ROW - 1, W - 2 * PAD, 1);
      y += ROW;
    });
  }
  return c;
}

const toBlob = (canvas) => new Promise((res) => canvas.toBlob(res, 'image/png'));

/** 'shared' | 'copied' | 'cancelled' */
export async function shareText(text) {
  if (navigator.share) {
    try {
      await navigator.share({ text });
      return 'shared';
    } catch (e) {
      if (e?.name === 'AbortError') return 'cancelled';
    }
  }
  await navigator.clipboard.writeText(text);
  return 'copied';
}

function download(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** 'shared' | 'downloaded' | 'cancelled' */
export async function shareImage(canvas, filename) {
  const blob = await toBlob(canvas);
  const file = new File([blob], filename, { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return 'shared';
    } catch (e) {
      if (e?.name === 'AbortError') return 'cancelled';
    }
  }
  download(blob, filename);
  return 'downloaded';
}

/** Several lists in one message, then per-person totals. records: history records; lists: ready texts. */
export function toSummaryText(lists, records, nameOf, days) {
  const t = {};
  for (const r of records)
    for (const [id, m] of Object.entries(r.minutesByPerson)) {
      t[id] ||= { min: 0, dawn: 0, kitchen: 0 };
      if (r.type === 'dawn' || r.type === 'kitchen') t[id][r.type]++;
      else t[id].min += m;
    }
  const totals = Object.entries(t)
    .sort(([, a], [, b]) => b.min - a.min || b.dawn - a.dawn)
    .map(([id, v]) => `${RLM}${nameOf(id)}: ${[v.min && fmtDur(v.min), v.dawn && `כוננות ×${v.dawn}`, v.kitchen && `מטבח ×${v.kitchen}`].filter(Boolean).join(' · ')}`);
  return [...lists, [`*סך הכל ב-${days} הימים האחרונים*`, ...totals].join('\n')].join('\n\n———\n\n');
}

/** Share a text file, with a covering note where supported. 'shared' | 'downloaded' | 'cancelled' */
export async function shareFile(content, filename, note) {
  const file = new File([content], filename, { type: 'text/plain' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text: note });
      return 'shared';
    } catch (e) {
      if (e?.name === 'AbortError') return 'cancelled';
    }
  }
  download(file, filename);
  return 'downloaded';
}
