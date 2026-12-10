/* =========================================================
   Haralds Følge – MUH (muh.html, bestyrelse level)
   The old m-u-h.dk (Matematikstuderendes Uofficielle Hjemmeside,
   2002-2019) as a read-only archive for the board. The data
   comes from api.php's muh_read (DATA_DIR/muh/muh.json, built
   once from the Simply export), never from a public file: it
   holds the personsøger's addresses and birthdays. Pictures and
   PDFs come from muh-file.php with the token muh_read returns.

   Laid out like the old site: its menu as tabs, the M-U-H
   heading on top, and the plugin's lists (citater, sladder,
   spørgekasse, personsøger, julekalender) drawn where the old
   pages had their shortcodes (<muh-embed> in the data).

   Old WordPress HTML is never put in with innerHTML: it is
   parsed inertly with DOMParser and rebuilt element by element
   from an allowlist (muhSanitize).
   ========================================================= */

'use strict';

let MUH = null;
let muhToken = '';

// The old site's menu. `page` is the WordPress page shown on the tab;
// tabs without one are drawn by their own function.
const MUH_TABS = [
  { key: 'forside',       label: 'Forside',        page: 'wordpress' },
  { key: 'citater',       label: 'Citater',        page: 'citater' },
  { key: 'sladder',       label: 'Sladderspalten', page: 'sladerspalten' },
  { key: 'spoergekassen', label: 'Spørgekassen',   page: 'spoergekassen' },
  { key: 'personsoeger',  label: 'Personsøger',    page: 'personsoeger' },
  { key: 'kalender',      label: 'MUHlekalender' },
  { key: 'rus',           label: 'Rus',            page: 'rus-2017' },
  { key: 'galleri',       label: 'Galleri' },
  { key: 'dokumenter',    label: 'Dokumenter',     page: 'dokumenter' },
  { key: 'diverse',       label: 'Diverse' },
];

// Pages listed under Diverse, in this order. The rest are reached from
// the tabs or from links in the pages.
const MUH_DIVERSE = ['diverse-spas', 'memory-lane', 'gaader', 'konkurrence', 'latex', 'gamle-overskrifter', 'gammel-slader', 'om-muh', 'kontakt'];

// Which tab a page belongs to, by its top-level ancestor.
const MUH_TAB_OF_ROOT = {
  wordpress: 'forside', citater: 'citater', sladerspalten: 'sladder', spoergekassen: 'spoergekassen',
  personsoeger: 'personsoeger', mulekalender: 'kalender', 'rus-2017': 'rus', rus: 'rus',
  galleri: 'galleri', dokumenter: 'dokumenter',
};

const MUH_BATCH = 100;

// ── Helpers ──────────────────────────────────────────────────
function muhEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text != null) el.textContent = text;
  return el;
}

function muhFileUrl(path) {
  return `/muh-file.php?f=${encodeURIComponent(path)}&t=${encodeURIComponent(muhToken)}`;
}

function muhIsoFromUnix(t) {
  return toIsoDate(new Date(t * 1000));
}

// "Mandag den 3/4 2016", as the old Sladderspalte dated its items.
function muhLongDate(t) {
  const d = new Date(t * 1000);
  const wd = DA_WEEKDAYS_LONG[(d.getDay() + 6) % 7];
  return `${wd.charAt(0).toUpperCase()}${wd.slice(1)} den ${d.getDate()}/${d.getMonth() + 1} ${d.getFullYear()}`;
}

function muhSize(bytes) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
}

function muhPage(slug) {
  return MUH && MUH.pages[slug] ? MUH.pages[slug] : null;
}

function muhPageTitle(page) {
  return page.title || page.slug;
}

function muhRoot(page) {
  let p = page;
  for (let i = 0; p && p.parent && i < 6; i++) p = muhPage(p.parent) || null;
  return p || page;
}

function muhTabOfPage(page) {
  return MUH_TAB_OF_ROOT[muhRoot(page).slug] || 'diverse';
}

// "Matematikstuderendes Uofficielle Hjemmeside" with the M, U and H
// underlined, as the old site's MUHacronym() did.
function muhAcronym(text) {
  const frag = document.createDocumentFragment();
  const want = ['m', 'u', 'h'];
  let i = 0;
  text.trim().split(/\s+/).forEach((word, n) => {
    if (n > 0) frag.append(' ');
    if (i < want.length && word.charAt(0).toLowerCase() === want[i]) {
      frag.append(muhEl('u', null, word.charAt(0)), word.slice(1));
      i++;
    } else {
      frag.append(word);
    }
  });
  return frag;
}

