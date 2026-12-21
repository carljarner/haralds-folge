---
name: verify
description: How to run and verify the Haralds Følge site locally (serve + headless-browser drive).
---

# Verifying Haralds Følge changes

No build step and no test suite: serve the site and drive it in a browser.
Console errors and `pageerror` events are the main signal.

## Serve

```bash
# from the repo root, in the background; data/ is a local copy (CLAUDE.md)
HARALDS_DATA_DIR=./data ADMIN_PASSWORD=admin-test-123 BESTYRELSE_PASSWORD=bestyrelse-test \
  php -S localhost:8742 server/dev-router.php
```

The router mirrors Apache: clean URLs, old-site redirects, `/api.php`, the
`/data` aliases (`/js/calendar-data.js`, `/js/academic-data.js`,
`/js/documents-data.js`,
`/calendar.ics`, `/public/files/*.pdf`), and the archives at
`http://dokumenter.localhost:8742/` and `http://famos.localhost:8742/`.
Saves write to `./data`, so copy it first if the test changes things, and
restore it after. `php -S` ignores `server/php.ini`: to upload a PDF over
2 MB, add `-d upload_max_filesize=21M -d post_max_size=22M`.

## Drive (headless)

```js
const pw = require('/Users/carljarner/.npm/_npx/361ceb562f3b3235/node_modules/playwright');
// desktop: { viewport: { width: 1280, height: 900 } }; phone: { ...pw.devices['iPhone SE'] }
```

- Log in without the modal:
  `localStorage.setItem('haralds-auth', JSON.stringify({level:'bestyrelse', password:'bestyrelse-test'}))`
  then reload.
- Kalender remembers Måned/Liste in localStorage (`haralds-cal-view`): click
  `#cal-view-month` before looking for `.cal-chip`s.
- Ten wrong passwords lock the client out for 10 minutes; delete
  `data/.throttle/` to reset.
- Check every page on desktop and phone, the calendar editor (add, edit,
  delete), the Studieår card (a blok's tags on Mondays, a ferie week
  skipped), `/calendar.ics`, the admin upload (a non-PDF must be refused) and
  the password change (another browser with the old password gets logged out).
