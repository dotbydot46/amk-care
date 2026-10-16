/**
 * AMK Care Service Google Sheets CRM Endpoint - V28
 * Saves website forms into Google Sheets and emails AMK Care Service.
 *
 * Supports:
 * 1) Client care enquiries / free consultations
 * 2) Carer applications / Join AMK Care
 *
 * Setup:
 * 1. Create/open the AMK Care Service Google Sheet.
 * 2. Extensions > Apps Script.
 * 3. Paste this whole file into Apps Script.
 * 4. Update NOTIFY_EMAILS if needed.
 * 5. Deploy > New deployment > Web app.
 * 6. Execute as: Me. Access: Anyone.
 * 7. Copy the Web App URL into website script.js > AMK_CONFIG.googleSheetEndpoint.
 */
const CONFIG = {
  SPREADSHEET_ID: '11JmqFlNu_ISaNW69381sh9_hRZMHJUpUPdiW2GMxxLo',
  CLIENT_SHEET: 'Client Enquiries',
  CARER_SHEET: 'Carer Applications',
  NOTIFY_EMAILS: ['amkcare26@gmail.com', 'help@amkcare.co.uk'],
  COMPANY_NAME: 'AMK Care Service',
  COMPANY_NUMBER: '15313263'
};

const CLIENT_HEADERS = [
  'timestamp','status','name','phone','email','location','preferredContact','careType','whenNeeded',
  'message','source','pageUrl','utmSource','utmCampaign','followUpDate','notes','requestId','consent','notificationStatus'
];

const CARER_HEADERS = [
  'timestamp','status','name','phone','email','location','experience','roleInterest','availability',
  'rightToWork','dbs','references','drive','message','source','pageUrl','followUpDate','notes','requestId','consent','notificationStatus'
];

function doPost(e) {
  let lock;
  try {
    const data = parseRequest_(e);
    const validation = validateRequest_(data);
    if (validation) return json_({ ok: false, code: validation });
    const isCarer = String(data.leadType || '').toLowerCase().includes('carer');
    const sheetName = isCarer ? CONFIG.CARER_SHEET : CONFIG.CLIENT_SHEET;
    const headers = isCarer ? CARER_HEADERS : CLIENT_HEADERS;
    lock = LockService.getScriptLock();
    if (!lock.tryLock(10000)) return json_({ ok: false, code: 'busy' });
    const sheet = getSheet_(sheetName);
    ensureHeaders_(sheet, headers);
    const normalized = normalizeData_(data);
    const requestColumn = headers.indexOf('requestId') + 1;
    if (sheet.getLastRow() > 1 && sheet.getRange(2, requestColumn, sheet.getLastRow() - 1, 1)
      .createTextFinder(normalized.requestId).matchEntireCell(true).findNext()) {
      return json_({ ok: true, requestId: normalized.requestId, duplicate: true });
    }
    const cache = CacheService.getScriptCache();
    const fingerprint = Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, normalized.phone));
    const key = 'enquiry-rate-' + fingerprint;
    const count = Number(cache.get(key) || 0);
    if (count >= 5) return json_({ ok: false, code: 'rate_limited' });
    cache.put(key, String(count + 1), 900);
    normalized.notificationStatus = 'pending';
    sheet.appendRow(headers.map((key) => safeCell_(normalized[key] || '')));
    SpreadsheetApp.flush();
    const row = sheet.getLastRow();
    lock.releaseLock();
    lock = null;
    notifySavedRow_(sheet, row, headers, normalized, isCarer);
    return json_({ ok: true, requestId: normalized.requestId, type: isCarer ? 'carer-application' : 'client-enquiry' });
  } catch (err) {
    console.error('Enquiry processing failed');
    return json_({ ok: false, code: 'unavailable' });
  } finally {
    if (lock && lock.hasLock()) lock.releaseLock();
  }
}

function doGet() {
  return json_({ ok: true, service: 'AMK Care enquiries', version: 2 });
}

