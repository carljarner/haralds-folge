/* =========================================================
   Haralds Følge – Kalender's Studieår card (kalender.html,
   bestyrelse only). The board sets each blok's start and end and
   adds ferier; js/calendar.js draws a blok's weeks as tags beside
   Monday's day number (calBlockWeekTags) and a ferie as an all-day
   event (calHolidayEvents). Saved to academic.json with
   saveAcademic (calendar.js), the same read-apply-retry as the
   events. Neither is in the .ics feed (server/lib.php build_ics).
   Haralds' own page code, not a MatRevy copy.

   DOM is built via createElement/textContent only, no innerHTML.
   ========================================================= */

'use strict';

const ACADEMIC_PERIOD_GONE = 'Den er slettet af en anden i mellemtiden.';

// ── Helpers ──────────────────────────────────────────────────
// A studieår runs August to July, so blok 3 and 4 (February, April)
// belong to the year that started the August before.
function academicYearStart(iso) {
  const d = parseIsoDate(iso);
  return d.getMonth() >= 7 ? d.getFullYear() : d.getFullYear() - 1;
}

function academicYearLabel(startYear) {
  return `${startYear}/${String(startYear + 1).slice(2)}`;
}

function academicRangeLabel(p) {
  return `${formatDaDate(p.start)} til ${formatDaDate(p.end)}`;
}

function academicSortByStart(list) {
  return list.slice().sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
}

// ── Card ─────────────────────────────────────────────────────
function renderAcademicCard() {
  const card = document.getElementById('cal-academic');
  if (!card) return;
  card.hidden = !siteHasLevel('bestyrelse');
  if (card.hidden) return;
  card.textContent = '';

  const head = document.createElement('div');
  head.className = 'card-head';
  const h2 = document.createElement('h2');
  h2.textContent = 'Studieår';
  head.appendChild(h2);
  card.appendChild(head);

  const hint = document.createElement('p');
  hint.className = 'site-hint';
  hint.textContent = 'Blokkenes uger vises som mærker ved mandagen i kalenderen (Blokuge 1-7, Oplæsning, Eksamen, Mellemuge), og ferierne som begivenheder. En uge, hvor ferien dækker mandagen og mindst fire af de fem hverdage, springes over, og tællingen fortsætter ugen efter. Ingen af dem kommer med i abonnementet.';
  card.appendChild(hint);

  const periods = academicSortByStart(calAcademicPeriods());

  // Blokke | Ferier as two columns (stacked on a phone, calendar.css):
  // the headings with their "+" buttons once, then one section per
  // studieår, newest first.
  const colHeads = document.createElement('div');
  colHeads.className = 'cal-academic-cols';
  colHeads.append(
    academicSectionHead('Blokke', 'Ny blok', () => openBlockEditor(null)),
    academicSectionHead('Ferier', 'Ny ferie', () => openHolidayEditor(null)));
  card.appendChild(colHeads);

  const years = [...new Set(periods.map(p => academicYearStart(p.start)))].sort((a, b) => b - a);
  if (years.length === 0) card.appendChild(academicEmpty('Ingen blokke eller ferier endnu.'));
  const thisYear = academicYearStart(todayIso());
  for (const year of years) {
    const inYear = periods.filter(p => academicYearStart(p.start) === year);
    // Past studieår start folded; this one, later ones and the newest
    // (when this year has nothing yet) start open.
    if (!academicOpenYears.has(year)) {
      academicOpenYears.set(year, year >= thisYear || year === years[0]);
    }
    card.appendChild(academicYearSection(year, inYear));
  }
}

// Whether each studieår's section is open, kept across re-renders (a save
// redraws the card) for as long as the page is open.
const academicOpenYears = new Map();