// ── Sanitising old HTML ──────────────────────────────────────
// Only these tags are rebuilt; DROP ones disappear with their content,
// anything else is unwrapped (its text and allowed children stay).
const MUH_KEEP_TAGS = new Set(['A', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'DEL', 'INS', 'P', 'BR', 'HR',
  'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'PRE', 'CODE', 'KBD', 'SUB', 'SUP', 'SMALL',
  'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TD', 'TH', 'CAPTION', 'IMG', 'FIGURE', 'FIGCAPTION', 'DIV', 'SPAN', 'DL', 'DT', 'DD']);
const MUH_DROP_TAGS = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'FORM', 'INPUT', 'BUTTON', 'SELECT',
  'TEXTAREA', 'LINK', 'META', 'BASE', 'NOSCRIPT', 'SVG', 'MATH', 'TEMPLATE', 'VIDEO', 'AUDIO', 'TITLE', 'HEAD']);

// The page builder's slider (front page): its dots and arrows only worked
// with its script, and its list markup would show as bullets.
const MUH_DROP_CLASS_RE = /\bsow-(slider-pagination|slide-nav)\b/;
const MUH_UNWRAP_CLASS_RE = /\bsow-slider-image(s)?\b/;

// A link or image address the archive may use, or null.
function muhSafeUrl(raw, forImage) {
  const url = (raw || '').trim();
  if (url.startsWith('muhfile:')) return muhFileUrl(url.slice(8));
  if (!forImage && /^#\/[a-z0-9/-]+$/i.test(url)) return url;
  if (/^https?:\/\//i.test(url)) return url;
  if (!forImage && /^mailto:/i.test(url)) return url;
  return null;
}

// Links (mostly on the old front page) that lead nowhere now, checked in
// December 2026. They are struck through instead of removed, so the page
// still reads as it did. KU's own addresses (KUnet, webprint, webfile,
// the notes) only answer inside KU, so they could not be checked and stay.
const MUH_DEAD_LINKS = [
  /^https?:\/\/wiki\.m-u-h\.dk\//i,                     // no DNS any more
  /^https?:\/\/www\.cafeen\.org\/?$/i,                  // Apache's default page
  /^https?:\/\/scienceku\.pcounterwebpay\.com\/?$/i,    // print payment, gone
  /^https?:\/\/www\.math\.ku\.dk\/(fagraad|sk)\/?$/i,   // 404
  /^https?:\/\/www\.facebook\.com\/groups\/1616293788584130\/?$/i, // Korollar, gone
];

// Old addresses whose content now lives elsewhere. The front page's
// FAMØS link goes to the association's own archive rather than KU's page.
const MUH_LINK_MOVES = [
  [/^https?:\/\/www\.math\.ku\.dk\/famos\/?$/i, 'https://famos.folge.dk/'],
];

function muhMovedLink(url) {
  const move = MUH_LINK_MOVES.find(([re]) => re.test(url));
  return move ? move[1] : url;
}

function muhIsDeadLink(url) {
  return MUH_DEAD_LINKS.some(re => re.test(url));
}

function muhSanitize(html) {
  const doc = new DOMParser().parseFromString(html || '', 'text/html');
  const out = document.createDocumentFragment();
  for (const child of doc.body.childNodes) muhCopyNode(child, out);
  return out;
}

// WordPress turned a bare address in the text into a link (or a video);
// here it becomes a link.
const MUH_BARE_URL_RE = /https?:\/\/[^\s<>"]+[^\s<>".,;:!?)]/g;

function muhAppendText(text, parent) {
  if (parent.closest && parent.closest('a')) { parent.append(text); return; }
  let last = 0;
  for (const m of text.matchAll(MUH_BARE_URL_RE)) {
    parent.append(text.slice(last, m.index));
    const a = muhEl('a', null, m[0]);
    a.href = m[0];
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    parent.append(a);
    last = m.index + m[0].length;
  }
  parent.append(text.slice(last));
}

function muhCopyNode(node, parent) {
  if (node.nodeType === Node.TEXT_NODE) { muhAppendText(node.textContent, parent); return; }
  if (node.nodeType !== Node.ELEMENT_NODE) return;
  const tag = node.tagName;
  if (tag === 'MUH-EMBED') { parent.append(muhEmbed(node.dataset)); return; }
  const cls = node.getAttribute('class') || '';
  if (MUH_DROP_TAGS.has(tag) || MUH_DROP_CLASS_RE.test(cls)) return;
  if (!MUH_KEEP_TAGS.has(tag) || MUH_UNWRAP_CLASS_RE.test(cls)) {
    for (const child of node.childNodes) muhCopyNode(child, parent);
    return;
  }
  let el;
  if (tag === 'IMG') {
    const src = muhSafeUrl(node.getAttribute('src'), true);
    if (!src) return;
    el = document.createElement('img');
    el.src = src;
    el.alt = node.getAttribute('alt') || '';
    el.loading = 'lazy';
    el.referrerPolicy = 'no-referrer';
    // Many old pages hotlinked pictures from Facebook, tinypic and the
    // like, which are gone; say so instead of showing a broken image.
    el.addEventListener('error', () => el.replaceWith(muhEl('span', 'muh-gone', '(billedet findes ikke mere)')), { once: true });
    parent.append(el);
    return;
  }
  const safe = tag === 'A' ? muhSafeUrl(node.getAttribute('href'), false) : null;
  const href = safe && muhMovedLink(safe);
  if (href && muhIsDeadLink(href)) {
    el = muhEl('s', 'muh-dead');
    el.title = 'Linket virker ikke mere';
  } else {
    el = document.createElement(tag.toLowerCase());
  }
  if (tag === 'A' && el.tagName === 'A') {
    if (href) {
      el.href = href;
      if (!href.startsWith('#')) { el.target = '_blank'; el.rel = 'noopener noreferrer'; }
    }
  }
  if (tag === 'TD' || tag === 'TH') {
    for (const a of ['colspan', 'rowspan']) {
      const v = parseInt(node.getAttribute(a), 10);
      if (v > 1 && v < 50) el.setAttribute(a, String(v));
    }
  }
  // The only inline styles kept: bold, italic and centring, which the old
  // gossip and front page used for meaning.
  const style = (node.getAttribute('style') || '').toLowerCase();
  if (/font-weight:\s*(bold|[6-9]00)/.test(style)) el.classList.add('muh-bold');
  if (/font-style:\s*italic/.test(style)) el.classList.add('muh-italic');
  if (/text-align:\s*center/.test(style) || node.getAttribute('align') === 'center') el.classList.add('muh-center');
  for (const child of node.childNodes) muhCopyNode(child, el);
  parent.append(el);
}

function muhContent(html, className) {
  const box = muhEl('div', 'muh-content' + (className ? ' ' + className : ''));
  box.append(muhSanitize(html));
  return box;
}

// ── Embeds (the old shortcodes) ──────────────────────────────
function muhEmbed(data) {
  switch (data.kind) {
    case 'heading': return muhHeadingBlock();
    case 'list': return muhListBlock(data.list, { limit: parseInt(data.limit, 10) || 0, search: data.search !== '0' });
    case 'people': return muhPeopleBlock();
    case 'xmas': return muhXmasBlock(data.year, (data.days || '').split('|'));
    case 'gallery': return muhGalleryGrid((data.files || '').split('|').filter(Boolean).map(p => ({ path: p, thumb: p })));
    case 'timetable': return muhTimetableBlock();
    default: return document.createDocumentFragment();
  }
}

function muhHeadingBlock() {
  const box = muhEl('div', 'muh-heading');
  const h = MUH.headings[0];
  if (!h) return box;
  const title = muhEl('div', 'muh-heading-title');
  title.append(muhAcronym(h.title));
  box.append(title, muhContent(h.text, 'muh-heading-text'));
  return box;
}

// One searchable list ("Søg på siden", as every old list page had).
// `items` are {search, build()}; drawn MUH_BATCH at a time. With
// opts.limit (the front page's "newest few"), just the first ones; the
// old pages link to the whole list themselves.
function muhSearchList(items, opts = {}) {
  if (opts.limit) {
    const short = muhEl('div', 'muh-list muh-list-short');
    for (const item of items.slice(0, opts.limit)) short.append(item.build());
    return short;
  }
  const wrap = muhEl('div', 'muh-list');
  const bar = muhEl('div', 'muh-search');
  const input = document.createElement('input');
  input.type = 'search';
  input.className = 'muh-search-input';
  input.placeholder = 'Søg på siden';
  input.setAttribute('aria-label', 'Søg på siden');
  const count = muhEl('span', 'site-muted muh-count');
  bar.append(input, count);
  const list = muhEl('div', 'muh-items');
  const more = muhEl('button', 'btn-small muh-more', 'Vis flere');
  more.type = 'button';
  wrap.append(bar, list, more);
  if (opts.search === false) bar.hidden = true;

  let shown = MUH_BATCH;
  let hits = items;
  function draw() {
    list.textContent = '';
    for (const item of hits.slice(0, shown)) list.append(item.build());
    count.textContent = hits.length === items.length ? `${items.length}` : `${hits.length} af ${items.length}`;
    more.hidden = hits.length <= shown;
    if (!hits.length) list.append(muhEl('p', 'site-empty', items.length ? 'Intet matcher søgningen.' : 'Intet her.'));
  }
  let timer = null;
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const terms = input.value.toLowerCase().split(/\s+/).filter(Boolean);
      hits = terms.length ? items.filter(it => terms.every(t => it.search.includes(t))) : items;
      shown = MUH_BATCH;
      draw();
    }, 150);
  });
  more.addEventListener('click', () => { shown += MUH_BATCH * 2; draw(); });
  draw();
  return wrap;
}

