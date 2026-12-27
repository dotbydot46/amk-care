// AMK Care V23 - launch-ready forms, CRM connection and confirmed UK coverage
// Multi-page launch behaviour: navigation, client enquiries, carer applications, CRM readiness, cookie consent and optional consent-based analytics.
const AMK_CONFIG = {
  email: 'help@amkcare.co.uk',
  phoneHref: '07852888932',
  whatsappNumber: '447852888932',
  googleSheetEndpoint: 'https://script.google.com/macros/s/AKfycbxS_ZrLWw6P4Pq-Sl1HbAnuYFOpB5XKHTlyquW7fblWcXYqoJZIJTdm3yEVU3XlOKOy/exec', // Connected Google Apps Script Web App URL.
  gaMeasurementId: 'G-DZXGTRNBHY', // Loads only after analytics consent.
  companyNumber: '15313263'
};

function encodeParams(params) {
  return Object.keys(params)
    .filter((key) => params[key] !== undefined && params[key] !== null)
    .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(params[key])}`)
    .join('&');
}

function getFormPayload(form) {
  const data = new FormData(form);
  const payload = {
    status: 'New',
    leadType: String(data.get('leadType') || form.dataset.amkForm || 'Care enquiry').trim(),
    name: String(data.get('name') || '').trim(),
    phone: String(data.get('phone') || '').trim(),
    email: String(data.get('email') || '').trim(),
    location: String(data.get('location') || '').trim(),
    preferredContact: String(data.get('preferredContact') || '').trim(),
    careType: String(data.get('careType') || '').trim(),
    whenNeeded: String(data.get('whenNeeded') || '').trim(),
    experience: String(data.get('experience') || '').trim(),
    roleInterest: String(data.get('roleInterest') || '').trim(),
    availability: String(data.get('availability') || '').trim(),
    rightToWork: String(data.get('rightToWork') || '').trim(),
    dbs: String(data.get('dbs') || '').trim(),
    references: String(data.get('references') || '').trim(),
    drive: String(data.get('drive') || '').trim(),
    consent: data.get('consent') ? 'Yes' : 'No',
    message: String(data.get('message') || '').trim(),
    source: 'website-form',
    pageUrl: window.location.href,
    utmSource: new URLSearchParams(window.location.search).get('utm_source') || '',
    utmCampaign: new URLSearchParams(window.location.search).get('utm_campaign') || ''
  };
  return payload;
}

function buildLeadMessage(payload) {
  const isCarer = payload.leadType.toLowerCase().includes('carer');
  const lines = [
    isCarer ? 'New AMK Care Service carer application' : 'New AMK Care Service free consultation request',
    '',
    `Lead type: ${payload.leadType}`,
    `Name: ${payload.name}`,
    `Phone: ${payload.phone}`,
    `Email: ${payload.email}`,
    `Location: ${payload.location}`
  ];
  if (isCarer) {
    lines.push(
      `Experience: ${payload.experience}`,
      `Role interest: ${payload.roleInterest}`,
      `Availability: ${payload.availability}`,
      `Right to work: ${payload.rightToWork}`,
      `DBS: ${payload.dbs}`,
      `References: ${payload.references}`,
      `Drives: ${payload.drive}`
    );
  } else {
    lines.push(
      `Type of care: ${payload.careType}`,
      `When needed: ${payload.whenNeeded}`,
      `Preferred contact: ${payload.preferredContact}`
    );
  }
  lines.push('', 'Message:', payload.message || 'No message provided.', '', `Page: ${payload.pageUrl}`, `Company number: ${AMK_CONFIG.companyNumber}`);
  return lines.join('\n');
}

async function saveLeadToSheet(payload) {
  if (!AMK_CONFIG.googleSheetEndpoint || !AMK_CONFIG.googleSheetEndpoint.startsWith('http')) return { ok: false };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25000);
  try { const response = await fetch(AMK_CONFIG.googleSheetEndpoint, {
    method: 'POST',
    mode: 'cors',
    credentials: 'omit',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
    body: encodeParams(payload),
    signal: controller.signal
  });
    if (!response.ok) return { ok: false };
    const receipt = await response.json();
    return receipt.ok === true && receipt.requestId === payload.requestId
      ? { ok: true, requestId: receipt.requestId }
      : { ok: false, code: receipt.code };
  } catch { return { ok: false }; } finally { clearTimeout(timeout); }
}

function openEmail(payload) {
  const subject = payload.leadType.toLowerCase().includes('carer') ? 'AMK Care Service carer application' : 'AMK Care Service free consultation request';
  window.location.href = `mailto:${AMK_CONFIG.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(buildLeadMessage(payload))}`;
}

function openWhatsApp(payload) {
  window.open(`https://wa.me/${AMK_CONFIG.whatsappNumber}?text=${encodeURIComponent(buildLeadMessage(payload))}`, '_blank', 'noopener');
}

