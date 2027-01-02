/**
 * Amrabad Tiger Reserve – Employee Database : data service (Google Apps Script)
 *
 * The website (GitHub Pages) talks to this script, and this script reads/writes the Google Sheet.
 *  - "employee data" tab : one row per employee (the database)
 *  - "categries" tab     : master list of posts (Category > Designation > Place of working >
 *                          Circle > District > Division > Range > Section > Beat > Basecamp)
 *  - M-STrIPES "Patrol details" sheet : read-only, summarised per officer (Name + Designation)
 *
 * Deploy: Deploy > New deployment > Web app (Execute as: Me, Who has access: Anyone).
 */

const SPREADSHEET_ID = '1tHgRWp41yk4ECGzmKRO0wG-FlKAvsSBQ5JXAGfz8a5A';
const DATA_SHEET = 'employee data';
const MASTER_SHEET = 'categries';
const MSTRIPES_SHEET_ID = '1TYnTFCx0BiQYlaupeiTu2tK5TpNIPA4FTTgSgzCbVHA'; // M-STrIPES "Petrol details"
const PHOTO_FOLDER_NAME = 'ATR Employee Photos';

// Passcode that protects the data (staff mobile/EPF numbers). Never write it in this file, which is public:
// Project Settings (gear) > Script properties > add PASSCODE with the passcode as its value.
// It works at once, without a new deployment. No property = no passcode.
const PASSCODE = String(PropertiesService.getScriptProperties().getProperty('PASSCODE') || '').trim();

// Open without the passcode: name, designation and place only, for the ATR-DBMS app login and the Live Tracker.
const OPEN_ACTIONS = ['getDirectory'];

// Columns that must be stored as text (keeps leading zeros in mobile / EPF numbers, and dates as dd-mm-yyyy).
const TEXT_COLUMNS = ['Mobile No', 'EPF No', 'Employee ID', 'Date of joining present post', 'Status from'];

// Changes to these columns wait in the PENDING_SHEET tab until the Admin accepts them; every other column is saved at once.
// When one column of a group changes, the whole group waits together, so that a posting or a duty status is never half changed.
const APPROVAL = {
  'Name': ['Name'],
  'Designation': ['Designation'],
  'Place of working': ['Category', 'Place of working', 'Circle', 'District', 'Division', 'Range', 'Section', 'Beat', 'Basecamp'],
  'Mobile No': ['Mobile No'],
  'Additional incharge': ['Additional incharge'],
  'Duty status': ['Duty status', 'Status from', 'Status remarks']
};
const PENDING_SHEET = 'Pending changes';
const PENDING_COLS = ['Request No', 'Sent on', 'Sent by', 'ID No', 'Name', 'Changes', 'Status', 'Decided on', 'Decided by', 'Remarks', 'Data'];
const WAITING = 'Waiting', ACCEPTED = 'Accepted', REJECTED = 'Rejected';
const DECIDED_DAYS = 15;   // an accepted or rejected request is still shown on the website for this many days
const ADDED_COL = 'Added at login';   // written by LoginLog.gs of atr-dbms; empty = the office has checked the record

// Login service of ATR-DBMS (loginApiUrl in atr-dbms/app-config.json). It tells who sends a request and whether that is the Admin.
const LOGIN_API_URL = 'https://script.google.com/macros/s/AKfycbwvmGPHFnjDk7HLuOZHKKPa44dZyuRMwQZSj-3gWrCF70ySaoGEfAQZNsj9m9OTT0p-Mw/exec';

/* ------------------------------------------------------------------ */
/* Entry points                                                         */
/* ------------------------------------------------------------------ */

