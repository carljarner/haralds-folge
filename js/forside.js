/* =========================================================
   Haralds Følge – Forside: the next few events from the calendar
   (CALENDAR_DATA, js/calendar-data.js), drawn like Kalender's list
   view (calendar.css's .cal-list-* classes).
   ========================================================= */

'use strict';

const FORSIDE_UPCOMING_COUNT = 5;

function forsideEventEnd(ev) {
  return ev.endDate && ev.endDate >= ev.date ? ev.endDate : ev.date;
}

function renderUpcoming(container) {
  const today = todayIso();
  const events = (typeof CALENDAR_DATA !== 'undefined' ? CALENDAR_DATA : [])
    .filter(ev => forsideEventEnd(ev) >= today)
    .sort((a, b) => (a.date + (a.start || '')).localeCompare(b.date + (b.start || '')))
    .slice(0, FORSIDE_UPCOMING_COUNT);
  container.textContent = '';
  if (events.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'site-muted';
    empty.textContent = 'Ingen kommende begivenheder i kalenderen lige nu.';
    container.appendChild(empty);
    return;
  }
  for (const ev of events) {
    const row = document.createElement('a');
    row.className = 'cal-list-row hf-upcoming-row';
    row.href = '/kalender';

    const meta = document.createElement('span');
    meta.className = 'cal-list-meta';
    const dot = document.createElement('span');
    dot.className = `cal-dot cal-cat-${ev.category || 'andet'}`;
    meta.appendChild(dot);
    const date = document.createElement('span');
    date.className = 'cal-list-date';
    const end = forsideEventEnd(ev);
    date.textContent = end === ev.date ? formatDaDateShort(ev.date) : `${formatDaDateShort(ev.date)}-${formatDaDateShort(end)}`;
    meta.appendChild(date);
    const time = document.createElement('span');
    time.className = 'cal-list-time';
    time.textContent = ev.start ? (ev.end ? `${ev.start}-${ev.end}` : ev.start) : '';
    meta.appendChild(time);
    row.appendChild(meta);

    const content = document.createElement('span');
    content.className = 'cal-list-content';
    const title = document.createElement('span');
    title.className = 'cal-list-title';
    title.textContent = ev.title;
    content.appendChild(title);
    if (ev.location || ev.note) {
      const note = document.createElement('span');
      note.className = 'cal-list-note';
      note.textContent = ev.location && ev.note ? `${ev.location}: ${ev.note}` : (ev.location || ev.note);
      content.appendChild(note);
    }
    row.appendChild(content);
    container.appendChild(row);
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const upcoming = document.getElementById('hf-upcoming');
  if (upcoming) renderUpcoming(upcoming);
});