// The shared .site-collapse markup (style.css), toggled here rather than
// by site.js's setupStaticCollapses, so the state survives a redraw.
function academicYearSection(year, periods) {
  const section = document.createElement('div');
  section.className = 'cal-academic-year';

  const heading = document.createElement('h3');
  heading.className = 'site-collapse-heading';
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'site-collapse';
  const chevron = document.createElement('span');
  chevron.className = 'site-chevron';
  chevron.setAttribute('aria-hidden', 'true');
  chevron.textContent = '▾';
  const title = document.createElement('span');
  title.className = 'site-collapse-title';
  title.textContent = `Studieår ${academicYearLabel(year)}`;
  toggle.append(chevron, title);
  heading.appendChild(toggle);
  section.appendChild(heading);

  const body = document.createElement('div');
  body.className = 'site-collapse-body cal-academic-cols';
  body.append(
    academicColumn('Blokke', periods.filter(p => p.kind === 'blok'),
      blok => academicRow(`Blok ${blok.block}`, academicRangeLabel(blok), 'Rediger blok', () => openBlockEditor(blok))),
    academicColumn('Ferier', periods.filter(p => p.kind === 'ferie'),
      ferie => academicRow(ferie.title, academicRangeLabel(ferie), 'Rediger ferie', () => openHolidayEditor(ferie))));
  section.appendChild(body);

  const apply = () => {
    const open = academicOpenYears.get(year);
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    body.hidden = !open;
  };
  toggle.addEventListener('click', () => {
    academicOpenYears.set(year, !academicOpenYears.get(year));
    apply();
  });
  apply();
  return section;
}

// One column of a studieår. Its label only shows on a phone, where the
// columns stack under one pair of headings.
function academicColumn(label, periods, makeRow) {
  const col = document.createElement('div');
  col.className = 'cal-academic-list';
  const colLabel = document.createElement('div');
  colLabel.className = 'cal-academic-col-label';
  colLabel.textContent = label;
  col.appendChild(colLabel);
  if (periods.length === 0) {
    const none = academicEmpty('Ingen.');
    none.classList.add('cal-academic-none');
    col.appendChild(none);
  }
  for (const period of periods) col.appendChild(makeRow(period));
  return col;
}

function academicSectionHead(title, addLabel, onAdd) {
  const head = document.createElement('div');
  head.className = 'cal-academic-head';
  const h3 = document.createElement('h3');
  h3.textContent = title;
  head.appendChild(h3);
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'btn-small';
  add.textContent = `+ ${addLabel}`;
  add.addEventListener('click', onAdd);
  head.appendChild(add);
  return head;
}

function academicEmpty(text) {
  const p = document.createElement('p');
  p.className = 'site-muted';
  p.textContent = text;
  return p;
}

function academicRow(title, dates, editLabel, onEdit) {
  const row = document.createElement('div');
  row.className = 'cal-academic-row';
  const name = document.createElement('span');
  name.className = 'cal-academic-name';
  name.textContent = title;
  const when = document.createElement('span');
  when.className = 'cal-academic-dates';
  when.textContent = dates;
  const edit = document.createElement('button');
  edit.type = 'button';
  edit.className = 'site-icon-btn';
  edit.setAttribute('aria-label', editLabel);
  edit.appendChild(sitePencilIcon());
  edit.addEventListener('click', onEdit);
  row.append(name, when, edit);
  return row;
}

// ── Editors ──────────────────────────────────────────────────
// Start and Slut, kept in order the way the event editor does it: moving
// the start keeps the length, and the end never falls before the start.
function academicDateRow(form, startIso, endIso) {
  const startInput = siteCreateDateField(startIso);
  const endInput = siteCreateDateField(endIso);
  let spanDays = calDaysBetweenIso(startIso, endIso);
  startInput.addEventListener('change', () => {
    if (startInput.value) endInput.value = calAddDaysIso(startInput.value, spanDays);
  });
  endInput.addEventListener('change', () => {
    if (endInput.value && endInput.value < startInput.value) endInput.value = startInput.value;
    spanDays = calDaysBetweenIso(startInput.value, endInput.value);
  });
  const row = document.createElement('div');
  row.className = 'edit-field-row';
  row.appendChild(siteEditField('Start', startInput));
  row.appendChild(siteEditField('Slut', endInput));
  form.appendChild(row);
  return { startInput, endInput };
}