/** Opening the script URL in a browser shows the website itself (optional, besides GitHub Pages). */
function doGet(e) {
  if (e && e.parameter && e.parameter.action) {
    return json_(handle_(e.parameter.action, [], e.parameter.key));
  }
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('Amrabad Tiger Reserve – Employee Database')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/** JSON API used by the GitHub Pages website. Body: {"action": "...", "args": [...], "key": "...", "email": "...", "token": "..."}; email and token = the ATR-DBMS login */
function doPost(e) {
  let req = {};
  try { req = JSON.parse(e.postData.contents || '{}'); } catch (err) { return json_({ error: 'Bad request' }); }
  return json_(handle_(req.action, req.args || [], req.key, { email: req.email, token: req.token }));
}

/** Same API for pages served by this script (google.script.run). */
function apiCall(action, args, key) {
  return handle_(action, args || [], key);
}

function handle_(action, args, key, login) {
  try {
    if (PASSCODE && OPEN_ACTIONS.indexOf(action) < 0 && String(key || '').trim() !== PASSCODE) return { error: 'AUTH', message: 'Passcode required' };
    switch (action) {
      case 'ping': return { ok: true };
      case 'getAppData': return { ok: true, data: getAppData_() };
      case 'getDirectory': return { ok: true, data: getDirectory_() };
      case 'saveEmployee': return { ok: true, data: saveEmployee_(args[0], login) };
      case 'saveEmployees': return { ok: true, data: saveEmployees_(args[0]) };
      case 'deleteEmployee': return { ok: true, data: deleteEmployee_(args[0], args[1]) };
      case 'getAccess': { const who = who_(login); return { ok: true, data: { admin: who.admin, name: who.name } }; }
      case 'decideChange': return { ok: true, data: decideChange_(args[0], args[1] === true, args[2], login) };
      case 'getMstripes': return { ok: true, data: getMstripes_(args[0] === true) };
      default: return { error: 'Unknown action' };
    }
  } catch (err) {
    return { error: 'ERR', message: err.message || String(err) };
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/* ------------------------------------------------------------------ */
/* Employee data                                                        */
/* ------------------------------------------------------------------ */

function ss_() { return SpreadsheetApp.openById(SPREADSHEET_ID); }

function cell_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'dd-MM-yyyy');
  return v === null || v === undefined ? '' : String(v).trim();
}

function readTable_(sheet) {
  const values = sheet.getDataRange().getValues();
  if (!values.length) return { headers: [], rows: [] };
  const headers = values[0].map(cell_);
  const rows = [];
  for (let r = 1; r < values.length; r++) {
    const obj = { _row: r + 1 };
    let any = false;
    headers.forEach(function (h, c) {
      if (!h) return;
      obj[h] = cell_(values[r][c]);
      if (obj[h] !== '') any = true;
    });
    if (any) rows.push(obj);
  }
  return { headers: headers.filter(String), rows: rows };
}

function getAppData_() {
  const ss = ss_();
  const data = readTable_(ss.getSheetByName(DATA_SHEET));
  const master = readTable_(ss.getSheetByName(MASTER_SHEET));
  return {
    headers: data.headers,
    employees: data.rows,
    masterHeaders: master.headers,
    master: master.rows,
    pending: pendingList_(ss),
    loadedAt: Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'dd-MM-yyyy HH:mm'),
    sheetUrl: ss.getUrl()
  };
}

/**
 * Read-only staff list for the ATR-DBMS app (first login) and the Employee Live Tracker.
 * Only name, designation, category (Regular / Outsourcing), place of working and photo: never mobile, EPF, duty status (leave, suspension) or other details.
 * "additional" lists the beats, sections and ranges an officer looks after besides the main posting, for the fire alerts:
 * [{division, range, section, beat}], beat is '' for an additional section, section too for an additional range. The other keys are the main posting only.
 * "posts" is the list of designations and places from the categries tab.
 */
function getDirectory_() {
  const ss = ss_();
  const place = function (r) {
    return { desig: r['Designation'] || '', place: r['Place of working'] || '', division: r['Division'] || '', range: r['Range'] || '',
             section: r['Section'] || '', beat: r['Beat'] || '', basecamp: r['Basecamp'] || '' };
  };
  return {
    employees: readTable_(ss.getSheetByName(DATA_SHEET)).rows.filter(function (r) { return r['Name']; }).map(function (r) {
      const o = place(r);
      o.id = r['ID No'] || ''; o.name = r['Name']; o.photo = r['Photo'] || ''; o.category = r['Category'] || '';
      o.additional = additional_(r['Additional incharge']);
      return o;
    }),
    posts: readTable_(ss.getSheetByName(MASTER_SHEET)).rows.map(place)
  };
}

/** "Bollaram Beat, Chintapally (W) Section, Kollapur Range, Achampet Division; ..." as a list of places. */
function additional_(text) {
  return String(text || '').split(/[;\n]/).map(function (item) {
    const p = { division: '', range: '', section: '', beat: '' };
    item.split(',').forEach(function (part) {
      const m = part.trim().match(/^(.+?)\s+(beat|section|range|division)$/i);
      if (m) p[m[2].toLowerCase()] = m[1];
    });
    return p;
  }).filter(function (p) { return p.beat || p.section || p.range; });
}

