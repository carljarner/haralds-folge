/* =========================================================
   Haralds Følge – Shared site shell: nav + login
   Renders the header nav on every page from one central page
   registry, and handles the shared-password login. Ported from
   MatRevy's js/site.js (same structure and behaviour), with two
   levels instead of five.

   Access model (deliberate trade-off, see CLAUDE.md):
   - Everything a visitor can read is public anyway; the gate on
     /admin is usability, not security.
   - Writes are validated server-side by server/api.php against
     the same password.
   ========================================================= */

'use strict';

// ── Configuration ────────────────────────────────────────────
const SITE_NAME = 'Haralds Følge';
const SITE_API_ENDPOINT = '/api.php';
const SITE_AUTH_KEY = 'haralds-auth';

// The one place a page is registered. `href` is the page file without
// `.html` (the URL is clean, see sitePageUrl()); `url` instead links
// somewhere else (an external site). level:
//   'public'     always visible
//   'bestyrelse' omitted from the nav until logged in (bestyrelse or admin)
// `group` (optional) folds entries into one nav tab (label in
// SITE_NAV_GROUP_LABELS), listed in the order they have here. Pages that
// aren't registered (kaffe.html) are public and not in the nav.
const SITE_PAGES = [
  { href: 'stotte',            label: 'Støtte',            level: 'public' },
  { href: 'daekning',          label: 'Dækning',           level: 'public' },
  { href: 'studieaktiviteter', label: 'Studieaktiviteter', level: 'public' },
  { href: 'kalender',          label: 'Kalender',          level: 'public' },
  { href: 'generalforsamling', label: 'Generalforsamling', level: 'public', group: 'foreningen' },
  { href: 'bestyrelse',        label: 'Bestyrelse',        level: 'public', group: 'foreningen' },
  { url: 'https://dokumenter.folge.dk', label: 'Dokumenter', level: 'public', group: 'foreningen' },
  { href: 'kontakt',           label: 'Kontakt',           level: 'public' },
  { href: 'admin',             label: 'Admin',             level: 'bestyrelse' },
];

const SITE_NAV_GROUP_LABELS = { foreningen: 'Foreningen' };

const SITE_LEVEL_RANK = { public: 0, bestyrelse: 1, admin: 2 };

// ── Auth state ───────────────────────────────────────────────
function siteIsFileProtocol() {
  return location.protocol === 'file:';
}

function getSiteAuth() {
  try {
    const raw = localStorage.getItem(SITE_AUTH_KEY);
    if (!raw) return null;
    const auth = JSON.parse(raw);
    if (auth && (auth.level === 'bestyrelse' || auth.level === 'admin') && typeof auth.password === 'string') {
      return { level: auth.level, password: auth.password };
    }
  } catch (e) { /* ignore */ }
  return null;
}

// Stores a login without reloading (the admin page calls it after changing
// the board password, so the changer stays logged in).
function siteStoreAuth(level, password) {
  try {
    localStorage.setItem(SITE_AUTH_KEY, JSON.stringify({ level, password }));
    sessionStorage.setItem(SITE_AUTH_CHECKED_KEY, level);
  } catch (e) { /* ignore */ }
}

function siteHasLevel(required) {
  const auth = getSiteAuth();
  const have = auth ? SITE_LEVEL_RANK[auth.level] : 0;
  return have >= SITE_LEVEL_RANK[required];
}

function siteLogout() {
  try { localStorage.removeItem(SITE_AUTH_KEY); } catch (e) { /* ignore */ }
  location.reload();
}

// ── Header / nav rendering ───────────────────────────────────
// z-index ladder: header 100 → mobile menu overlay 150 → login/edit modals 200.
// The current page as a SITE_PAGES `href`. Accepts clean URLs (`/kalender`,
// `/`) as well as `.html` ones.
function siteCurrentPage() {
  return location.pathname.split('/').pop().replace(/\.html$/, '') || 'index';
}

// A page's link. Apache (server/apache-site.conf) and server/dev-router.php
// map `/kalender` to kalender.html.
function sitePageUrl(page) {
  if (page.url) return page.url;
  if (siteIsFileProtocol()) return page.href + '.html';
  return page.href === 'index' ? '/' : '/' + page.href;
}

