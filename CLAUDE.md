# CLAUDE.md

Website for Studenterforeningen Haralds Følge (the student association at
the maths department, KU) at `haralds.folge.dk`. Moved from Simply.com's PHP
hosting to web-1 in December 2026 and rebuilt on MatRevy's design and code
(`../MatRevy`). README.md is for people; this file is the internals.

## Stack

- Plain HTML/CSS/JS, no framework or build step. One PHP file,
  `server/api.php` (+ `server/lib.php`), is every write. One container
  (`php:8.3-apache`, `server/Dockerfile`), Docker Compose on Coolify.
- No test suite: check changes in a headless browser (`/verify` skill).
- Plans go in the gitignored `plans/` (`plans/migration.md` = the move).
- Commit messages: `<Område>: <hvad der er ændret>` in Danish, like MatRevy.

## Rules

- **All UI text is Danish.** No em/en dashes in anything the site shows
  (the shared rule in `../CLAUDE.md`).
- **Ported from MatRevy, kept close to it on purpose**: `css/style.css`,
  `css/calendar.css`, `js/site.js`, `js/site-utils.js`, `js/calendar.js` are
  trimmed copies of MatRevy's files. Follow MatRevy's conventions in them
  (`'use strict'`, `// ── Section ──` headers, never `innerHTML`, every
  `:hover` inside `@media (hover: hover)`, 719px breakpoint, shared classes
  from MatRevy's CLAUDE.md "Design system"). A fix in the shared parts may
  apply to MatRevy too; nothing syncs them automatically.
- **Haralds' colours**: only the `:root` palette in `css/style.css` differs.
  The token names are MatRevy's, so `--accent-warm*` is the steel blue used
  for hover, focus and "chosen" (amber on MatRevy). Header = `#002d4a`, the
  navy of the Harald logo (`img/harald.png`, background made transparent).
- Site-only styles go in `css/pages.css` (prefix `hf-`, `admin-`).
- **A write succeeded only if the reply is JSON with `ok === true`**
  (`siteApi()` in site-utils.js does this for every call).

## Pages

| Page | Files | Notes |
|---|---|---|
| Forside | `index.html`, `js/forside.js`, `js/documents.js` | hero, newest vedtægter button, next 5 events |
| Støtte, Dækning, Studieaktiviteter, Bestyrelse, Kontakt | `<name>.html` | static text; collapsible cards use `.site-collapse` markup wired by `setupStaticCollapses()` in site.js |
| Kalender | `kalender.html`, `js/calendar.js`, `css/calendar.css` | MatRevy's Kalender without Gantt/Revyugen |
| Generalforsamling | `generalforsamling.html`, `js/documents.js` | lists DOCUMENTS_DATA by section |
| Admin (bestyrelse) | `admin.html`, `js/admin.js` | documents upload/edit/delete, board password |
| Kaffe | `kaffe.html` | hidden joke page from the old site, not in the nav; keep it |

Nav: `SITE_PAGES` in `js/site.js` is the only registry (`href` page or `url`
link, `level`, optional `group`; the Foreningen group keeps registry order and
links to dokumenter.folge.dk). Unregistered pages are public.

## Access

- Levels **public / bestyrelse / admin**; two shared passwords, deliberately
  not per-user accounts. `ADMIN_PASSWORD` (Carl) only from Coolify; the
  board's password is set on /admin (`passwords.json`), with
  `BESTYRELSE_PASSWORD` from Coolify as the fallback. Bestyrelse and admin can
  do the same things; admin is the way back in.
- Login stores `{level, password}` in `localStorage['haralds-auth']`; writes
  resend the password. `siteRecheckLogin()` re-checks once per browser
  session, so a changed password logs everyone else out with a message.
- Changing the password needs the current one again; the server refuses one
  equal to ADMIN_PASSWORD (it would log the board in as admin).
- 10 wrong passwords per 10 minutes per client address → 429
  (`.throttle/` in the data folder; the address is the last
  X-Forwarded-For entry, which Traefik appends).

## Data (`/srv/haralds/data` on web-1 → `/data`, never in git)

- `calendar.json` `{events:[{id, date, endDate, start, end, title, category,
  location, note}]}`. date/endDate `YYYY-MM-DD` (endDate >= date), start/end
  `HH:MM` or `''` (no start = all day). Categories `studie, socialt, fagligt,
  foreningen, andet`: the same list is in `calendar.js` (CAL_CATEGORIES),
  `server/lib.php` (calendar_categories) and `css/calendar.css`.
  Saved by **read-apply-retry** (`siteSaveListResource`: `resource_read`
  → change one event → `save` with `baseSha`, a 409 re-reads), so a tab open
  all day never drops others' events.
- `documents.json` `{documents:[{id, section, title, file, uploadedAt}]}`,
  sections `vedtaegter, referat, andet` (also `DOC_SECTIONS` in
  documents.js), newest first in a section. PDFs in `files/`, served at the
  old `/public/files/<file>` URLs. `document_file_re()` in lib.php is the
  only guard on upload paths: **never relax it**. Uploads must start with
  `%PDF-`, max 20 MB (php.ini allows 21M).
- `generated/`: `calendar-data.js` (`CALENDAR_DATA`), `documents-data.js`
  (`DOCUMENTS_DATA`), `calendar.ics`, rebuilt by `regenerate()` after every
  save and at container start, written only when changed (site.js's stale
  banner compares Last-Modified). Apache aliases `/js/*-data.js` and
  `/calendar.ics` to them.
- `.ics`: timed events in real UTC (`Z`), all-day as `VALUE=DATE` with an
  exclusive DTEND, as MatRevy's (Google Calendar misreads floating times).
- Everything is under one `flock` (`.write.lock`) and written temp + rename.

## Server

- `server/apache-site.conf`: old Simply URLs 301 to the new ones
  (`/foreningen/x` → `/x`, `/x.php` → `/x`, `/api/calendar_ical` →
  `/calendar.ics`), clean URLs, the `/data` aliases. **`server/dev-router.php`
  mirrors it: keep the two in sync.**
- The Dockerfile moves `api.php`, `lib.php`, `regenerate.php`, `health.php`
  to the web root; `lib.php`/`regenerate.php` are denied over HTTP.
- At start the container chowns `/data` to www-data and runs
  `regenerate.php` as www-data.

## Local development

```
rsync -a web-1:/srv/haralds/data/ ./data/
HARALDS_DATA_DIR=./data ADMIN_PASSWORD=admin-test-123 BESTYRELSE_PASSWORD=bestyrelse-test \
  php -S localhost:8742 server/dev-router.php
```
Before the first deploy there is no server data: build it from the copy of the
old site with `php scripts/import-simply.php simply-export/haralds data`
(converts `calendar.csv`, copies the PDFs; refuses to overwrite without
`--force`). `data/` and `simply-export/` are gitignored.