function validateRequest_(data) {
  if (String(data.website || '').trim()) return 'invalid';
  if (!['Care enquiry', 'Client care enquiry', 'Carer application', 'care', 'carer'].includes(String(data.leadType || ''))) return 'invalid';
  if (!String(data.name || '').trim() || String(data.name).length > 120) return 'invalid';
  if (!/^[+()\d\s.-]{7,30}$/.test(String(data.phone || '')) || String(data.phone).replace(/\D/g, '').length < 7) return 'invalid';
  if (String(data.consent || '') !== 'Yes') return 'consent_required';
  const email = String(data.email || '').trim();
  if ((email || data.preferredContact === 'Email') && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'invalid';
  if (email.length > 254 || String(data.message || '').length > 3000) return 'invalid';
  if (Object.keys(data).some(key => String(data[key]).length > 3000)) return 'invalid';
  if (String(data.schemaVersion || '') === '2') {
    if (!/^[a-f0-9-]{36}$/i.test(String(data.requestId || ''))) return 'invalid';
    const age = Date.now() - Number(data.startedAt);
    if (!Number.isFinite(age) || age < 2000 || age > 86400000) return 'invalid';
  }
  return null;
}

function safeCell_(value) {
  const text = String(value);
  return /^[\s]*[=+@-]/.test(text) ? "'" + text : text;
}

function notifySavedRow_(sheet, row, headers, data, isCarer) {
  try {
    sendNotification_(data, isCarer);
    sheet.getRange(row, headers.indexOf('notificationStatus') + 1).setValue('sent');
  } catch (err) {
    // The enquiry is already saved. Keep it pending for the retry trigger.
    console.error('Enquiry saved; staff notification is pending');
  }
}

function retryPendingNotifications() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    const ss = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
    [CONFIG.CLIENT_SHEET, CONFIG.CARER_SHEET].forEach((name, index) => {
      const sheet = ss.getSheetByName(name);
      if (!sheet || sheet.getLastRow() < 2) return;
      const headers = index ? CARER_HEADERS : CLIENT_HEADERS;
      const current = sheet.getRange(1, 1, 1, headers.length).getValues()[0];
      if (current[headers.indexOf('notificationStatus')] !== 'notificationStatus') return;
      const start = Math.max(2, sheet.getLastRow() - 999);
      const rows = sheet.getRange(start, 1, sheet.getLastRow() - start + 1, headers.length).getValues();
      let attempts = 0;
      rows.forEach((values, offset) => {
        if (values[headers.indexOf('notificationStatus')] !== 'pending' || attempts >= 20) return;
        attempts++;
        const data = Object.fromEntries(headers.map((key, col) => [key, String(values[col] || '')]));
        notifySavedRow_(sheet, start + offset, headers, data, Boolean(index));
      });
    });
  } finally { lock.releaseLock(); }
}

function installNotificationRetry() {
  if (!ScriptApp.getProjectTriggers().some(trigger => trigger.getHandlerFunction() === 'retryPendingNotifications')) {
    ScriptApp.newTrigger('retryPendingNotifications').timeBased().everyMinutes(15).create();
  }
}

function parseRequest_(e) {
  if (!e) return {};
  if (e.postData && e.postData.contents) {
    try {
      if (e.postData.type && e.postData.type.indexOf('application/json') !== -1) {
        return JSON.parse(e.postData.contents);
      }
    } catch (err) {}
  }
  return e.parameter || {};
}