function photoFolder_() {
  const it = DriveApp.getFoldersByName(PHOTO_FOLDER_NAME);
  return it.hasNext() ? it.next() : DriveApp.createFolder(PHOTO_FOLDER_NAME);
}

function savePhoto_(dataUrl, name) {
  const m = /^data:(image\/[a-z+]+);base64,(.+)$/.exec(dataUrl || '');
  if (!m) return '';
  const blob = Utilities.newBlob(Utilities.base64Decode(m[2]), m[1], name + '.jpg');
  const file = photoFolder_().createFile(blob);
  try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) { /* policy may block */ }
  return 'https://drive.google.com/thumbnail?id=' + file.getId() + '&sz=w400';
}

/**
 * Add (no _row) or update (with _row) one employee. Returns fresh app data.
 * An update by anybody except the Admin does not change the APPROVAL columns: they go to the "Pending changes" tab, and
 * "held" in the answer names them.
 */
function saveEmployee_(rec, login) {
  if (!rec || !rec['Name']) throw new Error('Name is required');
  const who = Number(rec._row) ? who_(login) : null;   // asked before the lock: it takes a second or two
  let held = [];
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sheet = ss_().getSheetByName(DATA_SHEET);
    const lastCol = sheet.getLastColumn();
    const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(cell_);
    const idCol = headers.indexOf('ID No');
    let rowNum = Number(rec._row) || 0;

    if (rowNum) {
      const current = sheet.getRange(rowNum, 1, 1, lastCol).getValues()[0];
      if (idCol >= 0 && cell_(current[idCol]) !== cell_(rec['ID No'])) {
        throw new Error('This record was changed by someone else. Please refresh and try again.');
      }
      if (!who.admin) held = holdChanges_(headers, current, rec, who);
    } else {
      rowNum = sheet.getLastRow() + 1;
      if (idCol >= 0) {
        const last = sheet.getLastRow();
        const ids = last > 1 ? sheet.getRange(2, idCol + 1, last - 1, 1).getValues() : [];
        const max = ids.reduce(function (m, r) { return Math.max(m, Number(r[0]) || 0); }, 0);
        rec['ID No'] = String(max + 1);
      }
    }

    if (rec._photoData) {
      rec['Photo'] = savePhoto_(rec._photoData, (rec['ID No'] || 'emp') + '_' + (rec['Name'] || ''));
    }

    const row = headers.map(function (h) { return h && rec[h] !== undefined && rec[h] !== null ? String(rec[h]).trim() : ''; });
    headers.forEach(function (h, i) {
      if (TEXT_COLUMNS.indexOf(h) >= 0) sheet.getRange(rowNum, i + 1).setNumberFormat('@');
    });
    sheet.getRange(rowNum, 1, 1, headers.length).setValues([row]);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  const data = getAppData_();
  data.held = held;
  return data;
}

/** Add many employees in one write (website import, already checked for duplicates). Returns fresh app data. */
function saveEmployees_(recs) {
  if (!recs || !recs.length) throw new Error('No employees to add');
  if (recs.some(function (r) { return !r || !r['Name']; })) throw new Error('Name is required');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sheet = ss_().getSheetByName(DATA_SHEET);
    const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(cell_);
    const idCol = headers.indexOf('ID No');
    const last = sheet.getLastRow();
    const ids = idCol >= 0 && last > 1 ? sheet.getRange(2, idCol + 1, last - 1, 1).getValues() : [];
    let max = ids.reduce(function (m, r) { return Math.max(m, Number(r[0]) || 0); }, 0);
    const rows = recs.map(function (rec) {
      max++;
      return headers.map(function (h) {
        if (h === 'ID No') return String(max);
        return h && rec[h] !== undefined && rec[h] !== null ? String(rec[h]).trim() : '';
      });
    });
    const need = last + rows.length - sheet.getMaxRows();
    if (need > 0) sheet.insertRowsAfter(sheet.getMaxRows(), need);
    headers.forEach(function (h, i) {
      if (TEXT_COLUMNS.indexOf(h) >= 0) sheet.getRange(last + 1, i + 1, rows.length, 1).setNumberFormat('@');
    });
    sheet.getRange(last + 1, 1, rows.length, headers.length).setValues(rows);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  return getAppData_();
}