function muhPlain(html) {
  return (html || '').replace(/<[^>]*>/g, ' ').toLowerCase();
}

function muhListBlock(kind, opts = {}) {
  if (kind === 'citater') {
    return muhSearchList(MUH.quotes.map(q => ({
      search: muhPlain(q.text + ' ' + q.by),
      build() {
        const item = muhEl('article', 'muh-item muh-quote');
        item.append(muhContent(q.text, 'muh-quote-text'), muhContent(q.by, 'muh-quote-by'),
          muhEl('div', 'muh-date', formatDaDate(muhIsoFromUnix(q.t))));
        return item;
      },
    })), opts);
  }
  if (kind === 'sladder') {
    return muhSearchList(MUH.rumors.map(r => ({
      search: muhPlain(r.title + ' ' + r.text),
      build() {
        const item = muhEl('article', 'muh-item');
        const title = muhEl('h3', 'muh-item-title');
        title.append(muhSanitize(r.title));
        item.append(title, muhEl('div', 'muh-date', muhLongDate(r.t)), muhContent(r.text));
        return item;
      },
    })), opts);
  }
  if (kind === 'spoergekassen') {
    return muhSearchList(MUH.questions.map(q => ({
      search: muhPlain(q.q + ' ' + q.a),
      build() {
        const item = muhEl('article', 'muh-item');
        item.append(muhEl('div', 'muh-date', formatDaDate(muhIsoFromUnix(q.t))), muhContent(q.q, 'muh-question'));
        item.append(q.a ? muhContent(q.a, 'muh-answer') : muhEl('p', 'site-muted', 'Intet svar.'));
        return item;
      },
    })), opts);
  }
  if (kind === 'overskrifter') {
    return muhSearchList(MUH.headings.map(h => ({
      search: muhPlain(h.title + ' ' + h.text),
      build() {
        const item = muhEl('article', 'muh-item');
        const title = muhEl('div', 'muh-item-title');
        title.append(muhAcronym(h.title));
        item.append(title, muhEl('div', 'muh-date', `Fra ${formatDaDate(muhIsoFromUnix(h.t))}`));
        if (h.text) item.append(muhContent(h.text));
        return item;
      },
    })), opts);
  }
  // Gåder and Konkurrence: the posts of that category.
  const posts = MUH.posts.filter(p => p.list === kind);
  return muhSearchList(posts.map(p => ({
    search: muhPlain(p.title + ' ' + p.html),
    build() {
      const item = muhEl('article', 'muh-item');
      item.append(muhEl('h3', 'muh-item-title', p.title));
      if (p.date) item.append(muhEl('div', 'muh-date', formatDaDate(p.date)));
      item.append(muhContent(p.html));
      return item;
    },
  })), opts);
}

