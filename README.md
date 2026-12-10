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

Texts on the other pages (activities, board members, contact) are changed in
this repository.

## Hosting

Runs on web-1 (Hetzner) under Coolify as a Docker Compose resource built from
`main`: pushing to `main` deploys. Shared server notes are in
`../CLAUDE.md`; the server runbook (backups, restore) is in MatRevy's README
under "Drift".

- **Domain**: `haralds.folge.dk`, its own A record at Simply.com pointing
  to `188.245.30.36`. Leave the `*.folge.dk` wildcard pointing at Simply
  (`94.231.108.250`): it is what serves `dokumenter.folge.dk` and
  `famos.folge.dk`, which still live there. Mail for folge.dk stays at
  Simply; don't touch the MX records.
- In Coolify the domain must be written `https://haralds.folge.dk`; with
  `http://` Coolify serves plain HTTP and never asks for a certificate.
- **Coolify env vars**: `ADMIN_PASSWORD` (the site maintainer's) and
  `BESTYRELSE_PASSWORD` (the board's starting password, used until they set
  one on /admin).
- **Data**: `/srv/haralds/data` on the server (calendar, documents, PDFs,
  the board's password), mounted at `/data`. Never in git. Covered by the
  nightly restic backup of `/srv`.

### First deploy

1. On web-1: `mkdir -p /srv/haralds/data`, then copy in the data built by
   `scripts/import-simply.php` (`rsync -a data/ web-1:/srv/haralds/data/`).
2. Coolify: new Docker Compose resource from `carljarner/haralds-folge`
   (deploy key + webhook, as the other repos), domain
   `https://haralds.folge.dk` on the `web` service, the two env vars.
3. Check it on Coolify's generated URL, then point the DNS record.
   (Done 2026-12-10.)

Development details are in `CLAUDE.md`.