/** Delete one employee row (checked against its ID No). Returns fresh app data. */
function deleteEmployee_(rowNum, idNo) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sheet = ss_().getSheetByName(DATA_SHEET);
    const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(cell_);
    const idCol = headers.indexOf('ID No');
    if (cell_(sheet.getRange(rowNum, idCol + 1).getValue()) !== cell_(idNo)) {
      throw new Error('This record was changed by someone else. Please refresh and try again.');
    }
    sheet.deleteRow(rowNum);
    // the ID No can be given again: a waiting change must never reach another person
    const p = pendingRows_(ss_());
    p.rows.forEach(function (q) {
      if (q['Status'] === WAITING && q['ID No'] === cell_(idNo)) decided_(p.sheet, q._row, REJECTED, '', 'The employee was deleted');
    });
  } finally {
    lock.releaseLock();
  }
  return getAppData_();
}

/* ------------------------------------------------------------------ */
/* Approval by the Admin                                                */
/* ------------------------------------------------------------------ */

/** Who sends this request, from the ATR-DBMS login: {admin, name}. Anything unclear is not the Admin. */
function who_(login) {
  const none = { admin: false, name: '' };
  if (!login || !login.email || !login.token) return none;
  try {
    const r = JSON.parse(UrlFetchApp.fetch(LOGIN_API_URL, { method: 'post', contentType: 'text/plain;charset=utf-8', muteHttpExceptions: true,
      payload: JSON.stringify({ action: 'access', email: String(login.email), token: String(login.token) }) }).getContentText());
    if (!r.ok || !r.access) return none;
    return { admin: r.admin === true, name: [r.name, r.designation].filter(function (v, i, a) { return v && a.indexOf(v) === i; }).join(', ') };
  } catch (err) { return none; }
}

/** Run once in the editor after pasting this version: it asks for the permission to reach the login service. */
function checkLoginService() {
  Logger.log(UrlFetchApp.fetch(LOGIN_API_URL).getContentText());
}

/**
 * Takes the changed APPROVAL groups out of rec (the present values stay in the sheet) and notes them as one waiting request.
 * rec._base = the values the page had when the form was opened: a column not touched in the form is not a change, even when
 * the sheet has a newer value. Returns the names of the groups.
 */
function holdChanges_(headers, current, rec, who) {
  const now = {}, base = rec._base || {}, before = {}, after = {}, groups = [];
  const same = function (a, b) { return cell_(a).replace(/\s+/g, ' ') === cell_(b).replace(/\s+/g, ' '); };   // a list on the page shows two spaces as one
  headers.forEach(function (h, i) { if (h) now[h] = cell_(current[i]); });
  Object.keys(APPROVAL).forEach(function (g) {
    const cols = APPROVAL[g].filter(function (c) { return now[c] !== undefined; });
    const changed = cols.some(function (c) {
      return rec[c] !== undefined && !same(rec[c], now[c]) && (base[c] === undefined || !same(rec[c], base[c]));
    });
    cols.forEach(function (c) {
      if (changed) { before[c] = now[c]; after[c] = rec[c] === undefined ? now[c] : cell_(rec[c]); }
      rec[c] = now[c];
    });
    if (changed) groups.push(g);
  });
  if (!groups.length) return groups;
  if (now[ADDED_COL]) rec[ADDED_COL] = now[ADDED_COL];   // checked by the office only when the change is accepted
  const ss = ss_(), data = JSON.stringify({ before: before, after: after }), p = pendingRows_(ss);
  // sent twice (the answer was lost on the way): one request is enough
  if (p.rows.some(function (q) { return q['Status'] === WAITING && q['ID No'] === now['ID No'] && q['Data'] === data; })) return groups;
  const sheet = p.sheet || newPendingSheet_(ss);
  const no = p.rows.reduce(function (m, q) { return Math.max(m, Number(q['Request No']) || 0); }, 0) + 1;
  const text = Object.keys(after).filter(function (c) { return after[c] !== before[c]; })
    .map(function (c) { return c + ': ' + (before[c] || '(blank)') + ' → ' + (after[c] || '(blank)'); }).join('; ');
  const row = sheet.getLastRow() + 1;
  if (row > sheet.getMaxRows()) sheet.insertRowAfter(sheet.getMaxRows());
  sheet.getRange(row, 1, 1, PENDING_COLS.length).setNumberFormat('@')
    .setValues([[String(no), stamp_(), who.name || 'Not known', now['ID No'] || '', now['Name'], text, WAITING, '', '', '', data].map(plain_)]);
  return groups;
}

