/* =========================================================
   Haralds Følge – Shared helpers for the data-driven pages
   (Forside, Kalender, Generalforsamling, Admin). Copied from
   MatRevy's js/site-utils.js and trimmed to what this site uses.

   Loaded AFTER site.js (uses SITE_API_ENDPOINT/getSiteAuth).

   Rendering rule for the pages using these helpers: build DOM
   via createElement/textContent only, never innerHTML, so no
   HTML escaping is ever needed.
   ========================================================= */

'use strict';

// ── Danish dates ─────────────────────────────────────────────
const DA_MONTHS = ['januar', 'februar', 'marts', 'april', 'maj', 'juni',
  'juli', 'august', 'september', 'oktober', 'november', 'december'];
// Monday-first (Danish convention); convert JS getDay() with (d + 6) % 7.
const DA_WEEKDAYS_SHORT = ['man', 'tir', 'ons', 'tor', 'fre', 'lør', 'søn'];
const DA_WEEKDAYS_LONG = ['mandag', 'tirsdag', 'onsdag', 'torsdag', 'fredag', 'lørdag', 'søndag'];

// Always construct from parts — new Date('YYYY-MM-DD') parses as UTC
// midnight and can shift a day in local time.
function parseIsoDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

// A local Date as 'YYYY-MM-DD' (the inverse of parseIsoDate).
function toIsoDate(d) {
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function formatDaDate(iso) {
  const d = parseIsoDate(iso);
  return `${d.getDate()}. ${DA_MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

function formatDaDateShort(iso) {
  const d = parseIsoDate(iso);
  return `${DA_WEEKDAYS_SHORT[(d.getDay() + 6) % 7]} ${d.getDate()}. ${DA_MONTHS[d.getMonth()]}`;
}

function todayIso() {
  return toIsoDate(new Date());
}

// 'YYYY-MM-DDTHH:MM(:SS)' -> "10. december 2026 kl. 14:30". The time is
// read off the string, never via `new Date(isoString)`, for the same
// UTC-shift reason as parseIsoDate.
function formatDaDateTime(iso) {
  const [datePart, timePart = ''] = iso.split('T');
  return `${formatDaDate(datePart)} kl. ${timePart.slice(0, 5)}`;
}

// ── Toast (brief bottom-of-page confirmation) ─────────────────
let siteToastEl = null;
let siteToastTimer = null;

function siteShowToast(message) {
  if (siteToastTimer) clearTimeout(siteToastTimer);
  if (!siteToastEl) {
    siteToastEl = document.createElement('div');
    siteToastEl.className = 'site-toast';
    document.body.appendChild(siteToastEl);
  }
  siteToastEl.textContent = message;
  // Force a reflow so re-triggering the class while already visible
  // still restarts the transition instead of being a no-op.
  siteToastEl.classList.remove('site-toast-visible');
  void siteToastEl.offsetWidth;
  siteToastEl.classList.add('site-toast-visible');
  siteToastTimer = setTimeout(() => {
    siteToastEl.classList.remove('site-toast-visible');
  }, 3500);
}

// ── API calls ────────────────────────────────────────────────
// Every write sends the stored login's password; there is no prompt
// fallback (unlike MatRevy) because only a logged-in board member ever sees
// an edit button. siteApi() returns {ok:true, data} or {ok:false, status,
// error, message} and never throws. A write succeeded only if the body
// parses as JSON with ok === true: a PHP fatal or proxy page can arrive as
// HTTP 200 + HTML.
const SITE_NOT_LOGGED_IN = 'Du er ikke logget ind. Log ind og prøv igen.';

function siteLoginPassword() {
  const auth = getSiteAuth();
  return auth ? auth.password : '';
}

async function siteApi(action, fields = {}) {
  const password = siteLoginPassword();
  if (!password) return { ok: false, status: 0, error: 'not_logged_in', message: SITE_NOT_LOGGED_IN };
  return siteApiSend({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, password, ...fields }) });
}

// A file upload: multipart, so a 20 MB PDF isn't inflated by base64.
async function siteApiUpload(action, fields, file) {
  const password = siteLoginPassword();
  if (!password) return { ok: false, status: 0, error: 'not_logged_in', message: SITE_NOT_LOGGED_IN };
  const form = new FormData();
  form.append('action', action);
  form.append('password', password);
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  form.append('file', file);
  return siteApiSend({ method: 'POST', body: form });
}

async function siteApiSend(init) {
  let res;
  try {
    res = await fetch(SITE_API_ENDPOINT, init);
  } catch (e) {
    return { ok: false, status: 0, error: 'network', message: 'Kunne ikke oprette forbindelse til serveren. Tjek din internetforbindelse.' };
  }
  let data = null;
  try { data = await res.json(); } catch (e) { data = null; }
  if (res.ok && data && data.ok === true) return { ok: true, data };
  const error = (data && data.error) || '';
  let message = 'Noget gik galt på serveren. Prøv igen senere.';
  if (res.status === 401) message = 'Adgangskoden virker ikke længere. Log ud og ind igen.';
  else if (res.status === 403) message = 'Du har ikke adgang til at gøre det.';
  else if (res.status === 409) message = 'En anden har lige gemt ændringer. Prøv igen.';
  else if (res.status === 413) message = 'Filen er for stor.';
  else if (res.ok) message = 'Uventet svar fra serveren. Prøv igen senere.';
  return { ok: false, status: res.status, error, message, data };
}

// ── Saving one change to a shared list (Kalender) ────────────
// The calendar is saved as a full array, so building that array from the
// data the page loaded would silently drop anything others saved since.
// Instead: read the live file (resource_read), let `update(liveList)` apply
// just this one change, save with that read's sha as `baseSha`; if someone
// saved in between (409 `stale`), read and apply again. `update` returns
// the next array, a string (an error message, nothing is saved) or null
// (cancelled). Resolves to {ok:true, list} or {ok:false, message}.
const SITE_LIST_SAVE_ATTEMPTS = 3;

async function siteSaveListResource(resource, listKey, update) {
  for (let attempt = 1; ; attempt++) {
    const read = await siteApi('resource_read', { resource });
    if (!read.ok) return read;
    const doc = read.data.data || {};
    const live = Array.isArray(doc[listKey]) ? doc[listKey] : [];
    const next = await update(live.slice());
    if (next === null) return { ok: false, message: '' };
    if (typeof next === 'string') return { ok: false, message: next };
    const saved = await siteApi('save', { resource, payload: { [listKey]: next, baseSha: read.data.sha } });
    if (saved.ok) return { ok: true, list: next };
    if (saved.status !== 409 || attempt >= SITE_LIST_SAVE_ATTEMPTS) return saved;
  }
}

// ── Buttons ──────────────────────────────────────────────────
// A square coloured modal button, styled by style.css's shared
// .site-btn-success/-danger/-warm (blue .site-btn-primary is the login
// button's). variant defaults to 'site-btn-warm' (e.g. Annuller).
function sitePillBtn(label, variant = 'site-btn-warm') {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = variant;
  btn.textContent = label;
  return btn;
}

// ── Edit modal ───────────────────────────────────────────────
// Imperative overlay in the openLoginModal (site.js) style.
// Returns { overlay, modal, form, error, actions, close } — the
// caller appends its own fields to `form` and buttons to `actions`.
// No heading when `titleText` is empty (the confirm dialog). Optional
// `opts.onClose()` runs whenever the modal closes.
function siteOpenEditModal(titleText, opts = {}) {
  const overlay = document.createElement('div');
  overlay.className = 'login-overlay';

  const modal = document.createElement('div');
  modal.className = 'login-modal edit-modal';

  if (titleText) {
    const heading = document.createElement('h2');
    heading.textContent = titleText;
    modal.appendChild(heading);
  }

  const form = document.createElement('div');
  modal.appendChild(form);

  const error = document.createElement('div');
  error.className = 'login-error';
  modal.appendChild(error);

  const actions = document.createElement('div');
  actions.className = 'login-actions';
  modal.appendChild(actions);

  overlay.appendChild(modal);
  document.body.appendChild(overlay);

  function close() {
    if (!overlay.isConnected) return;
    overlay.remove();
    if (opts.onClose) opts.onClose();
  }
  // A click event's target can be the overlay even when the drag that
  // produced it started inside the modal — e.g. dragging a <textarea>'s
  // resize handle, or selecting text, past the modal's edge and releasing
  // over the backdrop. Checking only the click's own target closes the
  // modal on that release; requiring the *mousedown* to have also landed on
  // the overlay itself is what actually distinguishes a genuine backdrop
  // click from a drag that merely ends there.
  let backdropMousedown = false;
  overlay.addEventListener('mousedown', (e) => { backdropMousedown = e.target === overlay; });
  overlay.addEventListener('click', (e) => { if (e.target === overlay && backdropMousedown) close(); });

  return { overlay, modal, form, error, actions, close };
}

// Variant of siteOpenEditModal with an X-close button top-right instead of
// a "Luk"/"Annuller" button in the actions row, plus Escape-to-close.
// Returns the same shape (minus `overlay`, which callers don't need here).
function siteOpenModalWithClose(titleText) {
  const { modal, form, error, actions, close } = siteOpenEditModal(titleText, {
    onClose() { document.removeEventListener('keydown', onKeydown); },
  });
  modal.classList.add('site-modal');

  function onKeydown(e) {
    if (e.key === 'Escape') close();
  }
  document.addEventListener('keydown', onKeydown);

  const closeX = document.createElement('button');
  closeX.type = 'button';
  closeX.className = 'site-modal-close';
  closeX.textContent = '✕';
  closeX.setAttribute('aria-label', 'Luk');
  closeX.addEventListener('click', close);
  modal.insertBefore(closeX, modal.firstChild);

  return { modal, form, error, actions, close };
}

// Styled "Er du sikker?" dialog instead of the native confirm(). It opens
// on top of whatever is open (an editor stays beneath it, so Annuller
// returns there). `onConfirm()` does the work and resolves to {ok,
// message}: ok closes the dialog, otherwise the message is shown and the
// button can be pressed again.
function siteOpenConfirm({ text, sub, confirmLabel = 'Slet', onConfirm }) {
  const { modal, form, error, actions, close } = siteOpenEditModal('');
  modal.classList.add('site-confirm-modal');

  const info = document.createElement('p');
  info.className = 'site-confirm-text';
  info.textContent = text;
  form.appendChild(info);
  if (sub) {
    const subText = document.createElement('p');
    subText.className = 'site-confirm-sub';
    subText.textContent = sub;
    form.appendChild(subText);
  }

  const cancel = sitePillBtn('Annuller');
  cancel.addEventListener('click', close);
  const confirm = sitePillBtn(confirmLabel, 'site-btn-danger');
  confirm.addEventListener('click', async () => {
    confirm.disabled = true;
    error.textContent = '';
    const result = await onConfirm();
    if (result.ok) { close(); return; }
    confirm.disabled = false;
    error.textContent = result.message || '';
  });
  actions.append(cancel, confirm);
}

// Labeled field helper for the edit modal: returns the wrapper div
// with `input` attached as a property for easy value access.
function siteEditField(labelText, inputEl) {
  const wrap = document.createElement('div');
  wrap.className = 'edit-field';
  const label = document.createElement('label');
  label.textContent = labelText;
  wrap.appendChild(label);
  wrap.appendChild(inputEl);
  wrap.input = inputEl;
  return wrap;
}

// ── Custom date/time/dropdown picker fields ──────────────────
// Native <input type="date">/type="time"> and <select> hand their
// picker/dropdown UI off to the OS/browser (a closed shadow root,
// unstylable), so these factories replace them with popups built
// and styled like the rest of the site. Each factory returns a
// plain element augmented with a `.value` getter/setter (ISO date,
// 'HH:MM'/'', or the chosen option's value) and a dispatched
// 'change' event on selection, so call sites use them exactly like
// a native input/select. Kalender's category picker, which needs a
// coloured dot per option, stays in calendar.js but builds on
// siteFieldButton and siteOpenFieldPopup below.
let siteFieldPopupClose = null; // the one currently-open popup's close fn, if any
let siteFieldPopupAnchor = null; // the button that currently owns the open popup, if any

function siteCloseFieldPopup() {
  if (siteFieldPopupClose) { siteFieldPopupClose(); siteFieldPopupClose = null; }
  siteFieldPopupAnchor = null;
}

// Toggle helper for a field's open button: closes the popup if it's already
// open for this exact anchor (so a second click closes instead of
// re-opening an identical popup), otherwise runs `openFn` to open it fresh.
function siteToggleFieldPopup(anchor, openFn) {
  if (siteFieldPopupAnchor === anchor) { siteCloseFieldPopup(); return; }
  openFn();
}

// Positions `pop` (already appended to <body>) below its anchor button,
// flipping above and clamping horizontally so it never runs off-screen.
function sitePositionFieldPopup(pop, anchor) {
  const rect = anchor.getBoundingClientRect();
  const popRect = pop.getBoundingClientRect();
  let left = Math.min(rect.left, window.innerWidth - popRect.width - 8);
  left = Math.max(left, 8);
  let top = rect.bottom + 4;
  if (top + popRect.height > window.innerHeight - 8) top = rect.top - popRect.height - 4;
  pop.style.left = `${left}px`;
  pop.style.top = `${Math.max(top, 8)}px`;
}

// Opens `pop` anchored to `anchor` with the close-on-outside-click/Escape/
// reposition-on-scroll behaviour every field popup needs. Returns the
// close function. Escape stops propagation so it closes just the popup,
// not a surrounding edit modal too (a second Escape closes that).
function siteOpenFieldPopup(anchor, pop) {
  siteCloseFieldPopup();
  pop.style.position = 'fixed';
  document.body.appendChild(pop);
  sitePositionFieldPopup(pop, anchor);

  function onDocMousedown(e) {
    if (!pop.contains(e.target) && !anchor.contains(e.target)) close();
  }
  function onKeydown(e) {
    if (e.key === 'Escape') { e.stopPropagation(); close(); anchor.focus(); }
  }
  function onReposition() { sitePositionFieldPopup(pop, anchor); }
  document.addEventListener('mousedown', onDocMousedown, true);
  document.addEventListener('keydown', onKeydown, true);
  window.addEventListener('resize', onReposition);
  document.addEventListener('scroll', onReposition, true);

  function close() {
    document.removeEventListener('mousedown', onDocMousedown, true);
    document.removeEventListener('keydown', onKeydown, true);
    window.removeEventListener('resize', onReposition);
    document.removeEventListener('scroll', onReposition, true);
    pop.remove();
    if (siteFieldPopupClose === close) { siteFieldPopupClose = null; siteFieldPopupAnchor = null; }
  }
  siteFieldPopupClose = close;
  siteFieldPopupAnchor = anchor;
  return close;
}

// The closed look every dropdown-style field shares: a button showing the
// current value, with a ▾ at the right. Returns {btn, text}; the caller
// fills `text` and gives `btn` its `.value`.
function siteFieldButton() {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'site-field-btn';
  const text = document.createElement('span');
  text.className = 'site-field-text';
  const chevron = document.createElement('span');
  chevron.className = 'site-field-chevron';
  chevron.textContent = '▾';
  btn.append(text, chevron);
  return { btn, text };
}

// Mini month-grid popup — same day-grid math as calendar.js's month view,
// but its own compact rendering with no event chips, just pick-a-day.
function siteOpenDatePicker(anchor, currentIso, onSelect) {
  const base = currentIso ? parseIsoDate(currentIso) : new Date();
  let viewYear = base.getFullYear();
  let viewMonth = base.getMonth();

  const pop = document.createElement('div');
  pop.className = 'site-field-pop site-dp-pop';

  const header = document.createElement('div');
  header.className = 'site-dp-header';
  const prevBtn = document.createElement('button');
  prevBtn.type = 'button';
  prevBtn.className = 'site-dp-nav';
  prevBtn.textContent = '‹';
  prevBtn.setAttribute('aria-label', 'Forrige måned');
  const label = document.createElement('span');
  label.className = 'site-dp-label';
  const nextBtn = document.createElement('button');
  nextBtn.type = 'button';
  nextBtn.className = 'site-dp-nav';
  nextBtn.textContent = '›';
  nextBtn.setAttribute('aria-label', 'Næste måned');
  header.appendChild(prevBtn);
  header.appendChild(label);
  header.appendChild(nextBtn);
  pop.appendChild(header);

  const grid = document.createElement('div');
  grid.className = 'site-dp-grid';
  pop.appendChild(grid);

  function renderGrid() {
    label.textContent = `${DA_MONTHS[viewMonth]} ${viewYear}`;
    grid.textContent = '';
    for (const wd of DA_WEEKDAYS_SHORT) {
      const wdCell = document.createElement('span');
      wdCell.className = 'site-dp-weekday';
      wdCell.textContent = wd;
      grid.appendChild(wdCell);
    }
    const firstOffset = (new Date(viewYear, viewMonth, 1).getDay() + 6) % 7;
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const totalCells = Math.ceil((firstOffset + daysInMonth) / 7) * 7;
    const today = todayIso();
    for (let i = 0; i < totalCells; i++) {
      const dayNum = i - firstOffset + 1;
      if (dayNum < 1 || dayNum > daysInMonth) {
        grid.appendChild(document.createElement('span'));
        continue;
      }
      const iso = toIsoDate(new Date(viewYear, viewMonth, dayNum));
      const day = document.createElement('button');
      day.type = 'button';
      day.className = 'site-dp-day';
      if (iso === today) day.classList.add('site-dp-today');
      if (iso === currentIso) day.classList.add('site-dp-selected');
      day.textContent = dayNum;
      day.addEventListener('click', () => { close(); onSelect(iso); });
      grid.appendChild(day);
    }
  }
  renderGrid();

  prevBtn.addEventListener('click', () => {
    viewMonth--; if (viewMonth < 0) { viewMonth = 11; viewYear--; }
    renderGrid();
  });
  nextBtn.addEventListener('click', () => {
    viewMonth++; if (viewMonth > 11) { viewMonth = 0; viewYear++; }
    renderGrid();
  });

  const close = siteOpenFieldPopup(anchor, pop);
}

function siteCreateDateField(initialIso) {
  const { btn, text } = siteFieldButton();

  let _value = initialIso || '';
  function render() {
    text.textContent = _value ? formatDaDateShort(_value) : 'Vælg dato';
    text.classList.toggle('site-field-placeholder', !_value);
  }
  Object.defineProperty(btn, 'value', {
    get() { return _value; },
    set(v) { _value = v; render(); },
  });
  render();

  btn.addEventListener('click', () => {
    siteToggleFieldPopup(btn, () => {
      siteOpenDatePicker(btn, _value, (iso) => {
        _value = iso;
        render();
        btn.dispatchEvent(new Event('change'));
      });
    });
  });
  return btn;
}

// Flat, scrollable list of quarter-hour times plus a clear row, since
// start/end are optional.
function siteTimeOptions() {
  const opts = [];
  for (let h = 0; h < 24; h++) {
    for (let m = 0; m < 60; m += 15) opts.push(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
  }
  return opts;
}

function siteOpenTimePicker(anchor, currentValue, onSelect) {
  const pop = document.createElement('div');
  pop.className = 'site-field-pop site-tp-pop';

  const clearRow = document.createElement('button');
  clearRow.type = 'button';
  clearRow.className = 'site-list-row site-tp-clear';
  clearRow.textContent = 'Ingen tid';
  clearRow.addEventListener('click', () => { close(); onSelect(''); });
  pop.appendChild(clearRow);

  const list = document.createElement('div');
  list.className = 'site-tp-list';
  pop.appendChild(list);

  let selectedRow = null;
  for (const t of siteTimeOptions()) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'site-list-row';
    row.textContent = t;
    if (t === currentValue) { row.classList.add('site-list-selected'); selectedRow = row; }
    row.addEventListener('click', () => { close(); onSelect(t); });
    list.appendChild(row);
  }

  const close = siteOpenFieldPopup(anchor, pop);
  if (selectedRow) selectedRow.scrollIntoView({ block: 'center' });
}

// Accepts what a user is likely to type — "14:30", "14.30", "930", "0930" —
// and normalizes to strict "HH:MM", or null if unparseable. Kept forgiving
// but not lenient enough to accept outright garbage (hour/minute bounds).
function siteParseTimeInput(raw) {
  const s = raw.trim();
  if (!s) return '';
  let m = s.match(/^([0-2]?\d)[:.]([0-5]\d)$/);
  if (!m) m = s.match(/^(\d{1,2})(\d{2})$/);
  if (!m) return null;
  const h = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

// A typeable text field (unlike the date field — free typing plus a picker
// toggle) since a start/end time is easier to type ("14:30") than to click
// through a list, and this restores the native input's old typing behaviour.
function siteCreateTimeField(initialValue) {
  const wrap = document.createElement('div');
  wrap.className = 'site-field-combo';

  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'site-field-input';
  input.placeholder = 'tt:mm';
  input.autocomplete = 'off';
  input.inputMode = 'numeric';

  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'site-field-toggle';
  toggle.appendChild(siteClockIcon());
  toggle.setAttribute('aria-label', 'Vælg tidspunkt');

  wrap.appendChild(input);
  wrap.appendChild(toggle);

  let _value = initialValue || '';
  input.value = _value;

  Object.defineProperty(wrap, 'value', {
    get() { return _value; },
    set(v) { _value = v || ''; input.value = _value; },
  });

  function commit(newValue, dispatch) {
    const changed = newValue !== _value;
    _value = newValue;
    input.value = _value;
    if (dispatch && changed) wrap.dispatchEvent(new Event('change'));
  }

  input.addEventListener('blur', () => {
    const parsed = siteParseTimeInput(input.value);
    if (parsed === null) { input.value = _value; return; } // revert, keep last valid value
    commit(parsed, true);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); input.blur(); }
  });

  toggle.addEventListener('click', () => {
    siteToggleFieldPopup(toggle, () => {
      siteOpenTimePicker(toggle, _value, (t) => commit(t, true));
    });
  });

  return wrap;
}

// Generic dropdown popup: `options` is [{value, label}]. A plain <select>
// replacement with no per-option colour (Admin's "Hvor" field); see
// calendar.js's calCreateCategoryField for the coloured-dot variant.
function siteOpenDropdownPicker(anchor, options, currentValue, onSelect) {
  const pop = document.createElement('div');
  pop.className = 'site-field-pop site-dd-pop';

  for (const opt of options) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'site-list-row';
    if (opt.value === currentValue) row.classList.add('site-list-selected');
    row.textContent = opt.label;
    row.addEventListener('click', () => { close(); onSelect(opt.value); });
    pop.appendChild(row);
  }

  const close = siteOpenFieldPopup(anchor, pop);
}

function siteCreateDropdownField(options, initialValue) {
  const { btn, text } = siteFieldButton();

  let _value = initialValue != null ? initialValue : '';
  function render() {
    const opt = options.find((o) => o.value === _value);
    text.textContent = opt ? opt.label : 'Vælg';
    text.classList.toggle('site-field-placeholder', !opt);
  }
  Object.defineProperty(btn, 'value', {
    get() { return _value; },
    set(v) { _value = v; render(); },
  });
  render();

  btn.addEventListener('click', () => {
    siteToggleFieldPopup(btn, () => {
      siteOpenDropdownPicker(btn, options, _value, (v) => {
        _value = v;
        render();
        btn.dispatchEvent(new Event('change'));
      });
    });
  });
  return btn;
}

// ── Icons ────────────────────────────────────────────────────
// Small stroked line icons on a 16 px grid, built via createElementNS
// (the no-innerHTML rule applies to markup fragments too).
function siteIcon(size, strokeWidth, paths) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', strokeWidth);
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of paths) {
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  }
  return svg;
}

// The "Rediger" pencil on every edit button.
function sitePencilIcon() {
  return siteIcon('15', '1.3', ['M10.5 2.5l3 3-8 8-3.4 0.9 0.9-3.4z', 'M9 4l3 3']);
}

// The time field's picker toggle, echoing the native time input's clock.
function siteClockIcon() {
  return siteIcon('15', '1.3', ['M14.5 8a6.5 6.5 0 1 1-13 0a6.5 6.5 0 1 1 13 0z', 'M8 4.5V8l2.8 1.6']);
}

// ── Edit-mode toggle (pencil → check) ────────────────────────
// The card-head button that turns a card's in-place editing on and off
// (Admin's Adgangskode card): a pencil while reading, a check mark in the
// accent colour while editing. `editing` picks the icon; onClick decides
// what a click does (enter edit mode, or save and leave it). Labels are
// the tooltip/aria-label.
function siteEditToggle(editing, onClick, { editLabel = 'Rediger', doneLabel = 'Færdig' } = {}) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'site-icon-btn site-edit-toggle' + (editing ? ' site-icon-on' : '');
  const label = editing ? doneLabel : editLabel;
  btn.title = label;
  btn.setAttribute('aria-label', label);
  btn.setAttribute('aria-pressed', editing ? 'true' : 'false');
  btn.appendChild(editing ? siteIcon('16', '1.6', ['M3 8.5l3.2 3.2L13 5']) : sitePencilIcon());
  btn.addEventListener('click', onClick);
  return btn;
}