function siteNavItemVisible(page) {
  return siteHasLevel(page.level);
}

// Fills `nav` with the page links and group tabs, shared by the desktop
// header nav (`mobile` false) and the mobile menu overlay (`mobile` true,
// renders a grouped tab as an accordion instead of a dropdown).
function buildSiteNavLinks(nav, opts) {
  const mobile = !!(opts && opts.mobile);
  const current = siteCurrentPage();
  const renderedGroups = new Set();
  for (const page of SITE_PAGES) {
    if (page.group) {
      if (renderedGroups.has(page.group)) continue;
      renderedGroups.add(page.group);
      renderNavGroup(nav, page.group, current, mobile);
      continue;
    }
    renderNavItem(nav, page, current);
  }
}

function siteNavLink(page, current, className) {
  const a = document.createElement('a');
  a.href = sitePageUrl(page);
  a.textContent = page.label;
  const classes = [];
  if (className) classes.push(className);
  if (page.href && page.href === current) classes.push(className === 'site-list-row' ? 'site-list-selected' : 'active');
  if (classes.length) a.className = classes.join(' ');
  return a;
}

function renderNavItem(nav, page, current) {
  if (!siteNavItemVisible(page)) return;
  nav.appendChild(siteNavLink(page, current));
}

// Every SITE_PAGES entry sharing `groupKey` as one nav tab, in registry order.
function renderNavGroup(nav, groupKey, current, mobile) {
  const visible = SITE_PAGES.filter(p => p.group === groupKey && siteNavItemVisible(p));
  if (visible.length === 0) return;
  const label = SITE_NAV_GROUP_LABELS[groupKey] || groupKey;
  const isCurrent = visible.some(p => p.href && p.href === current);
  if (mobile) renderMobileNavGroup(nav, label, visible, current, isCurrent);
  else renderDesktopNavGroup(nav, label, visible, current, isCurrent);
}

function renderDesktopNavGroup(nav, label, visible, current, isCurrent) {
  const wrap = document.createElement('div');
  wrap.className = 'site-nav-group';

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'site-nav-group-btn' + (isCurrent ? ' active' : '');
  btn.textContent = label + ' ▾';
  btn.setAttribute('aria-expanded', 'false');
  wrap.appendChild(btn);

  const dropdown = document.createElement('div');
  dropdown.className = 'site-field-pop site-nav-dropdown';
  dropdown.hidden = true;
  for (const page of visible) dropdown.appendChild(siteNavLink(page, current, 'site-list-row'));
  wrap.appendChild(dropdown);
  nav.appendChild(wrap);
  siteWireHeaderDropdown(wrap, btn, dropdown);
}

// Self-contained open/close/outside-click/Escape handling for a header
// dropdown (Redskaber, the level switch) — this page may not have loaded
// site-utils.js (schedule.html doesn't), so it can't reuse that file's
// shared popup helpers.
function siteWireHeaderDropdown(wrap, btn, dropdown) {
  let onDocClick = null;
  let onKeydown = null;
  function closeDropdown() {
    dropdown.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    if (onDocClick) document.removeEventListener('click', onDocClick);
    if (onKeydown) document.removeEventListener('keydown', onKeydown);
    onDocClick = null;
    onKeydown = null;
  }
  btn.addEventListener('click', () => {
    if (!dropdown.hidden) { closeDropdown(); return; }
    dropdown.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    onDocClick = (e) => { if (!wrap.contains(e.target)) closeDropdown(); };
    onKeydown = (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeDropdown(); btn.focus(); } };
    // Deferred so this opening click doesn't also trigger onDocClick.
    setTimeout(() => document.addEventListener('click', onDocClick), 0);
    document.addEventListener('keydown', onKeydown);
  });
}

