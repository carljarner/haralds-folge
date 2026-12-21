# CLAUDE.md

Website for Studenterforeningen Haralds Følge (the student association at
the maths department, KU) at `haralds.folge.dk`. Moved from Simply.com's PHP
hosting to web-1 in December 2026 and rebuilt on MatRevy's design and code
(`../MatRevy`). The same container also serves the association's two
archives, `dokumenter.folge.dk` and `famos.folge.dk` (see "Archives").
README.md is for people; this file is the internals.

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
  trimmed copies of MatRevy's files. Only what Haralds uses is kept (delete
  a MatRevy leftover rather than carry it); what stays keeps MatRevy's
  names and structure, so a fix there can be copied over. Follow MatRevy's
  conventions in them
  (`'use strict'`, `// ── Section ──` headers, never `innerHTML`, every
  `:hover` inside `@media (hover: hover)`, 719px breakpoint, shared classes
  from MatRevy's CLAUDE.md "Design system"). A fix in the shared parts may
  apply to MatRevy too; nothing syncs them automatically.
- **Haralds' colours**: only the `:root` palette in `css/style.css` differs.
  The token names are MatRevy's, so `--accent-warm*` is the steel blue used
  for hover, focus and "chosen" (amber on MatRevy). Header = `#002d4a`, the
  navy of the Harald logo (`img/harald.png`, background made transparent).
- Site-only styles go in `css/pages.css` (prefix `hf-`, `admin-`); the MUH
  page has its own `css/muh.css` (prefix `muh-`).
- **A write succeeded only if the reply is JSON with `ok === true`**
  (`siteApi()` in site-utils.js does this for every write; login goes
  through `siteLoginRequest()` in site.js, which every page loads).
- Shared building blocks in site-utils.js, use them rather than a page's own
  copy: `sitePillBtn` (modal buttons), `siteOpenModalWithClose` /
  `siteOpenConfirm` (editor and "Slet …?" dialogs; add `site-actions-split`
  to `actions` for Slet/Gem in the corners), `siteEditField`, the
  `siteCreate*Field` pickers, `siteIcon` / `sitePencilIcon`, `toIsoDate`.

## Pages

| Page | Files | Notes |
|---|---|---|
| Forside | `index.html`, `js/forside.js`, `js/calendar.js`, `js/documents.js` | hero, newest vedtægter button, next 5 events (Kalender's `calListRow`; calendar.js only starts its page where `#cal-view` exists) |
| Støtte, Dækning, Studieaktiviteter, Bestyrelse, Kontakt | `<name>.html` | static text; collapsible cards use `.site-collapse` markup wired by `setupStaticCollapses()` in site.js |
| Kalender | `kalender.html`, `js/calendar.js`, `js/academic.js`, `css/calendar.css` | MatRevy's Kalender without Gantt/Revyugen; unlike MatRevy, the month grid draws a multi-day event as one bar across each week row (`renderMonthWeek`; a day's single-day chips take the first rows free in its own column, so a bar elsewhere in the week doesn't push them down) and fills its first/last week with the neighbouring months' days (greyed, with their events). Studieår card (bestyrelse, `academic.js`): Blokke and Ferier columns per studieår, newest first, past years folded; see "Data" |
| Generalforsamling | `generalforsamling.html`, `js/documents.js` | lists DOCUMENTS_DATA by section |
| Admin (bestyrelse) | `admin.html`, `js/admin.js`, `js/documents.js` | documents upload/edit/delete, board password |
| Kaffe | `kaffe.html` | hidden joke page from the old site, not in the nav; keep it |
| MUH (bestyrelse) | `muh.html`, `js/muh.js`, `css/muh.css` | read-only archive of the old m-u-h.dk, see "MUH archive" |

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
- `academic.json` `{periods:[{id, kind, block, title, start, end}]}`, the
  Studieår card: `kind` `blok` (block 1-4, title '') or `ferie` (block 0,
  title). Same read-apply-retry save (resource `academic`). A blok becomes
  tags beside Monday's day number (`calBlockWeekTags`: Blokuge 1-7,
  Oplæsning, Eksamen, Mellemuge, from the week holding `start`, stopping at
  `end`); a week where ferie covers the Monday and 4 of 5 weekdays gets no
  tag and the count carries on (Juleferie 2025 ends Thursday 1 January,
  so "all five days" would be wrong). A ferie is drawn as an all-day Studie
  event (`calHolidayEvents`), edited in the card. **Neither is in the
  .ics** (Carl's decision). Academic events before blok 2 2025/26 are still
  ordinary events in calendar.json, on purpose.
- `documents.json` `{documents:[{id, section, title, file, uploadedAt}]}`,
  sections `vedtaegter, referat, andet` (also `DOC_SECTIONS` in
  documents.js), newest first in a section. PDFs in `files/`, served at the
  old `/public/files/<file>` URLs. `document_file_re()` in lib.php is the
  only guard on upload paths: **never relax it**. Uploads must start with
  `%PDF-`, max 20 MB (php.ini allows 21M).
- `generated/`: `calendar-data.js` (`CALENDAR_DATA`), `academic-data.js`
  (`ACADEMIC_DATA`), `documents-data.js`
  (`DOCUMENTS_DATA`), `calendar.ics`, rebuilt by `regenerate()` after every
  save and at container start, written only when changed (site.js's stale
  banner compares Last-Modified). Apache aliases `/js/*-data.js` and
  `/calendar.ics` to them.
- `.ics`: timed events in real UTC (`Z`), all-day as `VALUE=DATE` with an
  exclusive DTEND, as MatRevy's (Google Calendar misreads floating times).
- Everything is under one `flock` (`.write.lock`) and written temp + rename.
- **Not in the nightly backup**: `--exclude /srv/haralds` in web-1's
  `/usr/local/bin/backup-srv` (Carl's decision 2026-12-10, for the whole
  project: haralds, dokumenter, famos, muh) until it's decided what to keep;
  the originals are on Simply and in `simply-export/`. No snapshot has ever
  held it. Once decided, drop the exclusion.

## MUH archive (/muh)

The old m-u-h.dk (WordPress + its own "M-U-H" plugin, offline since 2019),
imported once in December 2026 from the Simply export. It holds **personal
data** (the personsøger: 1399 people's addresses, phones, birthdays), so
unlike everything else on the site it is really protected, not just hidden:

- Data in `DATA_DIR/muh/`: `muh.json` (pages, quotes, rumors, questions,
  headings, posts, people, timetable, images, docs) and `files/` (`uploads/`,
  `profil/thumbnail|org/`, `plugin/`). No Apache alias points there.
- `muh.json` only comes from `api.php` `muh_read` (needs either password).
  Its reply carries a `fileToken`; pictures and PDFs come from
  `server/muh-file.php?f=<path>&t=<token>` (HMAC keyed by both passwords,
  valid to midnight UTC the day after tomorrow, so changing the board's
  password ends old tokens). `muh-file.php` confines itself to `files/`
  with `realpath` and serves only jpg/png/gif/pdf/zip/xlsx.
- `js/muh.js` draws the old menu as tabs, routes on the hash
  (`#/<tab>`, `#/side/<key>`), and rebuilds the old HTML from an allowlist
  (`muhSanitize`, never innerHTML). The old shortcodes are
  `<muh-embed data-kind=…>` in the data (heading, list, people, xmas,
  gallery, timetable). Page keys are the WordPress slug, or the whole path
  where a slug repeats (`mulekalender/xmas-2012/citater`).
- Built by `simply-export/review/tools/muh_build.py` (local only, with the
  export); the data is final, there is nothing to save or regenerate.
- Locally: copy `web-1:/srv/haralds/data/muh/` like the rest of the data.
- Not backed up, like the rest of `/srv/haralds` (see "Data").

## Archives (dokumenter.folge.dk, famos.folge.dk)

Moved from Simply in December 2026, files only (never in git), in the data
folder: `dokumenter/` and `famos/`. Apache picks the site by host name
(`server/apache-site.conf`; the first vhost, Haralds, is also the default).

- **dokumenter**: Apache serves the files; every folder request goes to
  `server/dokumenter.php` (put in `/var/www`, outside the web root, by the
  Dockerfile), a Danish folder page in Haralds' design that replaced the
  h5ai browser. Folder paths are the old h5ai URLs, so old links work. It
  confines itself to `DATA_DIR/dokumenter` with `realpath` and hides dot
  names, links and code files. Its CSS and fonts come from the Haralds site
  via the `/_haralds/` aliases. The old password-protected `Bestyrelsen/`
  folder was deliberately not moved (Carl's decision).
- **famos**: the FAMØS archive (to 2014), static and unchanged. Folders
  without `index.html` give 403, as on Simply.
- `server/apache-haralds.conf` turns PHP off under `/data` and refuses code
  files (`.php`, `.cgi`, `.pl`, ...) and dotfiles there: keep that, since
  the board is to upload to dokumenter from /admin later.
- Locally: `http://dokumenter.localhost:8742/`, `http://famos.localhost:8742/`
  (dev-router.php dispatches on the host name). Copy the folders from
  `web-1:/srv/haralds/data/` like the rest of the data.

## Server

- `server/apache-site.conf`: old Simply URLs 301 to the new ones
  (`/foreningen/x` → `/x`, `/x.php` → `/x`, `/api/calendar_ical` →
  `/calendar.ics`), clean URLs, the `/data` aliases. **`server/dev-router.php`
  mirrors it: keep the two in sync.**
- The Dockerfile moves `api.php`, `lib.php`, `regenerate.php`, `health.php`,
  `muh-file.php` to the web root; `lib.php`/`regenerate.php` are denied over HTTP.
- At start the container chowns `/data` to www-data and runs
  `regenerate.php` as www-data.

## Local development

```
rsync -a web-1:/srv/haralds/data/ ./data/
HARALDS_DATA_DIR=./data ADMIN_PASSWORD=admin-test-123 BESTYRELSE_PASSWORD=bestyrelse-test \
  php -S localhost:8742 server/dev-router.php
```
`data/` is gitignored. `simply-export/` (also gitignored) is the local copy
of the old Simply site; the import script that built the first data from it
was removed once the move was done (it is in git history).
