// Five Oaks Prep List core: schedule + document, shared by the command line generator
// (build_prep_list.js) and the web app (webapp/index.html).
//
// build({ menu, request, docx, logo, fonts }) back-schedules every component task from its
// course time and returns the docx Document with one dated sheet per prep day, plus the
// plain-text schedule report. It touches no files: the caller loads menu.json, the logo
// and the docx library, and packs the Document (Packer.toBuffer in Node, toBlob in a
// browser). Bad input throws PrepError.
//
// Request shape: see SKILL.md, Step 2.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FiveOaksPrep = factory();
})(typeof self !== 'undefined' ? self : this, function () {

class PrepError extends Error {}
const fail = (msg) => { throw new PrepError(msg); };

// ==========================================================================
// DATES AND OFFSETS
// ==========================================================================

// Dates are calendar days in local time. A Date is only ever built at local noon for day
// math (immune to DST shifts) or at the service clock time for the timeline.
const parseYMD = (s) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '').trim());
  if (!m) fail(`date "${s}" is not YYYY-MM-DD`);
  return new Date(+m[1], +m[2] - 1, +m[3], 12, 0, 0);
};
const ymd = (d) => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const parseClock = (s) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '').trim());
  if (!m) fail(`time "${s}" is not HH:MM (24-hour)`);
  return +m[1] * 60 + +m[2];
};

const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const longDate = (d) => `${DOW[d.getDay()]}, ${MON[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
const shortDate = (d) => `${DOW[d.getDay()].slice(0, 3)} ${d.getMonth() + 1}/${d.getDate()}`;
const clock = (mins) => {
  const h = Math.floor(mins / 60), m = mins % 60;
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};

// "-8 days, put ribeye roast in reefer to thaw" -> { days: -8, text }
// "-4 ½ hours, ...", "-1/2 hours, ...", "-15 minutes, ...", "0 hours, ...", "-0 hours, ..."
// The fractions are written as \u escapes so a browser reads this file correctly even
// when the server doesn't say it's UTF-8.
const parseAmount = (s) => s.replace(/\u00BD/g, ' 0.5').replace(/\u00BC/g, ' 0.25').replace(/\u00BE/g, ' 0.75')
  .trim().split(/\s+/).reduce((sum, part) => {
    const frac = /^(\d+)\/(\d+)$/.exec(part);
    const n = frac ? +frac[1] / +frac[2] : Number(part);
    if (!Number.isFinite(n)) throw new Error(part);
    return sum + n;
  }, 0);

const parseTask = (line, where) => {
  const m = /^\s*([-+]?)\s*([\d\s\u00BD\u00BC\u00BE/.]+?)\s*(days?|hours?|hrs?|minutes?|mins?)\s*,\s*(.+?)\s*$/i.exec(line);
  if (!m) fail(`${where}: cannot read "${line}" (expected "-N days|hours|minutes, task")`);
  let amount;
  try { amount = parseAmount(m[2]); } catch (e) { fail(`${where}: bad amount in "${line}"`); }
  const sign = m[1] === '+' ? 1 : (m[1] === '-' ? -1 : (amount === 0 ? 1 : -1));
  const unit = m[3].toLowerCase();
  const text = m[4].charAt(0).toUpperCase() + m[4].slice(1);
  if (unit.startsWith('day')) {
    if (!Number.isInteger(amount)) fail(`${where}: day offsets must be whole days ("${line}")`);
    // "0 days" means on the service itself, so it belongs on the timeline at course time.
    return amount === 0 ? { minutes: 0, text } : { days: sign * amount, text };
  }
  const minutes = Math.round(sign * amount * (unit.startsWith('h') ? 60 : 1));
  return { minutes, text };
};

// A task's check-off key: its component, its text as menu.json writes it, and the day (and
// clock time) it was scheduled for, hashed (FNV-1a) to a short field name. The same task
// gets the same key on every load; a dinner moved to another date gets fresh keys, so old
// checkmarks don't land on the new schedule.
const taskKey = (component, text, dateStr, minute) => {
  const s = `${component}|${text}|${dateStr}|${minute == null ? '' : minute}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return 't' + (h >>> 0).toString(36);
};

// ==========================================================================
// TEMPLATE CONSTANTS: Five Oaks house format
// ==========================================================================

// ---- Brand palette (Five Oaks) --------------------------------------------
// Source: /Users/cheflance/Five_Oaks/kit/FiveOaks_Brand_Colors.json. Matches fiveoaks-sop.
const GREEN = '407060';        // headings, table header fill, checkbox glyph
const TAN = 'C49E76';          // H1 rule only. Never text: 2.5:1 on white
const LIGHT = 'F2F5F3';        // alternate row fill
const TAN_TINT = 'F3ECE4';     // TAN at 20% over white, service group rows
const RULE_COLOR = 'C6D4CF';   // GREEN at 30% over white, table hairlines
const BODY_COLOR = '2B2B2B';   // Five Oaks charcoal
const CAPTION_COLOR = '555555';

// Wingdings 'o' is an open square, 'ü' a checkmark. Neither brand font carries U+2610 or
// U+2713, so a Unicode box would print as a missing-glyph tofu. Same fix as the sibling
// prep-list skills.
const BOX_FONT = 'Wingdings', BOX_CHAR = 'o', CHECK_CHAR = '\u00FC';

// ---- Logo -----------------------------------------------------------------
const LOGO_W = 700, LOGO_H = 204;
const LOGO_HEIGHT_PX = 48;     // 0.5in at 96dpi; repeats on every sheet, so smaller than the SOP's 1.0in

// ---- Geometry (text column 9360 DXA = 6.5in) ------------------------------
const W = 9360;
const COL_BOX = 560;
const ADV_COLS = [COL_BOX, 2700, W - COL_BOX - 2700];                    // box | component | task
// Item is wide enough for "Homemade Sweetened Whipped Cream" on one line in Word's render
// (3200 still wrapped it). Each wrap costs a row's height, and on cheesecake or bread
// pudding nights it wraps three times, enough to push a service day onto a second page.
const TIME_COLS = [COL_BOX, 1080, 3500, W - COL_BOX - 1080 - 3500];      // box | time | component | task
const PAST_COLS = [COL_BOX, 1080, 3500, W - COL_BOX - 1080 - 3500];      // box | was due | component | task