// A new consent version asks visitors again now that analytics is actually enabled.
let cookieConsent = null;
try { cookieConsent = localStorage.getItem('amk_cookie_consent_v2'); } catch { /* Browsing and forms still work without storage. */ }
function rememberConsent(value) {
  cookieConsent = value;
  try { localStorage.setItem('amk_cookie_consent_v2', value); } catch { /* Keep the choice for this page. */ }
}
function trackEvent(eventName, params = {}) {
  if (cookieConsent === 'accepted' && window.gtag) window.gtag('event', eventName, params);
}
function loadAnalyticsIfConsented() {
  if (!AMK_CONFIG.gaMeasurementId || cookieConsent !== 'accepted') return;
  window[`ga-disable-${AMK_CONFIG.gaMeasurementId}`] = false;
  if (document.querySelector('script[data-amk-ga4]')) {
    window.gtag('consent', 'update', { analytics_storage: 'granted' });
    return;
  }
  window.dataLayer = window.dataLayer || [];
  window.gtag = function(){ window.dataLayer.push(arguments); };
  window.gtag('consent', 'default', {
    analytics_storage: 'granted', ad_storage: 'denied',
    ad_user_data: 'denied', ad_personalization: 'denied'
  });
  window.gtag('js', new Date());
  let referrer = '';
  try { const url = new URL(document.referrer); referrer = url.origin + url.pathname; } catch { /* No referrer. */ }
  window.gtag('config', AMK_CONFIG.gaMeasurementId, {
    page_location: window.location.origin + window.location.pathname,
    page_referrer: referrer,
    allow_google_signals: false,
    allow_ad_personalization_signals: false
  });
  const ga = document.createElement('script');
  ga.async = true;
  ga.src = `https://www.googletagmanager.com/gtag/js?id=${AMK_CONFIG.gaMeasurementId}`;
  ga.setAttribute('data-amk-ga4', 'true');
  document.head.appendChild(ga);
}
loadAnalyticsIfConsented();

// Reliable navigation for same-page anchors, including Home on GitHub Pages and production domain.
document.querySelectorAll('a[href*="#"]').forEach((anchor) => {
  anchor.addEventListener('click', (event) => {
    const href = anchor.getAttribute('href');
    if (!href || href === '#') return;
    const url = new URL(href, window.location.href);
    if (url.pathname.replace(/\/index\.html$/, '/') !== window.location.pathname.replace(/\/index\.html$/, '/')) return;
    const targetId = url.hash;
    if (!targetId) return;
    if (targetId === '#top' || targetId === '#home') {
      event.preventDefault();
      window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      history.replaceState(null, '', window.location.pathname);
      return;
    }
    const target = document.querySelector(targetId);
    if (!target) return;
    event.preventDefault();
    target.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    if (targetId === '#main') { target.setAttribute('tabindex', '-1'); target.focus({ preventScroll: true }); }
    history.replaceState(null, '', targetId);
  });
});

function setActiveNavLink() {
  const currentFile = (window.location.pathname.split('/').pop() || 'index.html').replace(/\/$/, 'index.html');
  document.querySelectorAll('.nav__menu a[href]').forEach((link) => {
    const href = link.getAttribute('href');
    if (!href || href.startsWith('http') || href.startsWith('tel:') || href.startsWith('mailto:')) return;
    const linkFile = (href.split('#')[0] || 'index.html');
    if (linkFile === currentFile || (currentFile === '' && linkFile === 'index.html')) {
      link.setAttribute('aria-current', 'page');
    }
  });
}
setActiveNavLink();

