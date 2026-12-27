# AMK Care Service website

Static HTML, CSS and JavaScript website for AMK Care Service, published with GitHub Pages at [https://amkcare.co.uk](https://amkcare.co.uk).

## What this repository contains

- Public marketing pages for live-in care, home care services, pricing, coverage, contact and legal information
- Client care enquiry forms on the homepage and Contact page
- Join AMK Care page that sends applicants to the external portal at [https://careers.amkcare.co.uk](https://careers.amkcare.co.uk)
- Consent-gated Google Analytics 4 (`G-DZXGTRNBHY`), loaded only after a visitor accepts analytics cookies
- `sitemap.xml`, `robots.txt`, `site.webmanifest` and SEO metadata

There is no application server in this repository. GitHub Pages serves the files from the repository root.

## Enquiry handling

Care enquiry forms post to a Google Apps Script web app. The script writes each enquiry to a private Google Sheet CRM and emails authorised AMK Care staff.

- Browser form logic lives in `script.js`
- The Apps Script source lives in `google-apps-script.js` and is kept in this repository because `tests/enquiries.test.cjs` loads it directly
- The live web app URL is configured in `script.js` as `AMK_CONFIG.googleSheetEndpoint`

Carer applications are handled on the external careers portal, not by a form on this site.

## Local checks

From the repository root, with Node.js installed:

```bash
node tools/launch-check.mjs
node --test tests/enquiries.test.cjs
```

`tools/launch-check.mjs` checks HTML titles, descriptions, canonical URLs, duplicate IDs, image alt text, JSON-LD, local links, sitemap entries, the thank-you `noindex` tag and web manifest icons.

`tests/enquiries.test.cjs` exercises the Apps Script enquiry handler and the browser receipt check in `script.js`.

## Deployment

Push to `main`. GitHub Pages publishes the site to `amkcare.co.uk` using the `CNAME` file in the repository root.

After changing `script.js`, `styles.css` or `homepage-polish.css`, bump the matching `?v=` query string on every HTML page so returning visitors load the new files.