// ── Personsøger ──────────────────────────────────────────────
// The old search: every word must appear somewhere in the person's data
// ("ankt 12 paul" finds Sankt Pauls Gade 12).
function muhPersonSearchText(p) {
  return [p.name, p.nick, p.co, p.addr, p.floor, p.room, p.post, p.city, p.country, p.mail, p.web,
    p.phone, p.mobile, p.year || '', p.comments].filter(Boolean).join(' ').toLowerCase();
}

// "Niels "Woo" Kjærsgaard", as the old printName() did.
function muhPersonName(p) {
  if (!p.nick) return p.name;
  const [first, ...rest] = p.name.split(' ');
  return `${first} "${p.nick}" ${rest.join(' ')}`.trim();
}

function muhPeopleBlock() {
  const wrap = muhEl('div', 'muh-people');
  const bar = muhEl('div', 'muh-search');
  const input = document.createElement('input');
  input.type = 'search';
  input.className = 'muh-search-input';
  input.placeholder = 'Navn, adresse, mail, telefon …';
  input.setAttribute('aria-label', 'Søg i personsøgeren');
  const years = [...new Set(MUH.people.map(p => p.year).filter(Boolean))].sort((a, b) => b - a);
  const yearField = siteCreateDropdownField(
    [{ value: '', label: 'Alle årgange' }, ...years.map(y => ({ value: String(y), label: `Årgang ${y}` })), { value: '0', label: 'Uden årgang' }], '');
  yearField.classList.add('muh-year-field');
  const count = muhEl('span', 'site-muted muh-count');
  bar.append(input, yearField, count);
  const list = muhEl('div', 'muh-people-list');
  const more = muhEl('button', 'btn-small muh-more', 'Vis flere');
  more.type = 'button';
  wrap.append(bar, list, more);

  const index = MUH.people.map(p => ({ p, text: muhPersonSearchText(p) }));
  let hits = [];
  let shown = 50;
  function search() {
    const terms = input.value.toLowerCase().split(/\s+/).filter(Boolean);
    const year = yearField.value;
    shown = 50;
    if (!terms.length && year === '') { hits = null; draw(); return; }
    hits = index.filter(({ p, text }) =>
      (year === '' || String(p.year || 0) === year) && terms.every(t => text.includes(t))).map(x => x.p);
    hits.sort((a, b) => (b.year || 0) - (a.year || 0) || a.name.localeCompare(b.name, 'da'));
    draw();
  }
  function draw() {
    list.textContent = '';
    if (hits === null) {
      count.textContent = '';
      list.append(muhEl('p', 'site-muted', `${MUH.people.length} personer. Søg på et navn, eller vælg en årgang.`));
      more.hidden = true;
      return;
    }
    count.textContent = `${hits.length} fundet`;
    for (const p of hits.slice(0, shown)) list.append(muhPersonCard(p));
    if (!hits.length) list.append(muhEl('p', 'site-empty', 'Ingen fundet.'));
    more.hidden = hits.length <= shown;
  }
  let timer = null;
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(search, 150); });
  yearField.addEventListener('change', search);
  more.addEventListener('click', () => { shown += 100; draw(); });
  draw();
  return wrap;
}