function renderMobileNavGroup(nav, label, visible, current, isCurrent) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'site-menu-nav-group-btn' + (isCurrent ? ' active' : '');
  btn.setAttribute('aria-expanded', isCurrent ? 'true' : 'false');
  nav.appendChild(btn);

  const sub = document.createElement('div');
  sub.className = 'site-menu-nav-sub';
  sub.hidden = !isCurrent;
  for (const page of visible) sub.appendChild(siteNavLink(page, current));
  nav.appendChild(sub);

  function setChevron() { btn.textContent = (sub.hidden ? '▸ ' : '▾ ') + label; }
  setChevron();
  btn.addEventListener('click', () => {
    sub.hidden = !sub.hidden;
    btn.setAttribute('aria-expanded', sub.hidden ? 'false' : 'true');
    setChevron();
  });
}

// Returns a configured login/logout button. Both actions end in a page
// reload, so the mobile menu never needs to close around them.
function buildAuthButton() {
  const btn = document.createElement('button');
  btn.className = 'site-login-btn';
  if (getSiteAuth()) {
    btn.textContent = 'Log ud';
    btn.addEventListener('click', siteLogout);
  } else {
    btn.textContent = 'Log ind';
    btn.addEventListener('click', () => openLoginModal());
  }
  return btn;
}

// The site title: a link home with the small Harald head beside the name.
function buildSiteTitle() {
  const title = document.createElement('a');
  title.className = 'site-title';
  title.href = siteIsFileProtocol() ? 'index.html' : '/';
  title.textContent = SITE_NAME;
  return title;
}

function renderSiteHeader() {
  const header = document.querySelector('.site-header');
  if (!header) return;
  header.textContent = '';

  header.appendChild(buildSiteTitle());

  const nav = document.createElement('nav');
  nav.className = 'site-nav';
  buildSiteNavLinks(nav, { mobile: false });
  header.appendChild(nav);

  const authBox = document.createElement('div');
  authBox.className = 'site-auth';
  authBox.appendChild(buildAuthButton());
  header.appendChild(authBox);

  // Hamburger, hidden on desktop via CSS, opens the mobile menu.
  const menuBtn = document.createElement('button');
  menuBtn.type = 'button';
  menuBtn.className = 'site-menu-btn';
  menuBtn.setAttribute('aria-label', 'Menu');
  menuBtn.setAttribute('aria-expanded', 'false');
  for (let i = 0; i < 3; i++) {
    const bar = document.createElement('span');
    bar.className = 'site-menu-bar';
    menuBtn.appendChild(bar);
  }
  menuBtn.addEventListener('click', () => openSiteMenu(menuBtn));
  header.appendChild(menuBtn);

  siteUpdateHeaderFit();
}

// Switches the header between inline nav and hamburger based on
// whether the nav+login actually fit — not a fixed viewport
// breakpoint, since SITE_PAGES can grow past what a wide-but-not-huge
// window can fit well before the ≤719px mobile breakpoint kicks in.
function siteUpdateHeaderFit() {
  const header = document.querySelector('.site-header');
  if (!header) return;
  // Un-collapse first so the measurement reflects the full inline
  // nav+login, not whatever the last measurement decided.
  header.classList.remove('site-header-collapsed');
  const overflowing = header.scrollWidth > header.clientWidth + 1;
  header.classList.toggle('site-header-collapsed', overflowing);
}

let siteHeaderFitRaf = null;
window.addEventListener('resize', () => {
  if (siteHeaderFitRaf) cancelAnimationFrame(siteHeaderFitRaf);
  siteHeaderFitRaf = requestAnimationFrame(() => {
    siteHeaderFitRaf = null;
    siteUpdateHeaderFit();
  });
});
if (document.fonts && document.fonts.ready) {
  document.fonts.ready.then(siteUpdateHeaderFit);
}


