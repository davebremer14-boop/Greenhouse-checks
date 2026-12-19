/**
 * Greenhouse checks - Google Sheet receiver + PDF to Drive
 * Indian Ocean Hydroponics / Cocos
 *
 * Paste into the Apps Script editor of the Google Sheet "Greenhouse daily"
 * (Extensions > Apps Script), replace appsscript.json with the one in this folder,
 * set TOKEN, run "authorize" once, then Deploy > New deployment > Web app
 * (Execute as: Me, Who has access: Anyone). Copy the /exec URL into config.js.
 * After editing this code later: Deploy > Manage deployments > pencil > New version.
 *
 * Tabs created automatically: Daily, Troughs, Tanks, Crops, Spraying, Notes.
 * A day can have several entries (Entry 1, 2, ...). Each entry is its own record:
 * re-syncing an entry replaces only that entry's rows and PDF
 * (the old PDF goes to the Drive bin, recoverable for 30 days).
 * The app can also list entries and fetch one back (History), rebuilt from the Sheet rows.
 * PDFs are filed in My Drive > Greenhouse checklists > yyyy-mm.
 */
const TOKEN = 'change-me';                    // must match TOKEN in config.js
const PDF_FOLDER_NAME = 'Greenhouse checklists';
const SCRIPT_VERSION = 'gh-3';                // shown by doGet, to check which code is live

const TABS = {
  Daily:    ['Date','Entry','Shift','Checked by','Air °C','Alert count','N/A parts','Alerts','Submitted','Last synced','PDF'],
  Troughs:  ['Date','Entry','Trough','pH','EC','Water °C','Read at','Adjustment','Recheck pH','Recheck EC','Rechecked at'],
  Tanks:    ['Date','Entry','Tank','Level','Action','Follow-up'],
  Crops:    ['Date','Entry','Crop / variety','Trough / tray','Seeds','Transplanted','Harvested'],
  Spraying: ['Date','Entry','Crop / trough','Product / reason','Rate','Applied time','Initials','WHP days','Earliest harvest'],
  Notes:    ['Date','Entry','Cleaning done','Cleaning still required','Observed','Coming up']
};
const PART_NAMES = { troughs: 'Trough readings', tanks: 'Tank levels', crops: 'Crop counts', sprays: 'Spraying', clean: 'Cleaning', notes: 'General comments' };

function doGet() { return out_({ ok: true, service: 'Greenhouse checks endpoint', version: SCRIPT_VERSION }); }

function doPost(e) {
  try {
    const p = JSON.parse(e.postData.contents);
    if (p.token !== TOKEN) return out_({ ok: false, error: 'bad token' });
    const lock = LockService.getScriptLock();
    if (p.action === 'list' || p.action === 'get') {
      lock.waitLock(25000);
      try {
        if (p.action === 'list') return out_({ ok: true, version: SCRIPT_VERSION, records: list_() });
        const rec = get_(String(p.date), Math.max(1, parseInt(p.n, 10) || 1));
        return out_(rec ? { ok: true, record: rec } : { ok: false, error: 'not found' });
      } finally { lock.releaseLock(); }
    }
    const r = p.record;
    if (!r || !/^\d{4}-\d{2}-\d{2}$/.test(String(r.date))) return out_({ ok: false, error: 'bad record' });
    r.n = Math.max(1, parseInt(r.n, 10) || 1);   // older app versions send no entry number
    lock.waitLock(25000);
    let pdfUrl = '', pdfError = '';
    try {
      // A new entry from one phone must not overwrite one another phone already saved with the same number.
      if (r.isNew) {
        const used = list_().filter(x => x.date === r.date).map(x => x.n);
        if (used.indexOf(r.n) >= 0) {
          r.n = Math.max.apply(null, used) + 1;
          if (r.pdfName) r.pdfName = String(r.pdfName).replace(/_E\d+_/, '_E' + r.n + '_');
        }
      }
      try { pdfUrl = savePdf_(r); } catch (err) { pdfError = String(err); }
      upsert_(r, pdfUrl);
    } finally { lock.releaseLock(); }
    return out_({ ok: true, version: SCRIPT_VERSION, n: r.n, pdfUrl: pdfUrl, pdfError: pdfError });
  } catch (err) {
    return out_({ ok: false, error: String(err) });
  }
}

function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/* ---------- Sheet ---------- */