function muhPersonCard(p) {
  const card = muhEl('article', 'muh-person');
  const pic = muhEl('div', 'muh-person-pic');
  if (p.pic) {
    const btn = muhEl('button', 'muh-pic-btn');
    btn.type = 'button';
    btn.setAttribute('aria-label', `Vis billede af ${p.name}`);
    const img = document.createElement('img');
    img.src = muhFileUrl(`profil/thumbnail/${p.pic}`);
    img.alt = '';
    img.loading = 'lazy';
    btn.append(img);
    btn.addEventListener('click', () => muhOpenLightbox([{ path: `profil/org/${p.pic}`, title: p.name }], 0));
    pic.append(btn);
  }
  const main = muhEl('div', 'muh-person-main');
  const name = muhEl('div', 'muh-person-name', muhPersonName(p));
  if (!p.active) name.append(muhEl('span', 'muh-tag', 'skjult'));
  main.append(name);
  const addr = [p.co ? `c/o ${p.co}` : '', [p.addr, p.floor, p.room].filter(Boolean).join(', '),
    [p.post, p.city].filter(Boolean).join(' '), p.country].filter(Boolean);
  for (const line of addr) main.append(muhEl('div', null, line));
  if (p.mail) {
    const a = muhEl('a', 'site-link', p.mail);
    a.href = `mailto:${p.mail}`;
    const line = muhEl('div');
    line.append(a);
    main.append(line);
  }
  if (p.web) {
    const a = muhEl('a', 'site-link', 'Hjemmeside');
    a.href = /^https?:\/\//i.test(p.web) ? p.web : `http://${p.web}`;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    const line = muhEl('div');
    line.append(a);
    main.append(line);
  }
  const facts = muhEl('dl', 'muh-person-facts');
  const add = (label, value) => { if (value) facts.append(muhEl('dt', null, label), muhEl('dd', null, value)); };
  add('Telefon', p.phone);
  add('Mobil', p.mobile);
  add('Født', p.birth ? formatDaDate(p.birth) : '');
  add('Årgang', p.year ? String(p.year) : '');
  add('Opdateret', p.updated ? formatDaDate(p.updated) : '');
  card.append(pic, main, facts);
  if (p.comments) card.append(muhEl('div', 'muh-person-comment', p.comments));
  return card;
}