// ── Mobile menu overlay ──────────────────────────────────────
function openSiteMenu(menuBtn) {
  if (document.getElementById('site-menu-overlay')) return;

  const overlay = document.createElement('div');
  overlay.className = 'site-menu-overlay';
  overlay.id = 'site-menu-overlay';

  const top = document.createElement('div');
  top.className = 'site-menu-top';
  const title = document.createElement('div');
  title.className = 'site-title';
  title.textContent = SITE_NAME;
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'site-menu-close';
  closeBtn.textContent = '✕';
  closeBtn.setAttribute('aria-label', 'Luk menu');
  top.appendChild(title);
  top.appendChild(closeBtn);
  overlay.appendChild(top);

  const nav = document.createElement('nav');
  nav.className = 'site-menu-nav';
  buildSiteNavLinks(nav, { mobile: true });
  overlay.appendChild(nav);

  const authBox = document.createElement('div');
  authBox.className = 'site-menu-auth';
  authBox.appendChild(buildAuthButton());
  overlay.appendChild(authBox);

  document.body.appendChild(overlay);
  document.body.classList.add('site-menu-open');
  if (menuBtn) menuBtn.setAttribute('aria-expanded', 'true');

  function close() {
    document.removeEventListener('keydown', onKeydown);
    document.body.classList.remove('site-menu-open');
    overlay.remove();
    if (menuBtn) {
      menuBtn.setAttribute('aria-expanded', 'false');
      menuBtn.focus();
    }
  }
  function onKeydown(e) {
    // Leave Escape to the login modal while it's stacked on top.
    if (e.key === 'Escape' && !document.getElementById('login-overlay')) close();
  }
  document.addEventListener('keydown', onKeydown);
  closeBtn.addEventListener('click', close);
  // Close when a nav link is tapped — covers the current page's
  // link, where no navigation (and thus no fresh header) happens.
  nav.addEventListener('click', (e) => {
    if (e.target.closest('a')) close();
  });
  // "Log ind" opens the login modal on top of the menu (z-index 200
  // > 150); cancel returns to the menu, success reloads the page.

  closeBtn.focus();
}

// ── Login modal ──────────────────────────────────────────────
// `message` (optional) is shown as the error line when the modal opens,
// e.g. after siteRecheckLogin() found the stored password no longer works.
function openLoginModal(message) {
  if (document.getElementById('login-overlay')) return;

  const overlay = document.createElement('div');
  overlay.className = 'login-overlay';
  overlay.id = 'login-overlay';

  const modal = document.createElement('div');
  modal.className = 'login-modal site-modal';

  function close() { document.removeEventListener('keydown', onKeydown); overlay.remove(); }
  function onKeydown(e) { if (e.key === 'Escape') close(); }
  document.addEventListener('keydown', onKeydown);

  const closeX = document.createElement('button');
  closeX.type = 'button';
  closeX.className = 'site-modal-close';
  closeX.textContent = '✕';
  closeX.setAttribute('aria-label', 'Luk');
  closeX.addEventListener('click', close);
  modal.appendChild(closeX);

  const heading = document.createElement('h2');
  heading.textContent = 'Log ind';
  modal.appendChild(heading);

  const input = document.createElement('input');
  input.type = 'password';
  input.id = 'login-password';
  input.autocomplete = 'current-password';
  modal.appendChild(input);

  const error = document.createElement('div');
  error.className = 'login-error';
  if (typeof message === 'string') error.textContent = message;
  modal.appendChild(error);

  const actions = document.createElement('div');
  actions.className = 'login-actions login-actions-end';
  const submit = document.createElement('button');
  submit.className = 'site-btn-primary';
  submit.textContent = 'Log ind';
  actions.appendChild(submit);
  modal.appendChild(actions);

  overlay.appendChild(modal);
  document.body.appendChild(overlay);

  // Same mousedown-must-also-be-on-the-backdrop guard as
  // siteOpenModalWithClose — a resize-drag release over the backdrop
  // shouldn't count as a genuine backdrop click.
  let backdropMousedown = false;
  overlay.addEventListener('mousedown', (e) => { backdropMousedown = e.target === overlay; });
  overlay.addEventListener('click', (e) => { if (e.target === overlay && backdropMousedown) close(); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit.click(); });

  submit.addEventListener('click', async () => {
    const password = input.value.trim();
    if (!password) return;
    submit.disabled = true;
    error.textContent = '';
    try {
      const res = await fetch(SITE_API_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'login', password }),
      });
      if (res.status === 401 || res.status === 429) {
        error.textContent = res.status === 429
          ? 'For mange forsøg. Vent et minut og prøv igen.'
          : 'Forkert adgangskode. Prøv igen.';
        return;
      }
      if (!res.ok) {
        error.textContent = 'Serverfejl. Prøv igen senere.';
        return;
      }
      const data = await res.json();
      if (!data || !SITE_LEVEL_RANK[data.level]) {
        error.textContent = 'Uventet svar fra serveren.';
        return;
      }
      siteStoreAuth(data.level, password);
      location.reload();
    } catch (e) {
      error.textContent = 'Kunne ikke kontakte serveren. Tjek din internetforbindelse.';
    } finally {
      submit.disabled = false;
    }
  });

  input.focus();
}