// ---- Density: every day on one page ----------------------------------------
// Chef wants one sheet per day, even on heavy nights (a salad or soup, entree, and dessert
// plus advance prep for later dinners). Each sheet uses the largest density whose
// estimated height fits the page: 10pt normally, 9pt or 8pt only on the days that need
// it, and 7.5pt only when 8pt won't fit (Chef, 2026-12-07; in a sweep of all 140,000
// single-dinner menus that day, 262 Service Timelines needed it). Sizes are
// half-points, line and pad are twips. Exact line heights: IBM Plex sets 10pt on a ~13pt
// line, and the exact 12.5pt line saves about 1pt per table line.
const DENSITIES = [
  { name: 'normal',   sz: 20, line: 250, pad: 15, box: 22, h2: 26, note: 17 },   // 10pt
  { name: 'compact',  sz: 18, line: 225, pad: 10, box: 20, h2: 24, note: 16 },   //  9pt
  { name: 'tight',    sz: 16, line: 200, pad: 5,  box: 18, h2: 22, note: 15 },   //  8pt
  { name: 'smallest', sz: 15, line: 188, pad: 5,  box: 17, h2: 21, note: 14 },   //  7.5pt
];

// ---- Height estimate --------------------------------------------------------
// Points of body height a sheet needs at density d, from the same rows sheetChildren
// builds. Long tasks wrap, so each cell's line count is a greedy word wrap the way Word
// does it. Calibrated against Word renders on 2026-10-23, the estimate landed within about
// 5pt of Word on full service days, either way, so a sheet must fit with FIT_MARGIN to
// spare.
const BODY_PT = (11 - 0.5 - 0.7) * 72;   // letter page minus top and bottom margins
const FIT_MARGIN = 8;
// The wrap measures each word with IBM Plex Sans Condensed's own glyph widths, in
// thousandths of an em: characters 32-126 (space to ~), then PLEX_EXTRA, Regular and Bold.
// Until 2026-12-07 it used one average width (0.40 em) for every character. Title Case
// item names run about 0.44 em, so Word wrapped "Chocolate Chip Skillet Cookie, Homemade
// Hot Fudge" where the average said it fit, and a timeline estimated at 696.8 of 697.6 pt
// printed a second page. Measured from the installed fonts (PyMuPDF glyph_advance); on
// that page they matched every one of Word's wraps.
const PLEX_REGULAR = [212,258,382,637,538,837,626,220,302,302,414,540,248,360,248,349,540,540,540,540,540,540,540,540,540,540,258,258,540,540,540,431,803,579,589,561,607,526,505,627,637,362,462,574,453,730,637,638,548,638,578,525,516,611,549,808,555,534,524,286,349,286,540,508,540,483,524,454,524,495,294,477,513,228,228,477,247,787,513,504,524,524,332,439,318,513,445,698,459,451,421,310,288,310,540];
const PLEX_BOLD = [212,292,452,561,535,884,652,244,304,304,556,540,284,360,284,422,540,540,540,540,540,540,540,540,540,540,304,304,540,540,540,452,814,618,602,589,630,549,528,646,654,397,506,630,480,738,654,642,595,642,610,556,527,630,598,884,612,579,546,302,422,302,540,500,540,516,550,468,550,508,341,499,540,262,266,524,277,808,540,508,550,550,367,455,342,540,490,756,501,496,466,338,370,338,540];
const PLEX_EXTRA = { '°': [422, 422], 'é': [495, 508], 'è': [495, 508], 'ê': [495, 508],
  'ë': [495, 508], 'à': [483, 516], 'â': [483, 516], 'ç': [454, 467], 'ñ': [513, 540],
  'í': [228, 262], 'ó': [504, 508], 'ú': [513, 540], 'ü': [513, 540], 'ö': [504, 508],
  'ä': [483, 516], 'É': [526, 549], '½': [760, 760], '¼': [732, 740], '¾': [722, 730],
  '’': [248, 284], '‘': [248, 284], '“': [431, 499], '”': [431, 499], '–': [528, 528],
  '—': [702, 702], '×': [540, 540] };
const PLEX_OTHER = [640, 660];   // anything else: wider than any letter but M and W, to be safe
const charWidth = (ch, bold) => {
  const c = ch.charCodeAt(0);
  if (c >= 32 && c <= 126) return (bold ? PLEX_BOLD : PLEX_REGULAR)[c - 32];
  return (PLEX_EXTRA[ch] || PLEX_OTHER)[bold ? 1 : 0];
};
const textWidthPt = (s, pt, bold) => { let w = 0; for (const ch of s) w += charWidth(ch, bold); return w * pt / 1000; };