// The shared end of both editors: Slet (for an existing period) and Gem,
// each saving one change to the live list.
function academicEditorActions({ existing, actions, error, close, build, deleteText }) {
  actions.classList.add('site-actions-split');
  if (existing) {
    const del = sitePillBtn('Slet', 'site-btn-danger');
    del.addEventListener('click', () => {
      siteOpenConfirm({
        text: deleteText,
        sub: 'Dette kan ikke fortrydes.',
        async onConfirm() {
          const result = await saveAcademic(live => live.filter(p => p.id !== existing.id));
          if (result.ok) close();
          return result;
        },
      });
    });
    actions.appendChild(del);
  }
  const save = sitePillBtn('Gem', 'site-btn-success');
  save.addEventListener('click', async () => {
    const item = build();
    if (typeof item === 'string') { error.textContent = item; return; }
    save.disabled = true;
    error.textContent = '';
    const result = await saveAcademic((live) => {
      if (!existing) return live.concat([item]);
      if (!live.some(p => p.id === existing.id)) return ACADEMIC_PERIOD_GONE;
      return live.map(p => (p.id === existing.id ? item : p));
    });
    save.disabled = false;
    if (result.ok) close();
    else error.textContent = result.message;
  });
  actions.appendChild(save);
}

// A new blok follows the latest one: the next blok number, from the Monday
// after it ends, ten weeks long.
function academicNextBlockDefaults() {
  const blocks = academicSortByStart(calAcademicPeriods().filter(p => p.kind === 'blok'));
  const last = blocks[blocks.length - 1];
  const start = last ? calMondayIso(calAddDaysIso(last.end, 7)) : calMondayIso(todayIso());
  return {
    block: last ? (last.block % 4) + 1 : 1,
    start,
    end: calAddDaysIso(start, 10 * 7 - 1),
  };
}

function openBlockEditor(existing) {
  const { form, error, actions, close } = siteOpenModalWithClose(existing ? 'Rediger blok' : 'Ny blok');
  const initial = existing || academicNextBlockDefaults();

  const blockField = siteCreateDropdownField(
    [1, 2, 3, 4].map(n => ({ value: n, label: `Blok ${n}` })), initial.block);
  form.appendChild(siteEditField('Blok', blockField));
  const { startInput, endInput } = academicDateRow(form, initial.start, initial.end);

  academicEditorActions({
    existing, actions, error, close,
    deleteText: existing ? `Slet blok ${existing.block} (${academicYearLabel(academicYearStart(existing.start))})?` : '',
    build() {
      if (!startInput.value || !endInput.value) return 'Udfyld både start og slut.';
      return {
        id: existing ? existing.id : Date.now().toString(36),
        kind: 'blok', block: blockField.value, title: '',
        start: startInput.value, end: endInput.value,
      };
    },
  });
}

// Also opened from a ferie's detail modal and the list view
// (calEditEvent in calendar.js).
function openHolidayEditor(existing) {
  const { form, error, actions, close } = siteOpenModalWithClose(existing ? 'Rediger ferie' : 'Ny ferie');

  const titleInput = document.createElement('input');
  titleInput.type = 'text';
  titleInput.value = existing ? existing.title : '';
  titleInput.placeholder = 'Fx Juleferie';
  form.appendChild(siteEditField('Titel', titleInput));
  const startIso = existing ? existing.start : todayIso();
  const { startInput, endInput } = academicDateRow(form, startIso, existing ? existing.end : startIso);

  academicEditorActions({
    existing, actions, error, close,
    deleteText: existing ? `Slet "${existing.title}"?` : '',
    build() {
      const title = titleInput.value.trim();
      if (!title || !startInput.value || !endInput.value) return 'Udfyld titel, start og slut.';
      return {
        id: existing ? existing.id : Date.now().toString(36),
        kind: 'ferie', block: 0, title,
        start: startInput.value, end: endInput.value,
      };
    },
  });

  titleInput.focus();
}

// ── Init ─────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', renderAcademicCard);