// ── Nav prefetch ─────────────────────────────────────────────
// Hints the browser to fetch every other reachable page's HTML at
// idle priority, so a later nav click is a cache hit instead of a
// fresh request. Skipped over file:// (nothing to prefetch from).
// Only the page's HTML is hinted — hovering a link loads the rest
// (see "Nav hover preload" below).
function injectSitePrefetchLinks() {
  if (siteIsFileProtocol()) return;
  const current = siteCurrentPage();
  for (const page of SITE_PAGES) {
    if (!page.href || page.href === current || !siteHasLevel(page.level)) continue;
    const link = document.createElement('link');
    link.rel = 'prefetch';
    link.href = sitePageUrl(page);
    document.head.appendChild(link);
  }
}

// ── Nav hover preload ────────────────────────────────────────
// Starts loading a nav link's page as soon as the visitor hovers,
// touches or focuses it, so the click itself is near-instant.
// Chromium: a Speculation Rules `prerender` with `moderate`
// eagerness (~200 ms hover or pointerdown) renders the whole page
// in the background. Document rules also match links created later
// (Redskaber dropdown, mobile menu). Other browsers (Safari,
// Firefox): fetch the page's HTML plus its scripts/stylesheets into
// the HTTP cache, so the real navigation only revalidates (304s).
const SITE_NAV_LINK_SELECTOR = '.site-nav a[href], .site-menu-nav a[href]';

function setupSiteNavPreload() {
  if (siteIsFileProtocol()) return;
  if (HTMLScriptElement.supports && HTMLScriptElement.supports('speculationrules')) {
    const rules = document.createElement('script');
    rules.type = 'speculationrules';
    rules.textContent = JSON.stringify({
      prerender: [{
        where: { selector_matches: SITE_NAV_LINK_SELECTOR },
        eagerness: 'moderate',
      }],
    });
    document.head.appendChild(rules);
    return;
  }

  const warmed = new Set([location.href.split('#')[0]]);
  const warm = (url) => {
    if (warmed.has(url)) return null;
    warmed.add(url);
    return fetch(url, { credentials: 'same-origin' }).catch(() => null);
  };
  const onIntent = (e) => {
    const a = e.target instanceof Element ? e.target.closest(SITE_NAV_LINK_SELECTOR) : null;
    if (!a || a.origin !== location.origin) return;
    const pageUrl = a.href.split('#')[0];
    const req = warm(pageUrl);
    if (!req) return;
    req.then(res => (res && res.ok ? res.text() : null)).then(html => {
      if (!html) return;
      // Detached document: parsed only to read URLs, never executed.
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const refs = doc.querySelectorAll('script[src], link[rel="stylesheet"][href]');
      for (const el of refs) {
        const url = new URL(el.getAttribute('src') || el.getAttribute('href'), pageUrl);
        if (url.origin === location.origin) warm(url.href);
      }
    }).catch(() => {});
  };
  // Assets this page already loaded are in the cache — don't refetch.
  for (const el of document.querySelectorAll('script[src], link[rel="stylesheet"][href]')) {
    warmed.add(el.src || el.href);
  }
  document.addEventListener('pointerover', onIntent);
  document.addEventListener('touchstart', onIntent, { passive: true });
  document.addEventListener('focusin', onIntent);
}