// Without `docx` only the schedule is built (doc is null), which is how the web app reads
// a day's tasks for its on-screen sheet. `only` (YYYY-MM-DD) limits the documents to that
// one prep day. Two documents come back (Chef, 2026-11-20): `doc` is the prep list (Every
// Day, Past Due, Advance Prep) and `timelineDoc` is the Service Timeline, one sheet per day
// that has timed tasks. Either is null when it has nothing to print.
function build({ menu: MENU, request: REQ, docx, logo: logoBuffer, fonts = {}, only = null }) {
  const {
    Document, Paragraph, TextRun, ImageRun, AlignmentType,
    Table, TableRow, TableCell, WidthType, BorderStyle, ShadingType, TableLayoutType,
    Footer, PageNumber, TabStopType, TabStopPosition, Tab,
    convertInchesToTwip,
  } = docx || {};
  if (docx && !logoBuffer) fail('Five Oaks logo not found. Ask for upload, do not generate without it.');

  // ==========================================================================
  // SCHEDULE
  // ==========================================================================

  const TIMES = {};
  for (const [course, t] of Object.entries(MENU.service_times)) TIMES[course] = parseClock(t);

  const todayStr = REQ.today || ymd(new Date());
  const TODAY = parseYMD(todayStr);

  if (!Array.isArray(REQ.services) || REQ.services.length === 0) fail('request has no services');

  // Appetizers, Salads & Soups and Desserts are keyed choices: a menu.json key, its short or
  // full name, its Chef number when it has one ("2", "#2"), or 'none'.
  const findChoice = (section, what, key) => {
    if (key == null || key === '' || key === 'none') return null;
    const k = String(key).toLowerCase().trim();
    const map = MENU[section] || {};
    const hit = map[k] || Object.values(map).find(d => d.short.toLowerCase() === k || d.name.toLowerCase() === k ||
      (d.number != null && String(d.number) === k.replace(/^#/, '')));
    if (!hit) fail(`unknown ${what} "${key}". Known: ${Object.keys(map).join(', ')}`);
    return hit;
  };

  const services = REQ.services.map((s, i) => {
    const date = parseYMD(s.date);
    if (ymd(date) < todayStr) fail(`service ${s.date} is before today (${todayStr}). Set "today" in the request to backdate.`);
    const meal = s.meal == null ? null : MENU.meals[String(s.meal).replace(/^#/, '')];
    if (s.meal != null && !meal) fail(`unknown meal "${s.meal}". Known: ${Object.keys(MENU.meals).join(', ')}`);
    // Chef's rule (2026-10-25): one Duck and one Non-duck appetizer per dinner, or none.
    const appetizers = [['appetizer_duck', 'duck'], ['appetizer_nonduck', 'non-duck']].map(([field, category]) => {
      const a = findChoice('appetizers', `${category} appetizer`, s[field]);
      if (a && a.category !== category) fail(`service ${s.date}: "${s[field]}" is not a ${category} appetizer`);
      return a;
    }).filter(Boolean);
    const salad = findChoice('salads_soups', 'salad or soup', s.salad);
    const dessert = findChoice('desserts', 'dessert', s.dessert);
    const guests = s.guests == null ? null : Number(s.guests);
    if (guests != null && !(guests > 0)) fail(`service ${s.date}: guests must be a positive number`);
    const times = { ...TIMES };
    for (const [course, t] of Object.entries(s.times || {})) times[course] = parseClock(t);
    // Course order. A Set, because older requests attached the gumbo through `extras`.
    const componentNames = [...new Set([
      ...appetizers.flatMap(a => a.components),
      ...(salad ? salad.components : []),
      ...(meal ? meal.components : []),
      ...(dessert ? dessert.components : []),
      ...(s.extras || []),
    ])];
    for (const c of componentNames) if (!MENU.components[c]) fail(`service ${s.date}: unknown component "${c}"`);
    const mealLabel = meal ? `Meal #${String(s.meal).replace(/^#/, '')}: ${meal.short}` : null;
    const menuLabel = [...appetizers.map(a => a.short), salad ? salad.short : null, mealLabel, dessert ? dessert.short : null]
      .filter(Boolean).join(' + ') || 'Extras only';
    const host = s.host ? String(s.host).trim() : null;
    // Check-offs: task key -> the day it was ticked (YYYY-MM-DD), as the web app saves them
    // per dinner. A plain list of keys counts as ticked before today. `id` is the dinner's
    // id in the web app, carried back on every row so a tick saves to the right dinner.
    const done = new Map();
    if (Array.isArray(s.done)) for (const k of s.done) done.set(String(k), true);
    else if (s.done && typeof s.done === 'object') for (const [k, v] of Object.entries(s.done)) if (v) done.set(k, v === true ? true : String(v));
    const ref = s.id == null ? null : String(s.id);
    return { i, date, key: ymd(date), host, guests, appetizers, salad, meal, dessert, times, componentNames, menuLabel, done, ref };
  }).sort((a, b) => a.date - b.date || a.i - b.i);

  const guestText = (s) => s.guests ? `${s.guests} guests` : 'guest count TBD';
  const serviceTag = (s) => `${shortDate(s.date)} dinner`;
  // With back-to-back parties, the host name is how the kitchen tells the nights apart.
  const hostTag = (s) => s.host ? ` | ${s.host}` : '';
  // The "Tonight" line and the service band, shared by the sheet and its height estimate:
  // with appetizers in the menu label, either can now wrap.
  const tonightText = (s) => `${s.host ? s.host + '   |   ' : ''}${s.menuLabel}   |   ${guestText(s)}`;
  const bandText = (svc) => [`For ${serviceTag(svc)}${hostTag(svc)}`, `   ${svc.menuLabel}   |   ${guestText(svc)}`];

  // ---- Batching ---------------------------------------------------------------
  // "batch": ["Classic Cheesecake"] in the request makes one production run of that
  // component for every dinner that uses it. The component's first `batch_steps` tasks
  // (the make-ahead run, per menu.json) happen once, on the earliest dinner's dates, scaled
  // up. Each dinner keeps its own later tasks (thaw, reheat, plate).
  const batchUsers = {};
  for (const name of REQ.batch || []) {
    const comp = MENU.components[name];
    if (!comp) fail(`batch: unknown component "${name}"`);
    if (!comp.batch_steps) fail(`batch: "${name}" has no batch_steps in menu.json, so it cannot be batched`);
    const users = services.filter(s => s.componentNames.includes(name));
    if (users.length > 1) batchUsers[name] = users;
  }
  const multWord = (n) => (n === 2 ? 'double' : n === 3 ? 'triple' : `${n}x`);
  const svcShort = (s) => `${s.host ? s.host + ' ' : ''}${s.date.getMonth() + 1}/${s.date.getDate()}`;

  // A batch made for the first dinner has to still be good for the last one. A later
  // dinner past `batch_max_days` gets its share frozen on the make day and thawed the day
  // before its dinner when the component defines `batch_freeze` (its SOP allows it);
  // otherwise the run carries a WARNING.
  const warnings = [];
  const frozenShares = [];   // { name, svc, made }
  for (const [name, users] of Object.entries(batchUsers)) {
    const comp = MENU.components[name];
    const first = parseTask(comp.tasks[0], name);
    if (first.days == null || comp.batch_max_days == null) continue;
    const made = addDays(users[0].date, first.days);
    for (const u of users.slice(1)) {
      const gap = Math.round((u.date - made) / 86400000);
      if (gap <= comp.batch_max_days) continue;
      if (comp.batch_freeze) { frozenShares.push({ name, svc: u, made, gap }); continue; }
      warnings.push(`${name}: the ${multWord(users.length)} batch made ${shortDate(made)} is served to ${svcShort(u)}, ` +
        `${gap} days later. menu.json allows ${comp.batch_max_days} (see the component's _batch_note and SOP).`);
    }
  }

  // Each row carries its check-off key, the day it was ticked (or null), and `tasks`, the
  // (dinner, key) pairs a tick saves to: its own dinner, until mergeTimed folds rows
  // together. A batch made once for several dinners saves to every one of them and reads
  // as done when any has it, so the tick survives a dinner joining or leaving the batch, or
  // another dinner taking over as the batch's first. The key uses the task text before the
  // batch note for the same reason.
  const tick = (svc, name, text, date, minute, row, batch = null) => {
    const id = taskKey(name, text, ymd(date), minute);
    const owners = batch || [svc];
    const done = owners.map((u) => u.done.get(id)).find(Boolean) || null;
    return { ...row, id, done, tasks: owners.map((u) => ({ ref: u.ref, id })) };
  };

  // Every task becomes one row on exactly one dated sheet.
  //   kind 'advance' : day offset, any time that day
  //   kind 'timed'   : hour or minute offset, at a clock time on the timeline
  //   kind 'daily'   : menu.json daily_tasks, first on every sheet (added after Past Due below)
  const rows = [];
  services.forEach((svc, si) => {
    svc.componentNames.forEach((name, ci) => {
      const comp = MENU.components[name];
      const anchor = svc.times[comp.course];
      if (anchor == null) fail(`component "${name}" has course "${comp.course}" with no service time`);
      const users = batchUsers[name];
      comp.tasks.forEach((line, ti) => {
        const t = parseTask(line, name);
        const base = t.text;
        const order = si * 1e6 + ci * 1e3 + ti;
        const batched = users && ti < comp.batch_steps && t.days != null;
        if (batched && users[0] !== svc) return;   // made in the earliest dinner's batch
        if (batched) t.text += ` (${multWord(users.length)} batch for ${users.map(svcShort).join(' + ')})`;
        if (t.days != null) {
          const date = addDays(svc.date, t.days);
          rows.push(tick(svc, name, base, date, null, { kind: 'advance', date, svc, component: name, text: t.text, order, batch: !!batched }, batched ? users : null));
        } else {
          // Offsets can cross midnight; let the clock time roll the date.
          const total = anchor + t.minutes;
          const dayShift = Math.floor(total / 1440);
          const date = addDays(svc.date, dayShift), minute = total - dayShift * 1440;
          rows.push(tick(svc, name, base, date, minute, { kind: 'timed', date, minute, svc, component: name, text: t.text, order }));
        }
      });
    });
  });

  // Frozen shares print under the dinner they're for, after that component's other tasks.
  for (const { name, svc, made } of frozenShares) {
    const { freeze, thaw } = MENU.components[name].batch_freeze;
    const fill = (s) => { const t = s.replace('{share}', svcShort(svc)); return t.charAt(0).toUpperCase() + t.slice(1); };
    const order = services.indexOf(svc) * 1e6 + svc.componentNames.indexOf(name) * 1e3 + 900;
    const thawOn = addDays(svc.date, -1);
    rows.push(tick(svc, name, fill(freeze), made, null, { kind: 'advance', date: made, svc, component: name, text: fill(freeze), order }));
    rows.push(tick(svc, name, fill(thaw), thawOn, null, { kind: 'advance', date: thawOn, svc, component: name, text: fill(thaw), order: order + 1 }));
  }

  // Every task ends with the date of the dinner it's for (Chef, 2026-11-15), so a row reads
  // right on its own: past due, on the timeline, or out of its band. "(for Mon 11/16)", not
  // "(for Mon 11/16 dinner)": in 2,200 test sheets the longer form ran 531 days over one
  // printed page, the shorter 394 (287 before the date). A batch row already
  // ends with its dinners. The daily tasks, added below, carry no date. The check-off key
  // was taken from the text before this, so ticks made earlier still hold. Two parties on
  // one night get the same words, so their shared timeline rows still merge.
  // On the Service Timeline a row for that night's dinner carries no date of its own: the
  // date shows once, in the Task column header (Chef, 2026-12-07, Option 1). The same date
  // on all 40 rows of a full service night put 1,377 of 140,000 single-dinner timelines
  // onto a second page. A timed row for another night's dinner (an offset past midnight)
  // keeps its date. Past Due and Advance Prep keep the date on every row.
  const tonightsTimed = (r) => r.kind === 'timed' && ymd(r.date) === r.svc.key;
  for (const r of rows) if (!r.batch && !tonightsTimed(r)) r.text += ` (for ${shortDate(r.svc.date)})`;

  // Anything that should already have happened goes to the top of today's sheet, unless it
  // was ticked off before today: those are done and drop off. One ticked today stays on
  // today's sheet, checked, so a mis-tap can still be undone.
  let tickedEarlier = 0;
  const live = rows.filter((r) => {
    r.key = ymd(r.date);
    if (r.key >= todayStr) return true;
    if (r.done && (r.done === true || r.done < todayStr)) { tickedEarlier++; return false; }
    r.dueDate = r.date; r.kind = 'pastdue'; r.date = TODAY; r.key = todayStr;
    return true;
  });

  // Daily tasks (menu.json `daily_tasks`; Chef, 2026-11-14: "Feed sourdough starter" is the
  // first task every day). One row per day from today through the last dinner, days with no
  // other prep included, so every day gets a sheet. A daily task is never past due. Its tick
  // reads as done when any dinner still ahead that day has it; a new tick saves to the
  // nearest of those dinners only, so a dinner booked far out doesn't collect a key for every
  // day before it (Firestore allows 400 per dinner).
  const daily = MENU.daily_tasks || [];
  for (const t of daily) if (!t || typeof t.item !== 'string' || typeof t.task !== 'string') fail('menu.json daily_tasks: each entry needs "item" and "task"');
  const lastKey = services[services.length - 1].key;
  for (let d = TODAY; daily.length && ymd(d) <= lastKey; d = addDays(d, 1)) {
    const key = ymd(d);
    const ahead = services.filter((s) => s.key >= key);
    daily.forEach((t, di) => {
      const id = taskKey(t.item, t.task, key, null);
      const holders = ahead.filter((u) => u.done.get(id));
      live.push({ kind: 'daily', date: d, key, component: t.item, text: t.task, order: di, id,
        done: holders.length ? holders[0].done.get(id) : null,
        tasks: (holders.length ? holders : ahead.slice(0, 1)).map((u) => ({ ref: u.ref, id })) });
    });
  }

  const byDate = new Map();
  for (const r of live) {
    if (!byDate.has(r.key)) byDate.set(r.key, []);
    byDate.get(r.key).push(r);
  }
  const sheetKeys = [...byDate.keys()].sort();

  // Same clock time + same instruction (e.g. "Plate and serve" at 7:00 PM) prints once and
  // names every component it covers, instead of one checkbox per component.
  const norm = (t) => t.toLowerCase().replace(/\b(a|an|the)\b/g, '').replace(/[^a-z0-9%]+/g, ' ').trim();
  const mergeTimed = (list) => {
    const out = [];
    const seen = new Map();
    for (const r of [...list].sort((a, b) => a.minute - b.minute || a.order - b.order)) {
      const k = `${r.minute}|${r.svc.key}|${norm(r.text)}`;
      if (seen.has(k)) {
        // Two parties on one night can share a component; name it once.
        const m = seen.get(k);
        if (!m.components.includes(r.component)) m.components.push(r.component);
        // One box for all of them: it's ticked only when every task under it is.
        m.tasks.push(...r.tasks);
        if (!r.done) m.done = null;
        continue;
      }
      const row = { ...r, components: [r.component], tasks: [...r.tasks] };
      seen.set(k, row);
      out.push(row);
    }
    return out;
  };

  const groupByService = (list) => {
    const groups = new Map();
    for (const r of [...list].sort((a, b) => a.svc.date - b.svc.date || a.order - b.order)) {
      if (!groups.has(r.svc)) groups.set(r.svc, []);
      groups.get(r.svc).push(r);
    }
    return [...groups.entries()];
  };

  const sheets = sheetKeys.map((key) => {
    const list = byDate.get(key);
    const tonight = services.filter(s => s.key === key);
    return {
      key,
      date: parseYMD(key),
      tonight,
      // The Service Timeline's Task column header names tonight's dinner date once, for
      // the rows that carry none (above). Shared by the .docx and the web app's sheet.
      timelineTaskHead: tonight.length ? `Task (for ${shortDate(parseYMD(key))})` : 'Task',
      daily: list.filter(r => r.kind === 'daily').sort((a, b) => a.order - b.order),
      pastDue: groupByService(list.filter(r => r.kind === 'pastdue')),
      advance: groupByService(list.filter(r => r.kind === 'advance')),
      timed: mergeTimed(list.filter(r => r.kind === 'timed')),
    };
  });

  // Checked-off tasks come off the sheets (Chef, 2026-11-14): once a task is ticked it no
  // longer shows or prints for that dinner. The counts still hold them, so the page can say
  // how many are done and show them again on request. `show_done: true` in the request
  // keeps them on the sheets, checked (the page's "Show checked tasks").
  const rowsOf = (g) => g.flatMap(([, l]) => l);
  const openOnly = (g) => g.map(([svc, l]) => [svc, l.filter((r) => !r.done)]).filter(([, l]) => l.length);
  for (const s of sheets) {
    const past = rowsOf(s.pastDue), adv = rowsOf(s.advance), all = [...s.daily, ...past, ...adv, ...s.timed];
    s.counts = {
      total: all.length,
      done: all.filter((r) => r.done).length,
      dailyOpen: s.daily.filter((r) => !r.done).length,
      pastDueOpen: past.filter((r) => !r.done).length,
      advanceOpen: adv.filter((r) => !r.done).length,
      timedOpen: s.timed.filter((r) => !r.done).length,
      timedTotal: s.timed.length,
      timedDone: s.timed.filter((r) => r.done).length,
    };
    if (!REQ.show_done) {
      s.daily = s.daily.filter((r) => !r.done);
      s.pastDue = openOnly(s.pastDue);
      s.advance = openOnly(s.advance);
      s.timed = s.timed.filter((r) => !r.done);
    }
  }
  // The prep list and the Service Timeline print as separate documents (Chef, 2026-11-20).
  const hasPrepRows = (s) => s.daily.length + s.pastDue.length + s.advance.length > 0;
  const hasTimeline = (s) => s.timed.length > 0;

  // ==========================================================================
  // TEMPLATE: Five Oaks house format
  // ==========================================================================

  // ---- Typography -----------------------------------------------------------
  // Oswald (headings) + IBM Plex Sans Condensed (body), the fiveoaks-sop pairing. The caller
  // passes Word-safe faces instead when the brand fonts aren't installed.
  const headFace = fonts.head || 'Oswald';
  const bodyFace = fonts.body || 'IBM Plex Sans Condensed';

  let D = DENSITIES[0];   // set per sheet before its paragraphs are built
  const CELL_M = () => ({ top: D.pad, bottom: D.pad, left: 100, right: 100 });
  const CELL_LINE = () => ({ line: D.line, lineRule: 'exact' });

  const run = (text, o = {}) => new TextRun({ text, font: bodyFace, size: D.sz, color: BODY_COLOR, ...o });

  // An optional note rides on the heading line instead of taking a caption line of its own.
  const h2 = (text, first, note) => new Paragraph({
    spacing: { before: first ? 80 : 140, after: 30 },
    keepNext: true,
    children: [
      new TextRun({ text, font: headFace, size: D.h2, bold: true, color: GREEN }),
      ...(note ? [run(`     ${note}`, { size: D.note, color: CAPTION_COLOR, italics: true })] : []),
    ],
  });
  const caption = (text) => new Paragraph({
    spacing: { after: 60 },
    keepNext: true,
    children: [run(text, { size: D.note, color: CAPTION_COLOR, italics: true })],
  });

  const cell = (children, width, fill, opts = {}) => new TableCell({
    width: { size: width, type: WidthType.DXA },
    shading: fill ? { type: ShadingType.CLEAR, fill, color: 'auto' } : undefined,
    margins: CELL_M(),
    ...opts,
    children: [new Paragraph({ alignment: opts.align || AlignmentType.LEFT, spacing: CELL_LINE(), children })],
  });
  const headCell = (text, width, font) => cell(
    [new TextRun({ text, font: font || bodyFace, size: D.sz, bold: true, color: 'FFFFFF' })],
    width, GREEN, { align: font === BOX_FONT ? AlignmentType.CENTER : AlignmentType.LEFT });
  // A task ticked off in the web app prints with a check instead of an empty box.
  const boxCell = (fill, done) => cell(
    [new TextRun({ text: done ? CHECK_CHAR : BOX_CHAR, font: BOX_FONT, size: D.box, color: GREEN })],   // 1pt over the text fits the exact line unclipped
    COL_BOX, fill, { align: AlignmentType.CENTER });
  const textCell = (text, width, fill, o) => cell([run(text, o)], width, fill);

  // A service group row spans the table: who the following tasks are for.
  const groupRow = (svc, cols) => new TableRow({
    cantSplit: true,
    children: [new TableCell({
      columnSpan: cols.length,
      width: { size: W, type: WidthType.DXA },
      shading: { type: ShadingType.CLEAR, fill: TAN_TINT, color: 'auto' },
      margins: CELL_M(),
      children: [new Paragraph({ spacing: CELL_LINE(), children: [
        run(bandText(svc)[0], { bold: true, color: GREEN }),
        run(bandText(svc)[1]),
      ] })],
    })],
  });

  const table = (cols, header, bodyRows) => new Table({
    width: { size: W, type: WidthType.DXA },
    columnWidths: cols,                // REQUIRED alongside FIXED layout
    layout: TableLayoutType.FIXED,     // else docx-js autofits and collapses the columns
    borders: Object.fromEntries(['top', 'bottom', 'left', 'right', 'insideHorizontal', 'insideVertical']
      .map(k => [k, { style: BorderStyle.SINGLE, size: 2, color: RULE_COLOR }])),
    rows: [
      new TableRow({ tableHeader: true, cantSplit: true, children: header.map((h, i) => headCell(h, cols[i], i === 0 ? BOX_FONT : null)) }),
      ...bodyRows,
    ],
  });

  const groupedTable = (cols, header, groups, cellsFor) => {
    const body = [];
    for (const [svc, list] of groups) {
      body.push(groupRow(svc, cols));
      list.forEach((r, i) => {
        const fill = i % 2 === 1 ? LIGHT : null;
        body.push(new TableRow({ cantSplit: true, children: [boxCell(fill, r.done), ...cellsFor(r, fill)] }));
      });
    }
    return table(cols, header, body);
  };

  // ---- One dated sheet ------------------------------------------------------
  // Both documents open a day the same way: the logo, the title, the Tonight lines and the
  // sign-off. `gap` is the space under the last header line in twips: the prep list's first
  // section heading brings its own, the timeline's table follows the header directly.
  const sheetHead = (sheet, first, title, noDinner, gap) => {
    const out = [];

    // Logo opens every sheet as a body paragraph (never a Header). Each sheet after the
    // first starts on a new page so a day can be pulled off the packet and posted alone.
    out.push(new Paragraph({
      alignment: AlignmentType.CENTER,
      pageBreakBefore: !first,
      spacing: { after: 60 },
      children: [new ImageRun({ type: 'png', data: logoBuffer,
        transformation: { width: Math.round(LOGO_W * LOGO_HEIGHT_PX / LOGO_H), height: LOGO_HEIGHT_PX } })],
    }));

    out.push(new Paragraph({
      spacing: { after: 80 },
      border: { bottom: { style: BorderStyle.SINGLE, size: 12, color: TAN, space: 4 } },
      children: [new TextRun({ text: `${title}: ${longDate(sheet.date)}`, font: headFace, size: 36, bold: true, color: GREEN })],
    }));

    // The sign-off rides right-aligned on the last header line instead of taking a line of
    // its own: one row saved on every sheet, which a six-dinner day needs to fit one page.
    const signOff = [
      new TextRun({ children: [new Tab()] }),
      // Blanks sized for initials, labels kept short: on a four-course night the course line
      // plus a longer sign-off wraps past the right margin and costs the line this saves.
      run('Prepped: _________   Checked: _________', { bold: true }),
    ];
    const headerLine = (children, last) => new Paragraph({
      spacing: { after: last ? gap : 20 },
      // At the true right margin (W). TabStopPosition.MAX sits 0.23in short of it.
      tabStops: [{ type: TabStopType.RIGHT, position: W }],
      children: last ? [...children, ...signOff] : children,
    });

    if (sheet.tonight.length) {
      sheet.tonight.forEach((s, k) => {
        out.push(headerLine([
          run('Tonight: ', { bold: true, color: GREEN }),
          run(tonightText(s), { bold: true }),
        ], false));
        // A course shows only on nights that have something to prep for it. Listing empty
        // courses anyway pushed the sign-off off the line.
        const served = new Set(s.componentNames.map(n => MENU.components[n].course));
        const courses = [['Appetizers', 'appetizers'], ['Salad or Soup', 'salad'], ['Dinner', 'dinner'], ['Dessert', 'dessert']]
          .filter(([, c]) => s.times[c] != null && served.has(c))
          .map(([label, c]) => `${label} ${clock(s.times[c]).replace(/ [AP]M$/, '')}`);
        // The full dish names are not repeated here: every component appears by name in the
        // tables below, and the two extra lines push full service days onto a second page.
        // One "PM" at the end, not one per course, keeps four courses and the sign-off on
        // one line.
        out.push(headerLine([run(courses.join('  |  ') + ' PM')], k === sheet.tonight.length - 1));
      });
    } else {
      out.push(headerLine([run(noDinner, { bold: true })], true));
    }
    return out;
  };

  // The prep list: Every Day, Past Due and Advance Prep. The Service Timeline left it for a
  // document of its own on 2026-11-20 (Chef).
  const prepChildren = (sheet, first) => {
    const out = sheetHead(sheet, first, 'Prep List', 'No dinner service tonight. Advance prep only.', 40);
    let firstSection = true;
    const section = (title, note) => { const p = h2(title, firstSection, note); firstSection = false; return p; };

    // The daily tasks open every sheet, ahead of Past Due (Chef: the first task each day).
    if (sheet.daily.length) {
      out.push(section('Every Day', 'First thing each day.'));
      out.push(table(ADV_COLS, [CHECK_CHAR, 'Item', 'Task'], sheet.daily.map((r, i) => {
        const fill = i % 2 === 1 ? LIGHT : null;
        return new TableRow({ cantSplit: true, children: [boxCell(fill, r.done),
          textCell(r.component, ADV_COLS[1], fill), textCell(r.text, ADV_COLS[2], fill)] });
      })));
    }

    if (sheet.pastDue.length) {
      out.push(section('Past Due: Do First'));
      out.push(caption('These were scheduled before today. Do them now, or tell the chef if the service plan has to change.'));
      out.push(groupedTable(PAST_COLS, [CHECK_CHAR, 'Was Due', 'Item', 'Task'], sheet.pastDue,
        (r, fill) => [textCell(shortDate(r.dueDate), PAST_COLS[1], fill, { bold: true }),
          textCell(r.component, PAST_COLS[2], fill), textCell(r.text, PAST_COLS[3], fill)]));
    }

    if (sheet.advance.length) {
      const start = sheet.timed.length ? sheet.timed[0].minute : null;
      out.push(section('Advance Prep', start != null
        ? `Any time today. Finish before the service timeline starts at ${clock(start)}.`
        : 'Any time today, for the dinners named in each band.'));
      out.push(groupedTable(ADV_COLS, [CHECK_CHAR, 'Item', 'Task'], sheet.advance,
        (r, fill) => [textCell(r.component, ADV_COLS[1], fill), textCell(r.text, ADV_COLS[2], fill)]));
    }

    // No spacer paragraph here: the next sheet's logo paragraph follows the table directly.
    // A spacer after a table that ends at the bottom of the page lands on a blank page.
    return out;
  };

  // The Service Timeline: the header, then one table of the day's clock-time tasks. A
  // timed task can roll to the day before its dinner (an offset past midnight), so a
  // timeline day may have no dinner of its own. A row for tonight's dinner takes its date
  // from the Task column header; a row for any other dinner names its own.
  const TIMELINE_GAP = 120;
  const timelineChildren = (sheet, first) => {
    const out = sheetHead(sheet, first, 'Service Timeline', 'No dinner service tonight. Each task names its dinner.', TIMELINE_GAP);
    const body = sheet.timed.map((r, i) => {
      const fill = i % 2 === 1 ? LIGHT : null;
      const who = r.components.join(', ');   // the header or the task text names the dinner
      return new TableRow({ cantSplit: true, children: [
        boxCell(fill, r.done),
        textCell(clock(r.minute), TIME_COLS[1], fill, { bold: true }),
        textCell(who, TIME_COLS[2], fill),
        textCell(r.text, TIME_COLS[3], fill),
      ] });
    });
    out.push(table(TIME_COLS, [CHECK_CHAR, 'Time', 'Item', sheet.timelineTaskHead], body));
    return out;   // no spacer after the table, as on the prep list
  };

  // ---- Height estimate (constants above) --------------------------------------
  // Lines a cell's text takes in a column `colDxa` wide (less the 100-twip cell margin on
  // each side): words go on a line while they fit, the spaces between them counted at their
  // own width (the Tonight line's "   |   " keeps all three).
  const wrapLines = (text, colDxa, d, bold = false) => {
    const room = (colDxa - 200) / 20, pt = d.sz / 2, space = textWidthPt(' ', pt, bold);
    let lines = 1, cur = 0;
    for (const [, gap, word] of String(text).matchAll(/(\s*)(\S+)/g)) {
      const w = textWidthPt(word, pt, bold);
      if (!cur) cur = w;
      else if (cur + gap.length * space + w <= room) cur += gap.length * space + w;
      else { lines++; cur = w; }
    }
    return lines;
  };
  // `part` is 'prep' (the prep list) or 'timeline' (the Service Timeline document).
  const estimateSheet = (sheet, d, part = 'prep') => {
    const rowPt = (lines) => lines * d.line / 20 + 2 * d.pad / 20 + 0.5;
    const textLine = d.sz / 2 * 1.3 + 1.5;
    const h2Pt = d.h2 / 2 * 1.35 + 8.5;
    // `boldFirst`: the first cell prints bold (the timeline's Time, Past Due's Was Due).
    const rowsPt = (cols, cells, boldFirst = false) =>
      rowPt(Math.max(...cells.map((t, i) => wrapLines(t, cols[i + 1], d, boldFirst && i === 0))));
    // Each dinner tonight takes its "Tonight" line (bold, and it can wrap) plus the course line.
    const tonightLines = sheet.tonight.reduce((n, s) => n + wrapLines(`Tonight: ${tonightText(s)}`, W, d, true) + 1, 0);
    let h = 39 + 36 + (sheet.tonight.length ? tonightLines : 1) * textLine + 2;
    if (part === 'timeline') {
      h += (TIMELINE_GAP - 40) / 20 + rowPt(1);
      for (const r of sheet.timed) h += rowsPt(TIME_COLS, [clock(r.minute), r.components.join(', '), r.text], true);
      return h;
    }
    const grouped = (groups, cols, cellsOf, boldFirst) => {
      let t = rowPt(1);
      // A band is part bold ("For Tue 11/24 dinner"), part regular; measured all bold, to be safe.
      for (const [svc, list] of groups) { t += rowPt(wrapLines(bandText(svc).join(''), W, d, true)); for (const r of list) t += rowsPt(cols, cellsOf(r), boldFirst); }
      return t;
    };
    if (sheet.daily.length) { h += h2Pt + rowPt(1); for (const r of sheet.daily) h += rowsPt(ADV_COLS, [r.component, r.text]); }
    if (sheet.pastDue.length) h += h2Pt + textLine + 3 + grouped(sheet.pastDue, PAST_COLS, r => [shortDate(r.dueDate), r.component, r.text], true);
    if (sheet.advance.length) h += h2Pt + grouped(sheet.advance, ADV_COLS, r => [r.component, r.text]);
    return h;
  };
  const pickDensity = (sheet, part) => DENSITIES.find(d => estimateSheet(sheet, d, part) <= BODY_PT - FIT_MARGIN) || DENSITIES[DENSITIES.length - 1];
  // Density, estimate and spill for one part of a day, each document sized on its own.
  const fitOf = (sheet, part) => {
    const density = pickDensity(sheet, part), estimate = estimateSheet(sheet, density, part);
    return { density, estimate, maySpill: estimate > BODY_PT - FIT_MARGIN };
  };

  // Word needs a paragraph after the document's final table. Pin it to an exact 1pt line
  // so a last sheet that fills its page cannot spill onto a blank one.
  const endSpacer = () => new Paragraph({
    spacing: { before: 0, after: 0, line: 20, lineRule: 'exact' },
    children: [new TextRun({ text: '', size: 2 })],
  });

  // ---- Document -------------------------------------------------------------
  // Every sheet gets its density even when no document is built: the report and the web
  // app's on-screen sheet both use it. The prep list's fit is s.density / s.estimate /
  // s.maySpill; the Service Timeline's is s.timelineFit (null on a day with no timed rows).
  for (const s of sheets) {
    const prep = fitOf(s, 'prep');
    Object.assign(s, { density: prep.density, estimate: prep.estimate, maySpill: prep.maySpill });
    s.timelineFit = hasTimeline(s) ? fitOf(s, 'timeline') : null;
  }
  // A day with every task checked off has nothing left to print.
  const inRange = only ? sheets.filter((s) => s.key === only) : sheets;
  const prepSheets = inRange.filter(hasPrepRows);
  const timelineSheets = inRange.filter(hasTimeline);
  const first = services[0], last = services[services.length - 1];
  const span = only ? shortDate(parseYMD(only))
    : first.key === last.key ? shortDate(first.date) : `${shortDate(first.date)} to ${shortDate(last.date)}`;

  const makeDoc = (name, list, childrenOf, densityOf) => {
    if (!docx || !list.length) return null;
    const footerText = `Five Oaks ${name} | ${REQ.label ? REQ.label + ' | ' : ''}${span}`;
    return new Document({
      creator: 'Five Oaks Duck Lodge',
      title: `Five Oaks ${name} ${span}`,
      sections: [{
        properties: {
          page: {
            size: { width: 12240, height: 15840 },   // US Letter
            margin: {
              top: convertInchesToTwip(0.5), bottom: convertInchesToTwip(0.7),
              left: convertInchesToTwip(1), right: convertInchesToTwip(1),
              footer: convertInchesToTwip(0.35),
            },
          },
        },
        footers: {
          default: new Footer({ children: [new Paragraph({
            tabStops: [{ type: TabStopType.RIGHT, position: TabStopPosition.MAX }],
            children: [
              new TextRun({ text: footerText, size: 16, font: bodyFace, color: CAPTION_COLOR }),
              // MUST be a Tab element; a literal '\t' inside <w:t> is ignored by Word
              new TextRun({ children: [new Tab()], size: 16, font: bodyFace }),
              new TextRun({ text: 'Page ', size: 16, font: bodyFace, color: CAPTION_COLOR }),
              new TextRun({ children: [PageNumber.CURRENT], size: 16, font: bodyFace, color: CAPTION_COLOR }),
              new TextRun({ text: ' of ', size: 16, font: bodyFace, color: CAPTION_COLOR }),
              new TextRun({ children: [PageNumber.TOTAL_PAGES], size: 16, font: bodyFace, color: CAPTION_COLOR }),
            ],
          })] }),
        },
        children: [...list.flatMap((s, i) => {
          D = densityOf(s);
          return childrenOf(s, i === 0);
        }), endSpacer()],
      }],
    });
  };
  const doc = makeDoc('Prep List', prepSheets, prepChildren, (s) => s.density);
  const timelineDoc = makeDoc('Service Timeline', timelineSheets, timelineChildren, (s) => s.timelineFit.density);

  // ---- Report ---------------------------------------------------------------
  const slug = (s) => String(s).replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '');
  const stemTail = [...(only ? [only] : [first.key, ...(first.key !== last.key ? ['to', last.key] : [])]),
    ...(REQ.label ? [slug(REQ.label)] : [])];
  const stem = ['FiveOaks_Prep_List', ...stemTail].join('_');
  const timelineStem = ['FiveOaks_Service_Timeline', ...stemTail].join('_');

  // Plain-text schedule, so the run can be checked and summarized without opening the
  // documents. It lists the timeline rows under their day too, after the prep rows.
  const report = [];
  for (const w of warnings) report.push(`WARNING: ${w}`);
  for (const [name, users] of Object.entries(batchUsers)) report.push(`batch: ${name} x${users.length} for ${users.map(svcShort).join(' + ')}`);
  for (const f of frozenShares) report.push(`frozen share: ${f.name} for ${svcShort(f.svc)} (${f.gap} days after the ${shortDate(f.made)} batch): freeze ${shortDate(f.made)}, thaw ${shortDate(addDays(f.svc.date, -1))}`);
  report.push(`today: ${todayStr}`);
  for (const s of services) report.push(`service ${s.key}${hostTag(s)}  ${s.menuLabel}  ${guestText(s)}`);
  if (tickedEarlier) report.push(`ticked off before today, left off the sheets: ${tickedEarlier}`);
  let boxes = 0, prepBoxes = 0, timelineBoxes = 0;
  const count = (g) => g.reduce((k, [, l]) => k + l.length, 0);
  const x = (r) => (r.done ? '[x] ' : '');
  for (const s of sheets) {
    // Rows on the sheet as built (checked ones only with show_done). total, done and the
    // *Open counts above cover every task that day, shown or not.
    Object.assign(s.counts, { daily: s.daily.length, pastDue: count(s.pastDue), advance: count(s.advance), timed: s.timed.length });
    prepBoxes += s.counts.daily + s.counts.pastDue + s.counts.advance;
    timelineBoxes += s.counts.timed;
    report.push(`\n== ${longDate(s.date)}  (${s.counts.daily ? `daily ${s.counts.daily}, ` : ''}past due ${s.counts.pastDue}, advance ${s.counts.advance}, timeline ${s.counts.timed}` +
      `${s.counts.done ? `, ticked ${s.counts.done}` : ''})` +
      `  [${s.density.name}, est ${Math.round(s.estimate)} of ${Math.round(BODY_PT)} pt${s.maySpill ? ', MAY SPILL' : ''}]` +
      (s.timelineFit ? `  timeline [${s.timelineFit.density.name}, est ${Math.round(s.timelineFit.estimate)} of ${Math.round(BODY_PT)} pt${s.timelineFit.maySpill ? ', MAY SPILL' : ''}]` : ''));
    for (const r of s.daily) report.push(`  ${x(r)}daily ${r.component}: ${r.text}`);
    for (const [svc, l] of s.pastDue) for (const r of l) report.push(`  ${x(r)}PAST DUE (was ${ymd(r.dueDate)}) [${serviceTag(svc)}${hostTag(svc)}] ${r.component}: ${r.text}`);
    for (const [svc, l] of s.advance) for (const r of l) report.push(`  ${x(r)}advance [${serviceTag(svc)}${hostTag(svc)}] ${r.component}: ${r.text}`);
    for (const r of s.timed) report.push(`  ${x(r)}${clock(r.minute).padStart(8)}  ${r.components.join(', ')}: ${r.text}`);
  }
  boxes = prepBoxes + timelineBoxes;

  return { doc, timelineDoc, report, stem, timelineStem, sheets, boxes, prepBoxes, timelineBoxes,
    sheetCount: { prep: prepSheets.length, timeline: timelineSheets.length }, services, warnings, frozenShares, batchUsers, todayStr, tickedEarlier, fonts: { head: headFace, body: bodyFace, box: BOX_FONT } };
}

return { build, PrepError, parseTask, taskKey, longDate, shortDate, parseYMD, ymd, clock };
});