// ── MUHlekalender ────────────────────────────────────────────
// 24 doors on the julekalender picture, dashed red like the old ones;
// each opens that day's page.
function muhXmasBlock(year, days) {
  const box = muhEl('div', 'muh-xmas');
  box.style.backgroundImage = `url("${muhFileUrl('plugin/julekalender.jpg')}")`;
  for (let i = 0; i < 24; i++) {
    const page = days[i] ? muhPage(days[i]) : null;
    const door = muhEl(page ? 'a' : 'span', 'muh-door' + (page ? '' : ' muh-door-empty'), String(i + 1));
    if (page) {
      door.href = `#/side/${page.slug}`;
      door.title = muhPageTitle(page);
    }
    box.append(door);
  }
  return box;
}

// ── Rusugeprogram (mp-timetable) ─────────────────────────────
function muhTimetableBlock() {
  const { columns, events } = MUH.timetable;
  const grid = muhEl('div', 'muh-timetable');
  for (const col of columns) {
    const day = muhEl('section', 'muh-tt-day');
    day.append(muhEl('h3', 'muh-tt-title', col.title));
    const slots = [];
    for (const ev of events) for (const s of ev.slots) if (s.col === col.id) slots.push({ ev, s });
    slots.sort((a, b) => a.s.start.localeCompare(b.s.start));
    for (const { ev, s } of slots) {
      const row = muhEl('div', 'muh-tt-slot');
      row.append(muhEl('div', 'muh-tt-time', `${s.start}-${s.end}`), muhEl('div', 'muh-tt-name', ev.title));
      const note = s.note || ev.sub;
      if (note) row.append(muhEl('div', 'site-muted muh-tt-note', note));
      day.append(row);
    }
    if (!slots.length) day.append(muhEl('p', 'site-muted', 'Intet.'));
    grid.append(day);
  }
  return grid;
}

// ── Pictures ─────────────────────────────────────────────────
function muhGalleryGrid(images) {
  const grid = muhEl('div', 'muh-gallery');
  images.forEach((img, i) => {
    const btn = muhEl('button', 'muh-thumb');
    btn.type = 'button';
    btn.setAttribute('aria-label', 'Vis billede');
    const el = document.createElement('img');
    el.src = muhFileUrl(img.thumb || img.path);
    el.alt = '';
    el.loading = 'lazy';
    btn.append(el);
    btn.addEventListener('click', () => muhOpenLightbox(images, i));
    grid.append(btn);
  });
  return grid;
}

// Full-size picture over the page; arrows (and ← →) step through `images`.
function muhOpenLightbox(images, start) {
  let i = start;
  const overlay = muhEl('div', 'muh-lightbox');
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  const img = document.createElement('img');
  img.alt = '';
  const caption = muhEl('div', 'muh-lightbox-caption');
  const close = muhEl('button', 'muh-lightbox-btn muh-lightbox-close', '✕');
  close.type = 'button';
  close.setAttribute('aria-label', 'Luk');
  const prev = muhEl('button', 'muh-lightbox-btn muh-lightbox-prev', '‹');
  prev.type = 'button';
  prev.setAttribute('aria-label', 'Forrige');
  const next = muhEl('button', 'muh-lightbox-btn muh-lightbox-next', '›');
  next.type = 'button';
  next.setAttribute('aria-label', 'Næste');
  const open = muhEl('a', 'muh-lightbox-open', 'Åbn i fuld størrelse');
  open.target = '_blank';
  open.rel = 'noopener';
  overlay.append(img, caption, close, open);
  if (images.length > 1) overlay.append(prev, next);

  function show() {
    const cur = images[i];
    img.src = muhFileUrl(cur.path);
    open.href = muhFileUrl(cur.path);
    caption.textContent = [cur.title, images.length > 1 ? `${i + 1} / ${images.length}` : ''].filter(Boolean).join(' · ');
  }
  function step(d) { i = (i + d + images.length) % images.length; show(); }
  function done() { document.removeEventListener('keydown', onKey); overlay.remove(); }
  function onKey(e) {
    if (e.key === 'Escape') done();
    else if (e.key === 'ArrowLeft' && images.length > 1) step(-1);
    else if (e.key === 'ArrowRight' && images.length > 1) step(1);
  }
  close.addEventListener('click', done);
  prev.addEventListener('click', () => step(-1));
  next.addEventListener('click', () => step(1));
  overlay.addEventListener('click', (e) => { if (e.target === overlay) done(); });
  document.addEventListener('keydown', onKey);
  document.body.append(overlay);
  show();
  close.focus();
}

// ── Views ────────────────────────────────────────────────────
function muhCard(title) {
  const card = muhEl('section', 'card muh-card');
  if (title) card.append(muhEl('h2', null, title));
  return card;
}