// ── Page-level gate ──────────────────────────────────────────
// Hides the page's <main> and shows a login prompt instead when
// the visitor's level is insufficient. Cosmetic only (the data is
// in the public repo anyway) — writes are validated server-side.
function applyPageGate() {
  const current = siteCurrentPage();
  const page = SITE_PAGES.find(p => p.href === current);
  if (!page || siteHasLevel(page.level)) return;

  const main = document.querySelector('main');
  if (main) main.style.display = 'none';

  const gate = document.createElement('main');
  gate.className = 'page-content';
  const card = document.createElement('section');
  card.className = 'card site-gate-card';
  const h = document.createElement('h2');
  h.textContent = 'Log ind for at se denne side';
  const actions = document.createElement('div');
  actions.className = 'site-gate-actions';
  const btn = document.createElement('button');
  btn.className = 'site-login-btn site-gate-login';
  btn.textContent = 'Log ind';
  btn.addEventListener('click', () => openLoginModal());
  actions.appendChild(btn);
  card.appendChild(h);
  card.appendChild(actions);
  gate.appendChild(card);

  const footer = document.querySelector('.site-footer');
  if (footer) document.body.insertBefore(gate, footer);
  else document.body.appendChild(gate);
}

// ── Stale-page banner ────────────────────────────────────────
// A tab left open for hours shows old data (and runs old code after a
// deploy). When the tab becomes visible again, and every 15 minutes while
// it's visible, the page HEADs the files it was built from and compares
// their Last-Modified with what it saw at load:
// - every `js/<name>-data.js` this page loads (the generated embeds —
//   embed-scenes.js only rewrites one whose content changed), except the
//   hand-written manus-data.js; skipped on a page whose <body> has
//   data-stale-watch="code" (Øveplan, which deliberately keeps its scenes);
// - js/site.js, whose Last-Modified changes on every deploy.
// Only a real change shows the bottom banner, with a "Genindlæs" button —
// a reload still goes through each page's beforeunload guard, so unsaved
// work is never lost silently. The tab's own saves regenerate the embeds
// too, so a change landing shortly after this tab wrote to the API is taken
// as its own and silently accepted (the server's clock is estimated from the
// HEAD responses' Date header). Skipped over file://.
const SITE_STALE_CHECK_MS = 15 * 60 * 1000;
const SITE_STALE_MIN_GAP_MS = 60 * 1000;
// An embed is regenerated a few seconds after a save (longer while a PDF
// build runs), so a change this soon after one of this tab's writes is ours.
const SITE_OWN_WRITE_WINDOW_MS = 2 * 60 * 1000;
const SITE_CODE_PATH = '/js/site.js';

const siteUnsavedChecks = [];
// Pages with drafts register a () => boolean so the banner can say
// "gem først" (the reload itself is guarded by beforeunload either way).
function siteRegisterUnsavedCheck(fn) {
  siteUnsavedChecks.push(fn);
}

let siteStaleBaseline = null; // Map path -> Last-Modified (ms), as of load / last dismiss
let siteStaleLatest = new Map();
let siteStaleLastCheck = 0;
let siteStaleChecking = false;
let siteStaleShown = null; // 'code' | 'data' | null
const siteOwnWrites = []; // client time (ms) of this tab's API write responses
let siteServerOffsetMs = 0; // server clock − client clock

// Every API call goes through fetch(), so one wrapper notes this tab's
// writes without touching each page's own helper. Read-only actions are
// skipped (they don't change any file).
const siteNativeFetch = window.fetch.bind(window);
window.fetch = function (input, init) {
  const promise = siteNativeFetch(input, init);
  try {
    const url = typeof input === 'string' ? input : (input && input.url) || '';
    if (init && init.method === 'POST' && url === SITE_API_ENDPOINT && !siteIsReadOnlyApiBody(init.body)) {
      promise.then(() => {
        siteOwnWrites.push(Date.now());
        if (siteOwnWrites.length > 50) siteOwnWrites.shift();
      }, () => {});
    }
  } catch (e) { /* never break a request over bookkeeping */ }
  return promise;
};