function normalizeData_(data) {
  return {
    timestamp: new Date().toISOString(),
    status: 'New',
    requestId: data.requestId || Utilities.getUuid(),
    leadType: data.leadType || 'Care enquiry',
    name: data.name || '',
    phone: data.phone || '',
    email: data.email || '',
    location: data.location || '',
    preferredContact: data.preferredContact || '',
    careType: data.careType || '',
    whenNeeded: data.whenNeeded || '',
    experience: data.experience || '',
    roleInterest: data.roleInterest || '',
    availability: data.availability || '',
    rightToWork: data.rightToWork || '',
    dbs: data.dbs || '',
    references: data.references || '',
    drive: data.drive || '',
    consent: data.consent || '',
    message: data.message || '',
    source: 'website-form',
    pageUrl: data.pageUrl || '',
    utmSource: data.utmSource || '',
    utmCampaign: data.utmCampaign || '',
    followUpDate: '',
    notes: ''
  };
}

function getSheet_(sheetName) {
  const ss = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  return ss.getSheetByName(sheetName) || ss.insertSheet(sheetName);
}

function ensureHeaders_(sheet, headers) {
  const current = sheet.getRange(1, 1, 1, headers.length).getValues()[0];
  const hasHeaders = current.some(Boolean);
  if (!hasHeaders) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#05254A').setFontColor('#FFFFFF');
  } else {
    const aliases = { timestamp: 'Date Received', name: 'Full Name', location: 'Care Location', drive: 'Drives' };
    const normalize = value => String(value).toLowerCase().replace(/[^a-z0-9]/g, '');
    if (current.some((value, index) => value && normalize(value) !== normalize(headers[index]) && normalize(value) !== normalize(aliases[headers[index]] || ''))) throw new Error('Unexpected CRM columns');
    sheet.getRange(1, 1, 1, headers.length).setValues([current.map((value, index) => value || headers[index])]);
  }
}

function sendNotification_(data, isCarer) {
  if (!CONFIG.NOTIFY_EMAILS || !CONFIG.NOTIFY_EMAILS.length) return;
  const subject = isCarer ? 'New AMK Care Service carer application' : 'New AMK Care Service care consultation request';
  const body = buildEmailBody_(data, isCarer);
  MailApp.sendEmail({ to: CONFIG.NOTIFY_EMAILS.join(','), subject, body, name: 'AMK Care Service Website' });
}

function buildEmailBody_(data, isCarer) {
  const lines = [
    isCarer ? 'New carer application from the AMK Care Service website.' : 'New care consultation request from the AMK Care Service website.',
    '',
    `Name: ${data.name}`,
    `Phone: ${data.phone}`,
    `Email: ${data.email}`,
    `Location: ${data.location}`
  ];

  if (isCarer) {
    lines.push(
      `Experience: ${data.experience}`,
      `Role interest: ${data.roleInterest}`,
      `Availability: ${data.availability}`,
      `Right to work: ${data.rightToWork}`,
      `DBS: ${data.dbs}`,
      `References: ${data.references}`,
      `Drives: ${data.drive}`
    );
  } else {
    lines.push(
      `Care type: ${data.careType}`,
      `When needed: ${data.whenNeeded}`,
      `Preferred contact: ${data.preferredContact}`
    );
  }

  lines.push('', 'Message:', data.message || 'No message provided.', '', `Page: ${data.pageUrl}`, `Company number: ${CONFIG.COMPANY_NUMBER}`);
  return lines.join('\n');
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** Optional manual test inside Apps Script editor. */
function testClientLead() {
  doPost({ parameter: {
    leadType: 'Care enquiry', name: 'Test Client', phone: '07852 888 932', email: 'test@example.com',
    location: 'London', preferredContact: 'Phone call', careType: 'Live-in care', whenNeeded: 'As soon as possible',
    message: 'Testing AMK Care Service client enquiry form.'
  }});
}

function testCarerLead() {
  doPost({ parameter: {
    leadType: 'Carer application', name: 'Test Carer', phone: '07123 456 789', email: 'carer@example.com',
    location: 'Kent', experience: 'Yes', roleInterest: 'Live-in Carer', availability: 'Full-time',
    rightToWork: 'Yes', dbs: 'Yes', references: 'Yes', drive: 'No',
    message: 'Testing AMK Care Service carer application form.'
  }});
}
