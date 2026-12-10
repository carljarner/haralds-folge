/* =========================================================
   Haralds Følge – Kalender (kalender.html)
   Ported from MatRevy's js/calendar.js (without its Gantt and
   Revyugen cards). Month grid + list view over CALENDAR_DATA
   (js/calendar-data.js, generated from calendar.json); the board
   adds/edits/deletes events, saved with siteSaveListResource
   ('calendar' resource in server/api.php). Multi-day events are
   bars across the week rows of the month grid.
   Forside loads this file too, for the helpers and calListRow
   (js/forside.js); the page itself only starts where #cal-view
   exists.

   DOM is built via createElement/textContent only, no innerHTML.
   ========================================================= */

'use strict';

// ── Categories ───────────────────────────────────────────────
// Data stores the ASCII key; label + color class live here.
// Mirrors calendar_categories() in server/lib.php and css/calendar.css.
const CAL_CATEGORIES = {
  studie:     { label: 'Studie' },
  socialt:    { label: 'Socialt' },
  fagligt:    { label: 'Fagligt' },
  foreningen: { label: 'Foreningen' },
  andet:      { label: 'Andet' },
};

function calCategoryClass(category) {
  return CAL_CATEGORIES[category] ? `cal-cat-${category}` : 'cal-cat-andet';
}

function calCategoryLabel(category) {
  return CAL_CATEGORIES[category] ? CAL_CATEGORIES[category].label : 'Andet';
}

// ── Data ─────────────────────────────────────────────────────
// After a save, the list the server accepted, so this tab shows its own
// change without reloading CALENDAR_DATA.
let calendarOverride = null;

function getEffectiveEvents() {
  return calendarOverride || CALENDAR_DATA;
}

function getSortedEvents() {
  return getEffectiveEvents().slice().sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    return (a.start || '') < (b.start || '') ? -1 : (a.start || '') > (b.start || '') ? 1 : 0;
  });
}

// Multi-day events store endDate >= date; a single-day event has endDate === date.
function calEventEndDate(ev) {
  return (ev.endDate && ev.endDate >= ev.date) ? ev.endDate : ev.date;
}

// Whole-day difference between two ISO dates (endIso - startIso).
function calDaysBetweenIso(startIso, endIso) {
  return Math.round((parseIsoDate(endIso) - parseIsoDate(startIso)) / 86400000);
}

// Adds (possibly negative) whole days to an ISO date.
function calAddDaysIso(iso, days) {
  const d = parseIsoDate(iso);
  return toIsoDate(new Date(d.getFullYear(), d.getMonth(), d.getDate() + days));
}

// ── View state ───────────────────────────────────────────────
const CAL_VIEW_KEY = 'haralds-cal-view';

const calState = { view: 'month', year: 0, month: 0 }; // month: 0-11

function initCalState() {
  let view = null;
  try { view = localStorage.getItem(CAL_VIEW_KEY); } catch (e) { /* ignore */ }
  if (view !== 'month' && view !== 'list') {
    // Same breakpoint as the site-wide mobile nav (see CLAUDE.md) — a
    // portrait phone defaults to list view, landscape keeps the grid.
    view = window.matchMedia('(max-width: 719px)').matches ? 'list' : 'month';
  }
  calState.view = view;
  const now = new Date();
  calState.year = now.getFullYear();
  calState.month = now.getMonth();
}

function setCalView(view) {
  calState.view = view;
  try { localStorage.setItem(CAL_VIEW_KEY, view); } catch (e) { /* ignore */ }
  renderCalendar();
}

function shiftMonth(delta) {
  const d = new Date(calState.year, calState.month + delta, 1);
  calState.year = d.getFullYear();
  calState.month = d.getMonth();
  renderCalendar();
}