/** Accept or reject one request. Only the Admin. Returns fresh app data. */
function decideChange_(no, accept, remarks, login) {
  const who = who_(login);
  if (!who.admin) throw new Error('Only the Admin can accept or reject a change.');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const ss = ss_(), p = pendingRows_(ss), status = accept ? ACCEPTED : REJECTED;
    const q = p.rows.filter(function (x) { return x['Request No'] === String(no); })[0];
    if (!q) throw new Error('This request was not found. Please refresh.');
    if (q['Status'] !== WAITING && q['Status'] !== status) throw new Error('This request is already ' + q['Status'].toLowerCase() + '. Please refresh.');
    if (q['Status'] === WAITING) {
      if (accept) {
        const sheet = ss.getSheetByName(DATA_SHEET), t = readTable_(sheet);
        const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(cell_);
        const people = t.rows.filter(function (r) { return r['ID No'] === q['ID No']; });
        if (people.length !== 1) throw new Error('ID No ' + q['ID No'] + ' was not found once in the Employee Database. Reject this request.');
        const after = JSON.parse(q['Data']).after;
        if (people[0][ADDED_COL]) after[ADDED_COL] = '';
        Object.keys(after).forEach(function (c) {
          const i = headers.indexOf(c);
          if (i < 0) throw new Error('The column ' + c + ' is not in the sheet. Nothing was changed.');
        });
        Object.keys(after).forEach(function (c) {
          const cell = sheet.getRange(people[0]._row, headers.indexOf(c) + 1);
          if (TEXT_COLUMNS.indexOf(c) >= 0) cell.setNumberFormat('@');
          cell.setValue(after[c]);
        });
      }
      decided_(p.sheet, q._row, status, who.name, remarks);
      SpreadsheetApp.flush();
    }
  } finally {
    lock.releaseLock();
  }
  return getAppData_();
}

function stamp_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'dd-MM-yyyy HH:mm'); }