// Conservative on purpose: anything not clearly a read counts as a write
// (a missed write would make this tab's own save look like someone else's).
const SITE_READ_ONLY_ACTION_RE = /^login$|_read$/;
function siteIsReadOnlyApiBody(body) {
  try {
    const action = body instanceof FormData ? body.get('action') : JSON.parse(body).action;
    return SITE_READ_ONLY_ACTION_RE.test(action || '');
  } catch (e) {
    return false;
  }
}

function siteIsOwnChange(lastModifiedMs) {
  return siteOwnWrites.some((t) => {
    const serverT = t + siteServerOffsetMs;
    return lastModifiedMs >= serverT - 10 * 1000 && lastModifiedMs <= serverT + SITE_OWN_WRITE_WINDOW_MS;
  });
}

function siteStaleWatchedPaths() {
  const paths = [SITE_CODE_PATH];
  if (document.body.dataset.staleWatch === 'code') return paths;
  document.querySelectorAll('script[src]').forEach((script) => {
    const m = script.getAttribute('src').match(/^\/?(js\/[a-z]+-data\.js)(?:\?.*)?$/);
    if (m && !paths.includes(m[1])) paths.push(m[1]);
  });
  return paths;
}

async function siteHeadLastModified(path) {
  try {
    const res = await siteNativeFetch(path, { method: 'HEAD', cache: 'no-store' });
    if (!res.ok) return null;
    const serverDate = Date.parse(res.headers.get('Date') || '');
    if (!isNaN(serverDate)) siteServerOffsetMs = serverDate - Date.now();
    const lm = Date.parse(res.headers.get('Last-Modified') || '');
    return isNaN(lm) ? null : lm;
  } catch (e) {
    return null;
  }
}

async function siteStaleCheck() {
  if (siteStaleChecking) return;
  siteStaleChecking = true;
  siteStaleLastCheck = Date.now();
  try {
    const paths = siteStaleWatchedPaths();
    const results = await Promise.all(paths.map(siteHeadLastModified));
    const first = !siteStaleBaseline;
    if (first) siteStaleBaseline = new Map();
    let code = false;
    let data = false;
    paths.forEach((path, i) => {
      const lm = results[i];
      if (lm === null) return;
      siteStaleLatest.set(path, lm);
      const base = siteStaleBaseline.get(path);
      if (base === undefined) { siteStaleBaseline.set(path, lm); return; }
      if (lm === base) return;
      if (path === SITE_CODE_PATH) code = true;
      else if (siteIsOwnChange(lm)) siteStaleBaseline.set(path, lm);
      else data = true;
    });
    if (!first && (code || data)) siteShowStaleBanner(code ? 'code' : 'data');
  } finally {
    siteStaleChecking = false;
  }
}

function siteShowStaleBanner(kind) {
  if (siteStaleShown === 'code' || siteStaleShown === kind) return;
  siteStaleShown = kind;
  let banner = document.querySelector('.site-stale-banner');
  if (!banner) {
    banner = document.createElement('div');
    banner.className = 'site-stale-banner';
    banner.setAttribute('role', 'status');
    document.body.appendChild(banner);
  }
  banner.textContent = '';
  const unsaved = siteUnsavedChecks.some((fn) => { try { return fn(); } catch (e) { return false; } });
  const text = document.createElement('span');
  text.className = 'site-stale-text';
  text.textContent = (kind === 'code'
    ? 'Siden er blevet opdateret. Genindlæs for at få den nyeste version.'
    : 'Der er kommet nye ændringer. Genindlæs siden for at se dem.')
    + (unsaved ? ' Gem dine ændringer først.' : '');
  const reloadBtn = document.createElement('button');
  reloadBtn.type = 'button';
  reloadBtn.className = 'btn-small site-stale-reload';
  reloadBtn.textContent = 'Genindlæs';
  reloadBtn.addEventListener('click', () => location.reload());
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'site-stale-close';
  closeBtn.textContent = '✕';
  closeBtn.title = 'Luk';
  closeBtn.setAttribute('aria-label', 'Luk');
  closeBtn.addEventListener('click', () => {
    // Dismissed: shown again only for a newer change.
    siteStaleLatest.forEach((lm, path) => siteStaleBaseline.set(path, lm));
    siteStaleShown = null;
    banner.remove();
  });
  banner.append(text, reloadBtn, closeBtn);
}