function sheet_(name) {
  const headers = TABS[name];
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  // Tabs made by the first version have no Entry column: add it and mark existing rows as entry 1.
  if (sh.getLastRow() >= 1 && sh.getRange(1, 1).getValue() === 'Date' && sh.getRange(1, 2).getValue() !== 'Entry') {
    sh.insertColumnAfter(1);
    if (sh.getLastRow() > 1) sh.getRange(2, 2, sh.getLastRow() - 1, 1).setValue(1);
  }
  const head = sh.getRange(1, 1, 1, headers.length);
  if (head.getValues()[0].join('|') !== headers.join('|')) {
    head.setValues([headers]).setFontWeight('bold').setBackground('#17705f').setFontColor('#ffffff');
    sh.setFrozenRows(1);
    sh.getRange('A:A').setNumberFormat('@');   // keep dates as yyyy-mm-dd text so re-sync can find them
  }
  return sh;
}

function key_(v) {
  return v instanceof Date ? Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd') : String(v);
}

function removeRows_(sh, date, n) {
  const last = sh.getLastRow();
  if (last < 2) return;
  const ids = sh.getRange(2, 1, last - 1, 2).getValues();
  for (let i = ids.length - 1; i >= 0; i--) {
    if (key_(ids[i][0]) === date && String(ids[i][1] || 1) === String(n)) sh.deleteRow(i + 2);
  }
}

/** Text that starts like a formula is stored as plain text. */
function cell_(v) {
  if (v == null) return '';
  if (v instanceof Date || typeof v === 'number') return v;
  const s = String(v);
  return /^[=+@]/.test(s) ? "'" + s : s;
}

function write_(name, r, rows) {
  const sh = sheet_(name);
  removeRows_(sh, r.date, r.n);
  if (!rows.length) return;
  const width = TABS[name].length;
  const full = rows.map(row => [r.date, r.n].concat(row));
  const start = sh.getLastRow() + 1;
  sh.getRange(start, 1, full.length, width).setValues(full.map(x => x.map((c, i) => (i === width - 1 && String(c).indexOf('=HYPERLINK(') === 0) ? c : cell_(c))));
  const last = sh.getLastRow();
  if (last > 2) sh.getRange(2, 1, last - 1, width).sort([{ column: 1, ascending: true }, { column: 2, ascending: true }]);
}

function upsert_(r, pdfUrl) {
  const na = r.na || [];
  const link = pdfUrl ? '=HYPERLINK("' + pdfUrl + '","Open PDF")' : '';
  write_('Daily', r, [[r.shift, r.by, r.air, (r.alerts || []).length, na.map(k => PART_NAMES[k] || k).join(', '),
    (r.alerts || []).join('\n'), r.submittedAt ? new Date(r.submittedAt) : '', new Date(), link]]);
  write_('Troughs', r, na.indexOf('troughs') >= 0 ? [] : (r.troughs || []).map(t =>
    [t.name, t.ph, t.ec, t.wt, t.readAt, t.adj, t.rph, t.rec, t.recheckAt]));
  write_('Tanks', r, na.indexOf('tanks') >= 0 ? [] : (r.tanks || []).map(t => [t.name, t.lvl, t.act, t.low]));
  write_('Crops', r, na.indexOf('crops') >= 0 ? [] : (r.crops || []).map(c => [c.crop, c.loc, c.seeds, c.trans, c.harv]));
  write_('Spraying', r, na.indexOf('sprays') >= 0 ? [] : (r.sprays || []).map(s =>
    [s.crop, s.prod, s.rate, s.time, s.init, s.whp, s.earliest]));
  const c = r.clean || {}, n = r.notes || {};
  write_('Notes', r, [[
    na.indexOf('clean') >= 0 ? 'N/A' : c.done, na.indexOf('clean') >= 0 ? '' : c.todo,
    na.indexOf('notes') >= 0 ? 'N/A' : n.obs, na.indexOf('notes') >= 0 ? '' : n.next]]);
}

/* ---------- Reading entries back (History in the app) ---------- */