function muhChildren(page) {
  return Object.values(MUH.pages)
    .filter(p => p.parent === page.slug)
    .sort((a, b) => a.order - b.order || muhPageTitle(a).localeCompare(muhPageTitle(b), 'da'));
}

function muhViewPage(slug, { showTitle = true } = {}) {
  const page = muhPage(slug);
  const frag = document.createDocumentFragment();
  if (!page) {
    const card = muhCard('Siden findes ikke');
    card.append(muhEl('p', 'site-muted', 'Den var ikke med i arkivet.'));
    frag.append(card);
    return frag;
  }
  const card = muhCard(null);
  // Path back up for subpages (a julekalender door: back to its year).
  const trail = [];
  for (let p = page.parent ? muhPage(page.parent) : null; p && trail.length < 6; p = p.parent ? muhPage(p.parent) : null) trail.unshift(p);
  if (trail.length) {
    const crumbs = muhEl('nav', 'muh-crumbs');
    crumbs.setAttribute('aria-label', 'Sti');
    trail.forEach((p, n) => {
      if (n) crumbs.append(' › ');
      const a = muhEl('a', null, muhPageTitle(p));
      a.href = `#/side/${p.slug}`;
      crumbs.append(a);
    });
    card.append(crumbs);
  }
  if (showTitle) card.append(muhEl('h2', null, muhPageTitle(page)));
  card.append(muhContent(page.html));
  const isXmasYear = /<muh-embed data-kind="xmas"/.test(page.html);
  const kids = isXmasYear ? [] : muhChildren(page);
  if (kids.length) {
    card.append(muhEl('h3', 'muh-subhead', 'Undersider'));
    const ul = muhEl('ul', 'muh-page-list');
    for (const k of kids) {
      const a = muhEl('a', null, muhPageTitle(k));
      a.href = `#/side/${k.slug}`;
      const li = muhEl('li');
      li.append(a);
      ul.append(li);
    }
    card.append(ul);
  }
  if (page.modified) card.append(muhEl('p', 'muh-date muh-modified', `Sidst ændret ${formatDaDate(page.modified)}`));
  frag.append(card);
  return frag;
}

function muhViewKalender() {
  const card = muhCard('MUHlekalender');
  card.append(muhEl('p', null, 'MUH\'s julekalender, med en låge om dagen i december. Vælg et år:'));
  const years = muhChildren(muhPage('mulekalender') || { slug: 'mulekalender' })
    .sort((a, b) => b.slug.localeCompare(a.slug));
  const row = muhEl('div', 'muh-year-row');
  for (const y of years) {
    const a = muhEl('a', 'btn-small muh-year', muhPageTitle(y).replace(/^Xmas\s*/i, ''));
    a.href = `#/side/${y.slug}`;
    row.append(a);
  }
  card.append(row);
  return card;
}

function muhViewGalleri() {
  const frag = document.createDocumentFragment();
  const intro = muhCard('Galleri');
  intro.append(muhEl('p', 'site-muted', 'Billederne der blev lagt op på siden i 2017. Det gamle galleri lå hos Google Picasa, som ikke findes mere.'));
  frag.append(intro);
  const months = new Map();
  for (const img of MUH.images) {
    if (!months.has(img.month)) months.set(img.month, []);
    months.get(img.month).push(img);
  }
  for (const [month, imgs] of [...months].sort((a, b) => b[0].localeCompare(a[0]))) {
    const [y, m] = month.split('/').map(Number);
    const card = muhCard(`${DA_MONTHS[m - 1].charAt(0).toUpperCase()}${DA_MONTHS[m - 1].slice(1)} ${y}`);
    card.append(muhGalleryGrid(imgs.map(i => ({ ...i, title: i.path.split('/').pop() }))));
    frag.append(card);
  }
  return frag;
}

function muhViewDokumenter() {
  const frag = muhViewPage('dokumenter');
  const card = muhCard('Alle filer');
  card.append(muhEl('p', 'site-muted', 'Alt andet end billeder der blev lagt op på siden: rusmapper fra 2006-2016, blanketter, kort og LaTeX-skabeloner.'));
  const ul = muhEl('ul', 'muh-file-list');
  for (const d of MUH.docs) {
    const li = muhEl('li');
    const a = muhEl('a', 'site-link', d.title);
    a.href = muhFileUrl(d.path);
    a.target = '_blank';
    a.rel = 'noopener';
    li.append(a, muhEl('span', 'site-muted', ` ${d.path.split('.').pop().toUpperCase()}, ${muhSize(d.size)}`));
    ul.append(li);
  }
  card.append(ul);
  frag.append(card);
  return frag;
}