/** Typed text that begins like a formula stays text. */
function plain_(v) { v = String(v === null || v === undefined ? '' : v).trim(); return /^[=+\-@']/.test(v) ? ' ' + v : v; }

function decided_(sheet, row, status, by, remarks) {
  sheet.getRange(row, PENDING_COLS.indexOf('Status') + 1, 1, 4).setNumberFormat('@')
    .setValues([[status, stamp_(), by, String(remarks || '').slice(0, 200)].map(plain_)]);
}

function newPendingSheet_(ss) {
  const sheet = ss.insertSheet(PENDING_SHEET, ss.getSheets().length);
  sheet.getRange(1, 1, 1, PENDING_COLS.length).setValues([PENDING_COLS]).setFontWeight('bold');
  sheet.setFrozenRows(1);
  return sheet;
}

function pendingRows_(ss) {
  const sheet = ss.getSheetByName(PENDING_SHEET);
  return { sheet: sheet, rows: sheet ? readTable_(sheet).rows : [] };
}

/** Requests for the website: all that wait, and those decided in the last days. */
function pendingList_(ss) {
  const day = function (t) { const m = /^(\d\d)-(\d\d)-(\d{4})/.exec(t); return m ? new Date(m[3], m[2] - 1, m[1]).getTime() : 0; };
  const since = Date.now() - DECIDED_DAYS * 86400000;
  return pendingRows_(ss).rows.filter(function (q) { return q['Status'] === WAITING || day(q['Decided on']) > since; }).map(function (q) {
    const d = JSON.parse(q['Data'] || '{}');
    return { no: q['Request No'], at: q['Sent on'], by: q['Sent by'], id: q['ID No'], name: q['Name'], status: q['Status'],
             decidedAt: q['Decided on'], decidedBy: q['Decided by'], remarks: q['Remarks'], before: d.before || {}, after: d.after || {} };
  });
}

/* ------------------------------------------------------------------ */
/* M-STrIPES link: one summary line per officer (Name + Designation)   */
/* ------------------------------------------------------------------ */

function getMstripes_(force) {
  const cache = CacheService.getScriptCache();
  if (!force) {
    const hit = cache.get('mstripes_v3');
    if (hit) return JSON.parse(hit);
  }
  const sh = SpreadsheetApp.openById(MSTRIPES_SHEET_ID).getSheets()[0];
  const lastRow = sh.getLastRow(), lastCol = Math.min(sh.getLastColumn(), 15);
  const values = sh.getRange(1, 1, lastRow, lastCol).getValues();
  const h = values[0].map(function (x) { return String(x).trim().toLowerCase(); });
  const ix = function (n) { return h.findIndex(function (x) { return x.indexOf(n) >= 0; }); };
  const I = { division: ix('division'), range: ix('range'), name: ix('name'), desig: ix('designation'),
              beat: ix('beat'), dist: ix('distance'), date: ix('start date'), animal: ix('animal'), month: ix('month') };
  const tz = Session.getScriptTimeZone();
  const toIso = function (v) {
    if (v instanceof Date) return Utilities.formatDate(v, tz, 'yyyy-MM-dd');
    const m = String(v || '').match(/(\d{1,2})\s*[\/\-.]\s*(\d{1,2})\s*[\/\-.]\s*(\d{4})/);
    return m ? m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2) : '';
  };
  const g = function (row, k) { return I[k] < 0 ? '' : String(row[I[k]] === null ? '' : row[I[k]]).replace(/\s+/g, ' ').trim(); };
  const map = {};
  for (let r = 1; r < values.length; r++) {
    const row = values[r];
    const name = g(row, 'name');
    if (!name) continue;
    const desig = g(row, 'desig');
    // Same officer is typed differently across months ("C.P. Renuka" / "C.P.Renuka", "M Asha" / "M. Asha"):
    // group on letters only.
    const key = name.toLowerCase().replace(/[^a-z]/g, '') + '|' + desig.toUpperCase().replace(/[^A-Z]/g, '');
    let e = map[key];
    if (!e) e = map[key] = { name: name, desig: desig, division: '', range: '', beats: {}, month: '', places: {}, p: 0, km: 0, days: {}, obs: 0, last: '' };
    const dist = parseFloat(row[I.dist]) || 0;
    const d = I.date >= 0 ? toIso(row[I.date]) : '';
    // Posting = the officer's LATEST month in M-STrIPES (so a transfer shows the new range);
    // older months are used only when the officer has no newer records.
    const mo = ((I.month >= 0 ? toIso(row[I.month]) : '') || d).slice(0, 7);
    const div = g(row, 'division'), rng = g(row, 'range'), beat = g(row, 'beat');
    if (rng) { const pk = div + '|' + rng; if (!e.places[pk] || mo > e.places[pk]) e.places[pk] = mo; }
    if (mo > e.month) { e.month = mo; e.beats = {}; e.division = ''; e.range = ''; e.name = name; e.desig = desig; }
    if (mo === e.month) {
      if (div && !e.division) e.division = div;
      if (rng && !e.range) e.range = rng;
      if (beat) e.beats[beat] = 1;
    }
    if (dist > 0) { e.p++; e.km += dist; if (d) e.days[d] = 1; }
    if (g(row, 'animal')) e.obs++;
    if (d && d > e.last) e.last = d;
  }
  const out = Object.keys(map).map(function (k) {
    const e = map[k];
    const cur = e.division + '|' + e.range;
    const prev = Object.keys(e.places).filter(function (pk) { return pk !== cur; })
      .sort(function (a, b) { return e.places[b] < e.places[a] ? -1 : 1; })
      .map(function (pk) { return pk.split('|')[1] + ' (till ' + e.places[pk] + ')'; });
    return { name: e.name, desig: e.desig, division: e.division, range: e.range, month: e.month,
             beats: Object.keys(e.beats).slice(0, 6).join(', '), prev: prev.join('; '),
             patrols: e.p, km: Math.round(e.km * 10) / 10,
             days: Object.keys(e.days).length, obs: e.obs, last: e.last };
  });
  const result = { officers: out, rows: values.length - 1,
                   loadedAt: Utilities.formatDate(new Date(), tz, 'dd-MM-yyyy HH:mm') };
  try { cache.put('mstripes_v3', JSON.stringify(result), 6 * 3600); } catch (e) { /* too large to cache */ }
  return result;
}
