# Haralds Følge

Website for Studenterforeningen Haralds Følge at
[haralds.folge.dk](https://haralds.folge.dk): about the association, support
and deficit cover for events, student activities at Mat, the general
assembly with bylaws and minutes, the board, contact details, and a shared
calendar with a subscribe link.

## For the board

Log in with the board's password ("Log ind", top right). Then you can:

- **Kalender**: add events with "+ Ny begivenhed", or click an event and
  "Rediger". Anyone can subscribe to the calendar with the "Abonner" link.
- **Admin**: upload PDFs (minutes, bylaws, other documents), rename, move or
  delete them, and change the board's password. Changing it logs everyone else
  out; they log in again with the new one.
- **MUH**: a read-only archive of the old m-u-h.dk (the maths students'
  unofficial site, 2002-2019): its pages, quotes, gossip, Spørgekassen,
  julekalendere, rusmapper, pictures and the personsøger. The personsøger
  holds names, addresses and birthdays, so the page is only for the board and
  its content isn't to be passed on.

Texts on the other pages (activities, board members, contact) are changed in
this repository.

## Hosting

Runs on web-1 (Hetzner) under Coolify as a Docker Compose resource built from
`main`: pushing to `main` deploys. Shared server notes are in
`../CLAUDE.md`; the server runbook (backups, restore) is in MatRevy's README
under "Drift".

- **Domains**: `haralds.folge.dk`, `dokumenter.folge.dk` (the
  association's file archive) and `famos.folge.dk` (the old FAMØS archive)
  are all served by this one resource. Each has its own A record at
  Simply.com pointing to `188.245.30.36`. Leave the `*.folge.dk` wildcard
  pointing at Simply (`94.231.108.250`) for whatever is still there. Mail
  for folge.dk stays at Simply; don't touch the MX records.
- In Coolify the `web` service's domains are
  `https://haralds.folge.dk,https://dokumenter.folge.dk,https://famos.folge.dk`.
  Write them with `https://`; with `http://` Coolify serves plain HTTP and
  never asks for a certificate.
- **Coolify env vars**: `ADMIN_PASSWORD` (the site maintainer's) and
  `BESTYRELSE_PASSWORD` (the board's starting password, used until they set
  one on /admin).
- **Data**: `/srv/haralds/data` on the server (calendar, documents, PDFs,
  the board's password, the two archives in `dokumenter/` and
  `famos/`, and the MUH archive in `muh/`), mounted at `/data`. Never in git. Covered by the
  **Not backed up for now**: the whole `/srv/haralds` is left out of the
  nightly restic backup of `/srv` until it's decided what to keep (the
  originals are still on Simply). Calendar edits, uploaded PDFs and the
  board's password have no backup meanwhile.

### Setting it up again

The site moved here from Simply.com on 2026-12-10. To rebuild it on a new
server:

1. Restore `/srv/haralds/data` from the restic backup (MatRevy's README,
   "Drift").
2. Coolify: new Docker Compose resource from `carljarner/haralds-folge`
   (deploy key + webhook, as the other repos), the three domains above on
   the `web` service, the two env vars.
3. Check it on Coolify's generated URL, then point the DNS records.

Development details are in `CLAUDE.md`.