const toggle = document.querySelector('.nav-toggle');
const menu = document.querySelector('#nav-menu');
if (toggle && menu) {
  toggle.addEventListener('click', () => {
    const isOpen = menu.classList.toggle('is-open');
    toggle.setAttribute('aria-expanded', String(isOpen));
  });
  function closeMenu() { menu.classList.remove('is-open'); toggle.setAttribute('aria-expanded', 'false'); }
  menu.querySelectorAll('a').forEach((link) => link.addEventListener('click', closeMenu));
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && menu.classList.contains('is-open')) { closeMenu(); toggle.focus(); } });
}

document.querySelectorAll('a[href^="tel:"]').forEach((link) => link.addEventListener('click', () => trackEvent('click_call')));
document.querySelectorAll('a[href^="mailto:"]').forEach((link) => link.addEventListener('click', () => trackEvent('click_email')));
document.querySelectorAll('a[href*="wa.me"]').forEach((link) => link.addEventListener('click', () => trackEvent('click_whatsapp')));

const yearEl = document.querySelector('#year');
if (yearEl) yearEl.textContent = new Date().getFullYear();

const revealEls = document.querySelectorAll('.reveal');
if ('IntersectionObserver' in window) {
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add('is-visible');
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: 0.12 });
  revealEls.forEach((el) => observer.observe(el));
} else { revealEls.forEach((el) => el.classList.add('is-visible')); }

async function submitAMKForm(form, method) {
  if (form.getAttribute('aria-busy') === 'true') return;
  if (!form.checkValidity()) { form.reportValidity(); return; }
  const payload = getFormPayload(form);
  const note = form.querySelector('.form-note[role="status"]') || document.querySelector('#form-note');
  if (method === 'whatsapp') {
    openWhatsApp(payload);
    if (note) note.textContent = 'Review your message in WhatsApp and press Send to complete your enquiry.';
    trackEvent('whatsapp_form_open', { form_type: 'care' });
    return;
  }
  const state = enquiryForms.get(form);
  if (!state) return;
  if (state.honeypot.value) {
    if (note) note.textContent = 'Please call or WhatsApp our team to discuss your enquiry.';
    return;
  }
  const fingerprint = JSON.stringify(payload);
  if (state.fingerprint !== fingerprint) {
    state.requestId = crypto.randomUUID();
    state.fingerprint = fingerprint;
  }
  Object.assign(payload, { schemaVersion: '2', requestId: state.requestId, startedAt: state.startedAt, website: state.honeypot.value });

  const buttons = [...form.querySelectorAll('button')];
  form.setAttribute('aria-busy', 'true');
  buttons.forEach((button) => { button.disabled = true; });
  if (note) note.textContent = 'Sending your enquiry. Please keep this page open...';
  const receipt = await saveLeadToSheet(payload);
  form.removeAttribute('aria-busy');
  buttons.forEach((button) => { button.disabled = false; });

  trackEvent('enquiry_submit_attempt', {
    lead_source: method,
    form_type: payload.leadType.toLowerCase().includes('carer') ? 'carer' : 'care'
  });

  if (receipt.ok) {
    trackEvent('generate_lead', { form_type: 'care', method: 'website_form' });
    try { sessionStorage.setItem('amk-enquiry-receipt', receipt.requestId); } catch {}
    if (note) note.textContent = 'Your enquiry has been saved. Opening your confirmation...';
    window.location.href = 'thank-you.html';
    return;
  }

  trackEvent('enquiry_submit_error', { form_type: 'care' });
  if (note) note.textContent = receipt.code === 'rate_limited'
    ? 'Several enquiries have been sent with this phone number. Please wait 15 minutes, or call or WhatsApp 07852 888 932.'
    : receipt.code === 'invalid' || receipt.code === 'consent_required'
      ? 'Please check your contact details and consent, then try again. Your details are still here.'
      : 'We could not confirm that your enquiry was saved. Your details are still here. Retry, or call or WhatsApp 07852 888 932. If it was saved, retrying the same enquiry will not create a duplicate.';
}