// ── Rendering ────────────────────────────────────────────────
function renderCalendar() {
  const monthBtn = document.getElementById('cal-view-month');
  const listBtn = document.getElementById('cal-view-list');
  const monthNav = document.getElementById('cal-month-nav');
  const adminSlot = document.getElementById('cal-admin');
  const view = document.getElementById('cal-view');
  if (!view) return;

  monthBtn.classList.toggle('active', calState.view === 'month');
  listBtn.classList.toggle('active', calState.view === 'list');
  monthNav.style.display = calState.view === 'month' ? 'flex' : 'none';

  adminSlot.textContent = '';
  if (siteHasLevel('bestyrelse')) {
    const addBtn = document.createElement('button');
    addBtn.className = 'btn-small';
    addBtn.appendChild(document.createTextNode('+ '));
    // Separate span (not one textContent string) so calendar.css's mobile
    // block can hide just the label and shrink the button to "+".
    const addLabel = document.createElement('span');
    addLabel.className = 'cal-admin-btn-label';
    addLabel.textContent = 'Ny begivenhed';
    addBtn.appendChild(addLabel);
    addBtn.setAttribute('aria-label', 'Ny begivenhed');
    addBtn.addEventListener('click', () => openEventEditor(null));
    adminSlot.appendChild(addBtn);
  }

  view.textContent = '';
  if (calState.view === 'month') renderMonthView(view);
  else renderListView(view);
}