function muhViewDiverse() {
  const frag = document.createDocumentFragment();
  const card = muhCard('Diverse');
  const ul = muhEl('ul', 'muh-page-list muh-page-list-big');
  for (const slug of MUH_DIVERSE) {
    const p = muhPage(slug);
    if (!p) continue;
    const li = muhEl('li');
    const a = muhEl('a', null, muhPageTitle(p));
    a.href = `#/side/${p.slug}`;
    li.append(a);
    const text = muhPlain(p.html).replace(/\s+/g, ' ').trim();
    if (text) li.append(muhEl('div', 'site-muted muh-excerpt', text.length > 140 ? text.slice(0, 140).replace(/\s\S*$/, '') + ' …' : text));
    ul.append(li);
  }
  card.append(ul);
  frag.append(card);
  // Posts outside the categories the old pages listed.
  if (MUH.posts.some(p => p.list === 'andet')) {
    const loose = muhCard('Løse indlæg');
    loose.append(muhListBlock('andet', { search: false }));
    frag.append(loose);
  }
  return frag;
}

// ── Layout and routing ───────────────────────────────────────
// #/<tab> or #/side/<slug>; nothing means Forside.
function muhRoute() {
  const hash = decodeURIComponent(location.hash.replace(/^#\/?/, ''));
  if (hash.startsWith('side/')) {
    const slug = hash.slice(5).replace(/\/$/, '');
    const page = muhPage(slug);
    // A tab's own page shows as that tab.
    const tab = MUH_TABS.find(t => t.page === slug);
    if (tab) return { tab: tab.key };
    return { tab: page ? muhTabOfPage(page) : 'diverse', slug };
  }
  const tab = MUH_TABS.find(t => t.key === hash);
  return { tab: tab ? tab.key : 'forside' };
}

function muhRender() {
  const main = document.getElementById('muh');
  const route = muhRoute();
  main.textContent = '';
  main.append(muhMasthead(), muhTabsNav(route.tab));
  const view = muhEl('div', 'muh-view');
  const tab = MUH_TABS.find(t => t.key === route.tab);
  if (route.slug) view.append(muhViewPage(route.slug));
  else if (tab.key === 'kalender') view.append(muhViewKalender());
  else if (tab.key === 'galleri') view.append(muhViewGalleri());
  else if (tab.key === 'dokumenter') view.append(muhViewDokumenter());
  else if (tab.key === 'diverse') view.append(muhViewDiverse());
  else view.append(muhViewPage(tab.page, { showTitle: tab.key !== 'forside' }));
  main.append(view);
}

function muhMasthead() {
  const head = muhEl('div', 'muh-masthead');
  const logo = document.createElement('img');
  logo.className = 'muh-logo';
  logo.src = muhFileUrl('uploads/2017/06/cropped-logo_icon.png');
  logo.alt = '';
  const text = muhEl('div', 'muh-masthead-text');
  const name = muhEl('h1', 'muh-name');
  name.append(muhAcronym('Matematikstuderendes Uofficielle Hjemmeside'));
  text.append(name, muhEl('div', 'muh-masthead-sub',
    'Arkiv af m-u-h.dk (2002-2019), kun for bestyrelsen. Personsøgeren indeholder persondata: del ikke indholdet.'));
  head.append(logo, text);
  return head;
}

function muhTabsNav(active) {
  const nav = muhEl('nav', 'muh-tabs');
  nav.setAttribute('aria-label', 'MUH');
  for (const t of MUH_TABS) {
    const a = muhEl('a', 'muh-tab' + (t.key === active ? ' active' : ''), t.label);
    a.href = `#/${t.key}`;
    if (t.key === active) a.setAttribute('aria-current', 'page');
    nav.append(a);
  }
  return nav;
}

// ── Init ─────────────────────────────────────────────────────
async function muhInit() {
  const main = document.getElementById('muh');
  // site.js's page gate shows the login card instead.
  if (!siteHasLevel('bestyrelse')) return;
  main.append(muhEl('p', 'site-muted', 'Henter arkivet …'));
  const res = await siteApi('muh_read');
  if (!res.ok) {
    main.textContent = '';
    const card = muhCard('Arkivet kunne ikke hentes');
    card.append(muhEl('p', null, res.status === 404 ? 'Arkivet er ikke lagt på serveren.' : res.message));
    main.append(card);
    return;
  }
  MUH = res.data.data;
  muhToken = res.data.fileToken;
  muhRender();
  window.addEventListener('hashchange', () => { muhRender(); window.scrollTo(0, 0); });
}

muhInit();