const enquiryForms = new WeakMap();
document.querySelectorAll('form[data-amk-form], form#care-enquiry-form, form#carer-application-form').forEach((form) => {
  const trap = document.createElement('label');
  trap.className = 'sr-only';
  trap.setAttribute('aria-hidden', 'true');
  trap.textContent = 'Leave this field empty';
  const honeypot = document.createElement('input');
  honeypot.name = 'website';
  honeypot.type = 'text';
  honeypot.tabIndex = -1;
  honeypot.autocomplete = 'off';
  trap.appendChild(honeypot);
  form.appendChild(trap);
  enquiryForms.set(form, { startedAt: Date.now(), honeypot, requestId: null, fingerprint: null, formStarted: false });
  const markFormStart = () => {
    const state = enquiryForms.get(form);
    if (!state || state.formStarted) return;
    state.formStarted = true;
    trackEvent('form_start', { form_type: form.dataset.amkForm === 'carer' ? 'carer' : 'care' });
  };
  form.addEventListener('focusin', markFormStart);
  form.addEventListener('input', markFormStart);
  form.querySelectorAll('[name="name"]').forEach(input => { input.maxLength = 120; });
  form.querySelectorAll('[name="phone"]').forEach(input => { input.maxLength = 30; });
  form.querySelectorAll('[name="email"]').forEach(input => { input.maxLength = 254; });
  form.querySelectorAll('[name="message"]').forEach(input => { input.maxLength = 3000; });
  const preferred = form.querySelector('[name="preferredContact"]');
  const email = form.querySelector('[name="email"]');
  if (preferred && email) {
    const updateEmailRequirement = () => {
      email.required = preferred.value === 'Email';
      email.setAttribute('aria-required', String(email.required));
    };
    preferred.addEventListener('change', updateEmailRequirement);
    updateEmailRequirement();
  }
  form.addEventListener('submit', (event) => { event.preventDefault(); submitAMKForm(form, 'email'); });
  form.querySelectorAll('[data-whatsapp-submit], #whatsapp-enquiry').forEach((btn) => {
    btn.addEventListener('click', () => submitAMKForm(form, 'whatsapp'));
  });
});

const receiptElement = document.querySelector('#enquiry-reference');
if (receiptElement) {
  try {
    const reference = sessionStorage.getItem('amk-enquiry-receipt');
    if (/^[a-f0-9-]{36}$/i.test(reference || '')) {
      receiptElement.textContent = `Your enquiry has been saved. Reference: ${reference}`;
    }
  } catch {}
}

const cookieBanner = document.querySelector('#cookie-banner');
const acceptCookies = document.querySelector('#accept-cookies');
const rejectCookies = document.querySelector('#reject-cookies');
if (cookieBanner && !cookieConsent) cookieBanner.hidden = false;
let cookieTrigger = null;
function closeCookieBanner() {
  if (cookieBanner) cookieBanner.hidden = true;
  cookieTrigger?.focus();
}
document.querySelectorAll('[data-cookie-settings]').forEach((button) => button.addEventListener('click', () => {
  cookieTrigger = button;
  if (cookieBanner) { cookieBanner.hidden = false; acceptCookies?.focus(); }
}));
const enquiryForm = document.querySelector('.contact-form');
if (enquiryForm && 'IntersectionObserver' in window) {
  const formObserver = new IntersectionObserver((entries) => {
    document.body.classList.toggle('form-in-view', entries.some((entry) => entry.isIntersecting));
  }, { threshold: 0.08, rootMargin: '0px 0px -12% 0px' });
  formObserver.observe(enquiryForm);
}
if (acceptCookies) acceptCookies.addEventListener('click', () => { rememberConsent('accepted'); closeCookieBanner(); loadAnalyticsIfConsented(); });
if (rejectCookies) rejectCookies.addEventListener('click', () => {
  rememberConsent('essential');
  window[`ga-disable-${AMK_CONFIG.gaMeasurementId}`] = true;
  if (window.gtag) window.gtag('consent', 'update', { analytics_storage: 'denied' });
  document.cookie.split(';').forEach((cookie) => {
    const name = cookie.split('=')[0].trim();
    if (!/^_ga(?:_|$)/.test(name)) return;
    ['', window.location.hostname, '.' + window.location.hostname].forEach((domain) => {
      document.cookie = `${name}=; Max-Age=0; path=/${domain ? '; domain=' + domain : ''}`;
    });
  });
  closeCookieBanner();
});