function renderMonthView(container) {
  document.getElementById('cal-month-label').textContent =
    `${DA_MONTHS[calState.month]} ${calState.year}`;

  const firstOffset = (new Date(calState.year, calState.month, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(calState.year, calState.month + 1, 0).getDate();
  const monthStart = toIsoDate(new Date(calState.year, calState.month, 1));
  const monthEnd = toIsoDate(new Date(calState.year, calState.month, daysInMonth));

  // One pass over the events touching this month: single-day events by
  // date (chips in their day), multi-day ones as spans (bars).
  const byDate = new Map();
  const spans = [];
  for (const ev of getSortedEvents()) {
    const end = calEventEndDate(ev);
    if (end < monthStart || ev.date > monthEnd) continue;
    if (end !== ev.date) { spans.push(ev); continue; }
    if (!byDate.has(ev.date)) byDate.set(ev.date, []);
    byDate.get(ev.date).push(ev);
  }

  const wrap = document.createElement('div');
  wrap.className = 'cal-grid-wrap';
  const grid = document.createElement('div');
  grid.className = 'cal-grid';

  // Both lengths are always in the DOM; calendar.css swaps which is visible
  // by screen width (≤719px, the site-wide mobile breakpoint) rather than
  // a JS resize listener — spelled out ("mandag") whenever there's room,
  // abbreviated on narrow screens where the grid columns are tight.
  const weekdays = document.createElement('div');
  weekdays.className = 'cal-weekdays';
  for (let i = 0; i < DA_WEEKDAYS_SHORT.length; i++) {
    const cell = document.createElement('div');
    cell.className = 'cal-weekday';
    const full = document.createElement('span');
    full.className = 'cal-weekday-full';
    full.textContent = DA_WEEKDAYS_LONG[i];
    const short = document.createElement('span');
    short.className = 'cal-weekday-short';
    short.textContent = DA_WEEKDAYS_SHORT[i];
    cell.appendChild(full);
    cell.appendChild(short);
    weekdays.appendChild(cell);
  }
  grid.appendChild(weekdays);

  const weeks = Math.ceil((firstOffset + daysInMonth) / 7);
  for (let w = 0; w < weeks; w++) {
    // The ISO date in each column, '' for the blank days outside the month.
    const days = [];
    for (let c = 0; c < 7; c++) {
      const dayNum = w * 7 + c - firstOffset + 1;
      days.push(dayNum >= 1 && dayNum <= daysInMonth
        ? toIsoDate(new Date(calState.year, calState.month, dayNum)) : '');
    }
    grid.appendChild(renderMonthWeek(days, spans, byDate));
  }

  wrap.appendChild(grid);
  container.appendChild(wrap);
}

// One week row of the month grid, its own 7-column CSS grid: row 1 holds
// the day numbers, then one row ("lane") per stacked bar, then each day's
// single-day chips. The day cells span every row and draw the borders, so
// a bar runs unbroken across the days it covers (cut at the month's edge,
// and squared off where it carries on into the week before or after).
function renderMonthWeek(days, spans, byDate) {
  const inMonth = days.filter(Boolean);
  const first = inMonth[0];
  const last = inMonth[inMonth.length - 1];

  const bars = [];
  for (const ev of spans) {
    const end = calEventEndDate(ev);
    if (end < first || ev.date > last) continue;
    const from = ev.date > first ? ev.date : first;
    const to = end < last ? end : last;
    bars.push({
      ev,
      col: days.indexOf(from),
      span: calDaysBetweenIso(from, to) + 1,
      before: ev.date < from,
      after: end > to,
    });
  }
  // Greedy lanes: earliest bar first (the longer one when two start on the
  // same day), each into the top lane that is free by its first column.
  bars.sort((a, b) => a.col - b.col || b.span - a.span);
  const laneFreeFrom = [];
  for (const bar of bars) {
    let lane = laneFreeFrom.findIndex(free => free <= bar.col);
    if (lane === -1) { lane = laneFreeFrom.length; laneFreeFrom.push(0); }
    laneFreeFrom[lane] = bar.col + bar.span;
    bar.lane = lane;
  }
  const lanes = laneFreeFrom.length;

  const week = document.createElement('div');
  week.className = 'cal-week';
  week.style.gridTemplateRows = ['auto'].concat(Array(lanes).fill('auto'), ['1fr']).join(' ');
  const today = todayIso();

  days.forEach((iso, c) => {
    const cell = document.createElement('div');
    cell.className = 'cal-day' + (iso ? '' : ' cal-day-blank');
    cell.style.gridColumn = String(c + 1);
    week.appendChild(cell);
  });

  days.forEach((iso, c) => {
    if (!iso) return;
    const head = document.createElement('div');
    head.className = 'cal-day-head' + (iso === today ? ' cal-today' : '');
    head.style.gridColumn = String(c + 1);
    head.style.gridRow = '1';
    const num = document.createElement('span');
    num.className = 'cal-day-num';
    num.textContent = parseIsoDate(iso).getDate();
    head.appendChild(num);
    week.appendChild(head);
  });

  for (const bar of bars) {
    // The start time only where the event starts, not on its later weeks.
    const chip = calChip(bar.ev, !bar.before);
    chip.classList.add('cal-bar');
    if (bar.before) chip.classList.add('cal-bar-before');
    if (bar.after) chip.classList.add('cal-bar-after');
    chip.style.gridColumn = `${bar.col + 1} / span ${bar.span}`;
    chip.style.gridRow = String(bar.lane + 2);
    week.appendChild(chip);
  }

  days.forEach((iso, c) => {
    const events = iso ? byDate.get(iso) : null;
    if (!events) return;
    const stack = document.createElement('div');
    stack.className = 'cal-day-events';
    stack.style.gridColumn = String(c + 1);
    stack.style.gridRow = String(lanes + 2);
    for (const ev of events) stack.appendChild(calChip(ev, true));
    week.appendChild(stack);
  });

  return week;
}

function calChip(ev, withTime) {
  const chip = document.createElement('button');
  chip.type = 'button';
  chip.className = `cal-chip ${calCategoryClass(ev.category)}`;
  chip.title = ev.title;
  // Time and title are separate spans (not one textContent string) so
  // calendar.css's mobile block can hide just the time and let the
  // title use the full chip width.
  if (withTime && ev.start) {
    const timeSpan = document.createElement('span');
    timeSpan.className = 'cal-chip-time';
    timeSpan.textContent = ev.start + ' ';
    chip.appendChild(timeSpan);
  }
  chip.appendChild(document.createTextNode(ev.title));
  chip.addEventListener('click', () => openEventDetail(ev));
  return chip;
}

function renderListView(container) {
  const today = todayIso();
  // Keep multi-day events that started before today but haven't ended yet.
  const upcoming = getSortedEvents().filter(ev => calEventEndDate(ev) >= today);
  const isAdmin = siteHasLevel('bestyrelse');

  if (upcoming.length === 0) {
    const empty = document.createElement('p');
    empty.textContent = 'Ingen kommende begivenheder.';
    container.appendChild(empty);
    return;
  }

  let currentMonthKey = '';
  for (const ev of upcoming) {
    const d = parseIsoDate(ev.date);
    const monthKey = `${d.getFullYear()}-${d.getMonth()}`;
    if (monthKey !== currentMonthKey) {
      currentMonthKey = monthKey;
      const heading = document.createElement('div');
      heading.className = 'cal-list-month';
      heading.textContent = `${DA_MONTHS[d.getMonth()]} ${d.getFullYear()}`;
      container.appendChild(heading);
    }

    container.appendChild(calListRow(ev, { onEdit: isAdmin ? () => openEventEditor(ev) : null }));
  }
}

// One event as a list row: dot, date and time, then title and note.
// `href` makes the row a link (Forside's upcoming list); `onEdit` adds the
// pencil button (Kalender's list view for the board).
function calListRow(ev, { href = '', onEdit = null } = {}) {
  const row = document.createElement(href ? 'a' : 'div');
  row.className = 'cal-list-row';
  if (href) row.href = href;

  const meta = document.createElement('span');
  meta.className = 'cal-list-meta';

  const dot = document.createElement('span');
  dot.className = `cal-dot ${calCategoryClass(ev.category)}`;
  meta.appendChild(dot);

  const date = document.createElement('span');
  date.className = 'cal-list-date';
  date.textContent = calDateLabelShort(ev);
  meta.appendChild(date);

  const time = document.createElement('span');
  time.className = 'cal-list-time';
  time.textContent = calTimeRange(ev);
  meta.appendChild(time);

  row.appendChild(meta);

  const content = document.createElement('span');
  content.className = 'cal-list-content';

  if (onEdit) {
    const actionsWrap = document.createElement('span');
    actionsWrap.className = 'cal-list-actions';
    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'site-icon-btn cal-list-edit-btn';
    editBtn.setAttribute('aria-label', 'Rediger begivenhed');
    editBtn.appendChild(sitePencilIcon());
    editBtn.addEventListener('click', onEdit);
    actionsWrap.appendChild(editBtn);
    content.appendChild(actionsWrap);
  }

  const title = document.createElement('span');
  title.className = 'cal-list-title';
  title.textContent = ev.title;
  content.appendChild(title);

  if (ev.location || ev.note) {
    const note = document.createElement('span');
    note.className = 'cal-list-note';
    note.textContent = ev.location && ev.note
      ? `${ev.location}: ${ev.note}`
      : (ev.location || ev.note);
    content.appendChild(note);
  }

  row.appendChild(content);
  return row;
}

function calTimeRange(ev) {
  if (!ev.start) return '';
  return ev.end ? `${ev.start}-${ev.end}` : ev.start;
}

function calDateLabelShort(ev) {
  const end = calEventEndDate(ev);
  return end === ev.date ? formatDaDateShort(ev.date) : `${formatDaDateShort(ev.date)}-${formatDaDateShort(end)}`;
}

function calDateLabelLong(ev) {
  const end = calEventEndDate(ev);
  return end === ev.date ? formatDaDate(ev.date) : `${formatDaDate(ev.date)} til ${formatDaDate(end)}`;
}

// ── Read-only detail modal (chip click) ──────────────────────
function openEventDetail(ev) {
  const { form, actions, close } = siteOpenModalWithClose(ev.title);

  const rows = [
    ['Dato', calDateLabelLong(ev)],
    ['Tid', calTimeRange(ev) || 'Hele dagen'],
    ['Sted', ev.location || ''],
    ['Kategori', calCategoryLabel(ev.category)],
  ];
  if (ev.note) rows.push(['Note', ev.note]);
  for (const [label, value] of rows) {
    const row = document.createElement('div');
    row.className = 'cal-detail-row';
    const l = document.createElement('span');
    l.className = 'cal-detail-label';
    l.textContent = label + ':';
    row.appendChild(l);
    const v = document.createElement('span');
    v.textContent = value;
    row.appendChild(v);
    form.appendChild(row);
  }

  if (siteHasLevel('bestyrelse')) {
    const editBtn = sitePillBtn('Rediger');
    editBtn.addEventListener('click', () => { close(); openEventEditor(ev); });
    actions.appendChild(editBtn);
  }
}

// ── Saving ───────────────────────────────────────────────────
// `update(liveEvents)` applies one change to the live list (see
// siteSaveListResource), so a save never drops events others added since
// this page loaded.
async function saveEvents(update) {
  const result = await siteSaveListResource('calendar', 'events', update);
  if (result.ok) {
    calendarOverride = result.list;
    renderCalendar();
  }
  return result;
}

const CAL_EVENT_GONE = 'Begivenheden er slettet af en anden i mellemtiden.';

// ── Category field (custom dropdown popup) ────────────────────
// Date/time fields use the shared siteCreateDateField/siteCreateTimeField
// (site-utils.js) directly; only the category field is Kalender's own,
// because it shows each category's coloured dot.
function openCalCategoryPicker(anchor, currentKey, onSelect) {
  const pop = document.createElement('div');
  pop.className = 'site-field-pop site-dd-pop';

  for (const [key, def] of Object.entries(CAL_CATEGORIES)) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'site-list-row cal-cp-row';
    if (key === currentKey) row.classList.add('site-list-selected');
    const dot = document.createElement('span');
    dot.className = `cal-dot ${calCategoryClass(key)}`;
    row.appendChild(dot);
    row.appendChild(document.createTextNode(def.label));
    row.addEventListener('click', () => { close(); onSelect(key); });
    pop.appendChild(row);
  }

  const close = siteOpenFieldPopup(anchor, pop);
}

function calCreateCategoryField(initialKey) {
  const { btn, text } = siteFieldButton();
  const left = document.createElement('span');
  left.className = 'site-field-left';
  const dot = document.createElement('span');
  btn.insertBefore(left, text);
  left.append(dot, text);

  let _value = initialKey;
  function render() {
    dot.className = `cal-dot ${calCategoryClass(_value)}`;
    text.textContent = calCategoryLabel(_value);
  }
  Object.defineProperty(btn, 'value', {
    get() { return _value; },
    set(v) { _value = v; render(); },
  });
  render();

  btn.addEventListener('click', () => {
    siteToggleFieldPopup(btn, () => {
      openCalCategoryPicker(btn, _value, (key) => {
        _value = key;
        render();
        btn.dispatchEvent(new Event('change'));
      });
    });
  });
  return btn;
}

// ── Editor modal ─────────────────────────────────────────────
function openEventEditor(existing) {
  const { form, error, actions, close } = siteOpenModalWithClose(existing ? 'Rediger begivenhed' : 'Ny begivenhed');
  actions.classList.add('site-actions-split');

  const titleInput = document.createElement('input');
  titleInput.type = 'text';
  titleInput.value = existing ? existing.title : '';
  form.appendChild(siteEditField('Titel', titleInput));

  // A new event defaults to today, or the 1st of the viewed month when
  // browsing another month than the current one.
  const now = new Date();
  const viewingCurrent = calState.year === now.getFullYear() && calState.month === now.getMonth();
  const dateInput = siteCreateDateField(existing ? existing.date
    : (viewingCurrent || calState.view === 'list') ? todayIso()
    : toIsoDate(new Date(calState.year, calState.month, 1)));
  const endDateInput = siteCreateDateField(existing ? calEventEndDate(existing) : dateInput.value);

  // Keep the start/end gap constant when the start date changes (0 days for
  // a single-day event stays single-day; a 2-day span stays 2 days), while
  // never letting the end date fall before the start date.
  let dateSpanDays = calDaysBetweenIso(dateInput.value, endDateInput.value);
  dateInput.addEventListener('change', () => {
    if (!dateInput.value) return;
    endDateInput.value = calAddDaysIso(dateInput.value, dateSpanDays);
  });
  endDateInput.addEventListener('change', () => {
    if (endDateInput.value && endDateInput.value < dateInput.value) {
      endDateInput.value = dateInput.value;
    }
    dateSpanDays = calDaysBetweenIso(dateInput.value, endDateInput.value);
  });

  const dateRow = document.createElement('div');
  dateRow.className = 'edit-field-row';
  dateRow.appendChild(siteEditField('Dato', dateInput));
  dateRow.appendChild(siteEditField('Slutdato', endDateInput));
  form.appendChild(dateRow);

  const timeRow = document.createElement('div');
  timeRow.className = 'edit-field-row';
  const startInput = siteCreateTimeField(existing ? existing.start || '' : '');
  timeRow.appendChild(siteEditField('Start', startInput));
  const endInput = siteCreateTimeField(existing ? existing.end || '' : '');
  timeRow.appendChild(siteEditField('Slut', endInput));
  form.appendChild(timeRow);

  const locationInput = document.createElement('input');
  locationInput.type = 'text';
  locationInput.value = existing ? existing.location || '' : '';

  const catField = calCreateCategoryField(existing && CAL_CATEGORIES[existing.category] ? existing.category : 'andet');

  const catRow = document.createElement('div');
  catRow.className = 'edit-field-row';
  catRow.appendChild(siteEditField('Sted', locationInput));
  catRow.appendChild(siteEditField('Kategori', catField));
  form.appendChild(catRow);

  const noteArea = document.createElement('textarea');
  noteArea.value = existing ? existing.note || '' : '';
  form.appendChild(siteEditField('Note', noteArea));

  const save = sitePillBtn('Gem', 'site-btn-success');

  if (existing) {
    const del = sitePillBtn('Slet', 'site-btn-danger');
    del.addEventListener('click', () => openDeleteConfirm(existing, close));
    actions.appendChild(del);
  }
  actions.appendChild(save);

  save.addEventListener('click', async () => {
    const title = titleInput.value.trim();
    const date = dateInput.value;
    if (!title || !date) {
      error.textContent = 'Udfyld både titel og dato.';
      return;
    }
    const endDate = endDateInput.value && endDateInput.value >= date ? endDateInput.value : date;
    const item = {
      id: existing ? existing.id : Date.now().toString(36),
      date,
      endDate,
      start: startInput.value || '',
      end: endInput.value || '',
      title,
      category: catField.value,
      location: locationInput.value.trim(),
      note: noteArea.value.trim(),
    };
    save.disabled = true;
    error.textContent = '';
    const result = await saveEvents((live) => {
      if (!existing) return live.concat([item]);
      if (!live.some(ev => ev.id === existing.id)) return CAL_EVENT_GONE;
      return live.map(ev => (ev.id === existing.id ? item : ev));
    });
    save.disabled = false;
    if (result.ok) close();
    else error.textContent = result.message;
  });

  titleInput.focus();
}

// Opens on top of the still-open editor, so `onDeleted` (the editor's own
// close) only runs once the delete actually succeeds.
function openDeleteConfirm(ev, onDeleted) {
  siteOpenConfirm({
    text: `Slet "${ev.title}"?`,
    sub: 'Dette kan ikke fortrydes.',
    async onConfirm() {
      const result = await saveEvents((live) => live.filter(e => e.id !== ev.id));
      if (result.ok) onDeleted();
      return result;
    },
  });
}

// ── Colour legend (static, rendered once) ─────────────────────
function renderLegend() {
  const legend = document.getElementById('cal-legend');
  if (!legend) return;
  legend.textContent = '';
  for (const [key, def] of Object.entries(CAL_CATEGORIES)) {
    const item = document.createElement('span');
    item.className = 'cal-legend-item';
    const dot = document.createElement('span');
    dot.className = `cal-dot ${calCategoryClass(key)}`;
    item.appendChild(dot);
    item.appendChild(document.createTextNode(def.label));
    legend.appendChild(item);
  }
}


// ── Calendar-subscribe (.ics) ─────────────────────────────────
// Static file rebuilt by server/lib.php after every save and served by
// Apache. Built from the page's own origin, so a test deploy offers its own.
const CALENDAR_FEED_URL = `${location.origin}/calendar.ics`;

function openSubscribeModal() {
  const { form, actions } = siteOpenModalWithClose('Abonner på kalenderen');

  const info = document.createElement('p');
  info.textContent = 'Tilføj linket herunder som et kalenderabonnement, så følger din kalender-app automatisk med i alle begivenheder: Google Kalender ("Fra URL"), Apple Kalender ("Nyt kalenderabonnement") eller Outlook ("Abonner fra internettet").';
  form.appendChild(info);

  const urlInput = document.createElement('input');
  urlInput.type = 'text';
  urlInput.value = CALENDAR_FEED_URL;
  urlInput.readOnly = true;
  form.appendChild(siteEditField('', urlInput));

  const copyBtn = sitePillBtn('Kopier link');
  copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(CALENDAR_FEED_URL);
      copyBtn.textContent = 'Kopieret!';
      setTimeout(() => { copyBtn.textContent = 'Kopier link'; }, 1500);
    } catch (e) {
      urlInput.select();
    }
  });
  actions.appendChild(copyBtn);
}

// ── Init ─────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  if (!document.getElementById('cal-view')) return; // Forside: helpers only
  initCalState();
  document.getElementById('cal-view-month').addEventListener('click', () => setCalView('month'));
  document.getElementById('cal-view-list').addEventListener('click', () => setCalView('list'));
  document.getElementById('cal-prev').addEventListener('click', () => shiftMonth(-1));
  document.getElementById('cal-next').addEventListener('click', () => shiftMonth(1));
  document.getElementById('cal-subscribe').addEventListener('click', openSubscribeModal);
  renderLegend();
  renderCalendar();
});
