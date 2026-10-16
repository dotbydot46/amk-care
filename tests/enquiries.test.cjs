const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../google-apps-script.js'), 'utf8');

function setup({ mailFails = false, appendFails = false } = {}) {
  const sheets = new Map();
  const cache = new Map();
  let emails = 0;
  class Sheet {
    constructor() { this.rows = []; }
    getLastRow() { return this.rows.length; }
    appendRow(row) { if (appendFails) throw Error('storage failure'); this.rows.push([...row]); }
    setFrozenRows() {}
    getRange(row, col, height = 1, width = 1) {
      const range = {
        getValues: () => Array.from({ length: height }, (_, r) => Array.from({ length: width }, (_, c) => this.rows[row - 1 + r]?.[col - 1 + c] || '')),
        setValues: values => { values.forEach((valuesRow, r) => { this.rows[row - 1 + r] ||= []; valuesRow.forEach((value, c) => { this.rows[row - 1 + r][col - 1 + c] = value; }); }); return range; },
        setValue: value => range.setValues([[value]]),
        setFontWeight: () => range, setBackground: () => range, setFontColor: () => range,
        createTextFinder: text => ({ matchEntireCell: () => ({ findNext: () => range.getValues().some(r => r[0] === text) ? {} : null }) })
      };
      return range;
    }
  }
  const spreadsheet = { getSheetByName: name => sheets.get(name), insertSheet: name => { const s = new Sheet(); sheets.set(name, s); return s; } };
  const context = vm.createContext({
    console: { error() {} },
    LockService: { getScriptLock: () => { let locked = false; return { tryLock: () => { locked = true; return true; }, hasLock: () => locked, releaseLock: () => { locked = false; } }; } },
    CacheService: { getScriptCache: () => ({ get: key => cache.get(key), put: (key, value) => cache.set(key, value) }) },
    Utilities: { getUuid: () => '33333333-3333-4333-8333-333333333333', base64EncodeWebSafe: x => x, computeDigest: (_, x) => x, DigestAlgorithm: { SHA_256: 'sha256' } },
    SpreadsheetApp: { openById: () => spreadsheet, flush() {} },
    MailApp: { sendEmail() { if (mailFails) throw Error('mail unavailable'); emails++; } },
    ContentService: { createTextOutput: text => ({ setMimeType: () => JSON.parse(text) }), MimeType: { JSON: 'json' } }
  });
  vm.runInContext(source, context);
  const data = { schemaVersion: '2', requestId: '11111111-1111-4111-8111-111111111111', startedAt: Date.now() - 10000, leadType: 'Care enquiry', name: 'Fictional Test', phone: '07700900123', email: '', consent: 'Yes', message: 'Connection test' };
  return { context, data, sheets, post: changes => context.doPost({ parameter: { ...data, ...changes } }), emails: () => emails };
}

test('acknowledges a stored enquiry and sends one staff notification', () => {
  const s = setup(); const result = s.post();
  assert.equal(result.ok, true); assert.equal(result.requestId, s.data.requestId);
  assert.equal(s.sheets.get('Client Enquiries').getLastRow(), 2); assert.equal(s.emails(), 1);
});
test('retry of the same request does not duplicate a saved row or email', () => {
  const s = setup(); s.post(); assert.equal(s.post().duplicate, true);
  assert.equal(s.sheets.get('Client Enquiries').getLastRow(), 2); assert.equal(s.emails(), 1);
});
test('preserves the live human-readable CRM headers and existing rows', () => {
  const s = setup(); s.post();
  const sheet = s.sheets.get('Client Enquiries');
  sheet.rows[0] = ['Date Received','Status','Full Name','Phone','Email','Care Location','Preferred Contact','Care Type','When Needed','Message','Source','Page URL','UTM Source','UTM Campaign','Follow-up Date','Notes'];
  const original = JSON.stringify(sheet.rows[1]);
  assert.equal(s.post({ requestId: '22222222-2222-4222-8222-222222222222' }).ok, true);
  assert.equal(sheet.rows[0][0], 'Date Received'); assert.equal(sheet.rows[0][2], 'Full Name');
  assert.equal(JSON.stringify(sheet.rows[1]), original); assert.equal(sheet.rows[0][16], 'requestId');
});
test('notification failure preserves saved success and queues a retry', () => {
  const s = setup({ mailFails: true }); assert.equal(s.post().ok, true);
  assert.equal(s.sheets.get('Client Enquiries').rows[1].at(-1), 'pending');
  assert.equal(s.post().duplicate, true);
});
test('storage failure never returns success', () => { assert.equal(setup({ appendFails: true }).post().ok, false); });
test('rejects bots, missing consent, invalid contact details and oversized payloads before writing', () => {
  for (const data of [{ website: 'spam' }, { consent: '' }, { phone: '123' }, { email: 'invalid' }, { name: '' }, { message: 'x'.repeat(3001) }, { startedAt: Date.now() }, { requestId: 'invalid' }]) {
    const s = setup(); assert.equal(s.post(data).ok, false); assert.equal(s.sheets.size, 0);
  }
});
test('escapes spreadsheet formulas and ignores client-supplied admin fields', () => {
  const s = setup(); s.post({ name: '=1+1', status: 'Approved', notes: 'tampered', followUpDate: 'tampered' });
  const rows = s.sheets.get('Client Enquiries').rows;
  assert.equal(rows[1][2], "'=1+1"); assert.equal(rows[1][1], 'New'); assert.equal(rows[1][15], '');
});
test('limits repeated new requests but still acknowledges retries', () => {
  const s = setup(); for (let i = 1; i <= 5; i++) assert.equal(s.post({ requestId: `${i}1111111-1111-4111-8111-111111111111` }).ok, true);
  assert.equal(s.post({ requestId: '61111111-1111-4111-8111-111111111111' }).code, 'rate_limited');
  assert.equal(s.post().ok, true);
});

const clientSource = fs.readFileSync(path.join(__dirname, '../script.js'), 'utf8');
const clientFunction = clientSource.slice(clientSource.indexOf('async function saveLeadToSheet'), clientSource.indexOf('\nfunction openEmail'));
test('browser accepts only a readable matching server receipt', async () => {
  for (const [response, expected] of [[{ ok: true, requestId: 'right' }, true], [{ ok: false }, false], [{ ok: true, requestId: 'other' }, false]]) {
    const context = vm.createContext({ AMK_CONFIG: { googleSheetEndpoint: 'https://example.test/exec' }, encodeParams: () => '', AbortController, setTimeout, clearTimeout, fetch: async () => ({ ok: true, json: async () => response }) });
    vm.runInContext(clientFunction, context);
    assert.equal((await context.saveLeadToSheet({ requestId: 'right' })).ok, expected);
  }
});