function setupSiteStaleCheck() {
  if (siteIsFileProtocol()) return;
  siteStaleCheck();
  setInterval(() => {
    if (document.visibilityState === 'visible' && Date.now() - siteStaleLastCheck >= SITE_STALE_CHECK_MS) siteStaleCheck();
  }, SITE_STALE_MIN_GAP_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - siteStaleLastCheck >= SITE_STALE_MIN_GAP_MS) siteStaleCheck();
  });
}

// ── Login re-check ───────────────────────────────────────────
// A stored login is otherwise never re-validated, so after the board changes
// its password on /admin the old one would keep showing
// its pages while every write fails. Once per browser session the stored
// password is sent to `login` again: a definite 401 logs out and asks to
// log in again; a different level (the password now belongs to another
// level) is stored and reloaded. Network errors, 5xx and non-JSON replies
// change nothing and are retried on the next load.
const SITE_AUTH_CHECKED_KEY = 'haralds-auth-checked';
const SITE_AUTH_CHANGED_KEY = 'haralds-auth-changed';

async function siteRecheckLogin() {
  if (siteIsFileProtocol()) return;
  const auth = getSiteAuth();
  if (!auth || !auth.password) return;
  try {
    if (sessionStorage.getItem(SITE_AUTH_CHECKED_KEY) === auth.level) return;
  } catch (e) { return; }
  let res;
  let data = null;
  try {
    res = await fetch(SITE_API_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'login', password: auth.password }),
    });
    data = await res.json();
  } catch (e) { return; }
  if (res.status === 401 && data && data.error === 'invalid_password') {
    try {
      localStorage.removeItem(SITE_AUTH_KEY);
      sessionStorage.setItem(SITE_AUTH_CHANGED_KEY, '1');
    } catch (e) { return; }
    location.reload();
    return;
  }
  if (!res.ok || !data || data.ok !== true || !SITE_LEVEL_RANK[data.level]) return;
  if (data.level !== auth.level) {
    siteStoreAuth(data.level, auth.password);
    location.reload();
    return;
  }
  try { sessionStorage.setItem(SITE_AUTH_CHECKED_KEY, auth.level); } catch (e) { /* ignore */ }
}

// After the re-check logged someone out: say why, with the login open.
function siteShowLoginChangedNotice() {
  let changed = false;
  try {
    changed = sessionStorage.getItem(SITE_AUTH_CHANGED_KEY) === '1';
    if (changed) sessionStorage.removeItem(SITE_AUTH_CHANGED_KEY);
  } catch (e) { /* ignore */ }
  if (changed) openLoginModal('Adgangskoden er blevet ændret. Log ind igen.');
}

// ── Static collapsible cards ─────────────────────────────────
// Content pages (Studieaktiviteter, Støtte, Bestyrelse) write the shared
// .site-collapse markup directly in their HTML:
//   <h2 class="site-collapse-heading"><button class="site-collapse"
//   aria-expanded="false">…</button></h2><div class="site-collapse-body">
// and this wires the toggle, so those pages need no script of their own.
function setupStaticCollapses() {
  document.querySelectorAll('.site-collapse-heading > .site-collapse').forEach((button) => {
    const body = button.parentElement.nextElementSibling;
    if (!body || !body.classList.contains('site-collapse-body') || button.dataset.wired) return;
    button.dataset.wired = '1';
    const apply = () => { body.hidden = button.getAttribute('aria-expanded') !== 'true'; };
    apply();
    button.addEventListener('click', () => {
      button.setAttribute('aria-expanded', button.getAttribute('aria-expanded') === 'true' ? 'false' : 'true');
      apply();
    });
  });
}

// ── Init ─────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  renderSiteHeader();
  applyPageGate();
  setupStaticCollapses();
  siteShowLoginChangedNotice();
  siteRecheckLogin();
  injectSitePrefetchLinks();
  setupSiteNavPreload();
  setupSiteStaleCheck();
});