function iso_(v) { return v instanceof Date ? v.toISOString() : ''; }
function pdfUrlOf_(formula) { const m = String(formula || '').match(/HYPERLINK\("([^"]+)"/i); return m ? m[1] : ''; }

/** Every entry in the Daily tab, newest first: date, entry number, who, when. */
function list_() {
  const sh = sheet_('Daily'), last = sh.getLastRow();
  if (last < 2) return [];
  const w = TABS.Daily.length, rng = sh.getRange(2, 1, last - 1, w);
  const vals = rng.getValues(), shown = rng.getDisplayValues(), forms = rng.getFormulas();
  return vals.map((v, i) => ({
    date: key_(v[0]), n: parseInt(v[1], 10) || 1, shift: shown[i][2], by: shown[i][3],
    alerts: parseInt(v[5], 10) || 0, synced: iso_(v[9]), pdfUrl: pdfUrlOf_(forms[i][10])
  })).sort((a, b) => (b.date + '#' + ('00' + b.n).slice(-3)).localeCompare(a.date + '#' + ('00' + a.n).slice(-3)));
}

/** Rows of one tab for one entry, as shown in the Sheet (so 45% stays "45%"), without the Date and Entry columns. */
function rowsFor_(name, date, n) {
  const sh = sheet_(name), last = sh.getLastRow();
  if (last < 2) return [];
  const rng = sh.getRange(2, 1, last - 1, TABS[name].length), vals = rng.getValues(), shown = rng.getDisplayValues();
  return shown.filter((r, i) => key_(vals[i][0]) === date && String(vals[i][1] || 1) === String(n)).map(r => r.slice(2));
}

/** One entry rebuilt from the Sheet, in the shape the app sends. Edits made directly in the Sheet come through too. */
function get_(date, n) {
  const sh = sheet_('Daily'), last = sh.getLastRow();
  if (last < 2) return null;
  const w = TABS.Daily.length, rng = sh.getRange(2, 1, last - 1, w);
  const vals = rng.getValues(), shown = rng.getDisplayValues(), forms = rng.getFormulas();
  const i = vals.findIndex(v => key_(v[0]) === date && String(v[1] || 1) === String(n));
  if (i < 0) return null;
  const byName = {}; Object.keys(PART_NAMES).forEach(k => byName[PART_NAMES[k]] = k);
  const na = String(shown[i][6]).split(',').map(s => byName[s.trim()]).filter(Boolean);
  const notes = rowsFor_('Notes', date, n)[0] || ['', '', '', ''];
  return {
    date: date, n: n, shift: shown[i][2], by: shown[i][3], air: shown[i][4], na: na,
    submittedAt: iso_(vals[i][8]), synced: iso_(vals[i][9]), pdfUrl: pdfUrlOf_(forms[i][10]),
    troughs: rowsFor_('Troughs', date, n).map(r => ({ name: r[0], ph: r[1], ec: r[2], wt: r[3], readAt: r[4], adj: r[5], rph: r[6], rec: r[7], recheckAt: r[8] })),
    tanks: rowsFor_('Tanks', date, n).map(r => ({ name: r[0], lvl: r[1], act: r[2], low: r[3] })),
    crops: rowsFor_('Crops', date, n).map(r => ({ crop: r[0], loc: r[1], seeds: r[2], trans: r[3], harv: r[4] })),
    sprays: rowsFor_('Spraying', date, n).map(r => ({ crop: r[0], prod: r[1], rate: r[2], time: r[3], init: r[4], whp: r[5] })),
    clean: { done: na.indexOf('clean') >= 0 ? '' : notes[0], todo: notes[1] },
    notes: { obs: na.indexOf('notes') >= 0 ? '' : notes[2], next: notes[3] }
  };
}

/* ---------- PDF ---------- */

function folder_(parent, name) {
  const it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

function pdfRoot_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('PDF_FOLDER_ID');
  if (id) {
    try { const f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) {}
  }
  const folder = folder_(DriveApp.getRootFolder(), PDF_FOLDER_NAME);
  props.setProperty('PDF_FOLDER_ID', folder.getId());
  return folder;
}

function savePdf_(r) {
  const name = String(r.pdfName || ('IOH_Daily_' + r.date + '_E' + r.n + '.pdf')).replace(/[\\/:*?"<>|]+/g, '');
  const folder = folder_(pdfRoot_(), r.date.slice(0, 7));
  const blob = Utilities.newBlob(pdfHtml_(r), 'text/html', 'day.html').getAs('application/pdf').setName(name);
  const old = [];
  const it = folder.getFilesByName(name);
  while (it.hasNext()) old.push(it.next());
  const file = folder.createFile(blob);
  old.forEach(f => f.setTrashed(true));
  return file.getUrl();
}

function h_(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function table_(head, rows) {
  if (!rows.length) return '<p class="na">None recorded</p>';
  return '<table><tr>' + head.map(x => '<th>' + h_(x) + '</th>').join('') + '</tr>' +
    rows.map(r => '<tr>' + r.map(c => '<td>' + h_(c).replace(/\n/g, '<br>') + '</td>').join('') + '</tr>').join('') + '</table>';
}

function pdfHtml_(r) {
  const na = r.na || [];
  const part = (key, title, body) => '<h2>' + h_(title) + '</h2>' + (na.indexOf(key) >= 0 ? '<p class="na">N/A - not done today</p>' : body);
  const c = r.clean || {}, n = r.notes || {};
  const dateText = Utilities.formatDate(new Date(r.date + 'T12:00:00Z'), 'UTC', 'EEEE d MMMM yyyy');
  return '<html><head><meta charset="utf-8"><style>' +
    'body{font-family:Arial,sans-serif;font-size:10pt;color:#13241f}' +
    '.org{color:#17705f;font-weight:bold;font-size:9pt}h1{font-size:20pt;margin:2pt 0 8pt}' +
    'h2{background:#17705f;color:#fff;font-size:10.5pt;padding:4pt 6pt;margin:12pt 0 4pt}' +
    'table{border-collapse:collapse;width:100%}th,td{border:1px solid #9fbfb3;padding:3pt 4pt;text-align:left;vertical-align:top}' +
    'th{background:#e5f1eb;font-size:9pt}.na{color:#50645d;font-style:italic;margin:2pt 0}' +
    '.alert{color:#c4361d;font-weight:bold;margin:2pt 0}.foot{color:#50645d;font-size:8pt;margin-top:14pt}' +
    '</style></head><body>' +
    '<div class="org">INDIAN OCEAN HYDROPONICS / COCOS</div><h1>Daily greenhouse checklist</h1>' +
    table_(['Date', 'Entry', 'Time / shift', 'Checked by', 'Air at crop height (°C)'], [[dateText, r.n, r.shift, r.by, r.air]]) +
    (r.alerts || []).map(a => '<p class="alert">' + h_(a) + '</p>').join('') +
    part('troughs', 'Trough readings & adjustments', table_(
      ['Trough', 'pH', 'EC (mS/cm)', 'Water (°C)', 'Read at', 'Adjustment / amount', 'Recheck pH', 'Recheck EC', 'Rechecked at'],
      (r.troughs || []).map(t => [t.name, t.ph, t.ec, t.wt, t.readAt, t.adj, t.rph, t.rec, t.recheckAt]))) +
    part('tanks', 'Nutrient & water tank levels', table_(['Tank', 'Level (% or L)', 'Top-up / action taken', 'Low stock / follow-up'],
      (r.tanks || []).map(t => [t.name, t.lvl, t.act, t.low]))) +
    part('crops', 'Crop counts', table_(['Crop / variety', 'Trough / tray', 'Seeds planted', 'Seedlings transplanted', 'Harvested (count)'],
      (r.crops || []).map(x => [x.crop, x.loc, x.seeds, x.trans, x.harv]))) +
    part('sprays', 'Spraying', table_(['Crop / trough', 'Product / reason', 'Rate / amount', 'Applied time / initials', 'WHP (days)', 'Earliest harvest'],
      (r.sprays || []).map(s => [s.crop, s.prod, s.rate, [s.time, s.init].filter(String).join(' / '), s.whp, s.earliest]))) +
    part('clean', 'Cleaning', table_(['Done', 'Still required / who / when'], [[c.done, c.todo]])) +
    part('notes', 'General comments', table_(['What was done / observed', 'Coming up / who / when'], [[n.obs, n.next]])) +
    '<p class="foot">WHP = withholding period. Submitted from the Greenhouse checks app' +
    (r.submittedAt ? ' at ' + h_(Utilities.formatDate(new Date(r.submittedAt), Session.getScriptTimeZone(), 'd MMM yyyy HH:mm')) : '') + '.</p>' +
    '</body></html>';
}

/** Run once from the editor (choose "authorize" > Run) to approve access and create the PDF folder. */
function authorize() {
  SpreadsheetApp.getActiveSpreadsheet();
  Logger.log('PDF folder: ' + pdfRoot_().getUrl());
}
