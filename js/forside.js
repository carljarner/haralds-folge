/* =========================================================
   Haralds Følge – Forside: the next few events from the calendar,
   drawn with Kalender's own list rows (calListRow and the event
   helpers in js/calendar.js, which index.html loads before this).
   ========================================================= */

'use strict';

const FORSIDE_UPCOMING_COUNT = 5;

function renderUpcoming(container) {
  const today = todayIso();
  const events = getSortedEvents()
    .filter(ev => calEventEndDate(ev) >= today)
    .slice(0, FORSIDE_UPCOMING_COUNT);
  container.textContent = '';
  if (events.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'site-muted';
    empty.textContent = 'Ingen kommende begivenheder i kalenderen lige nu.';
    container.appendChild(empty);
    return;
  }
  const href = sitePageUrl({ href: 'kalender' });
  for (const ev of events) {
    const row = calListRow(ev, { href });
    row.classList.add('hf-upcoming-row');
    container.appendChild(row);
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const upcoming = document.getElementById('hf-upcoming');
  if (upcoming) renderUpcoming(upcoming);
});
