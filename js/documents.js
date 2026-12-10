/* =========================================================
   Haralds Følge – Documents (vedtægter, referater, other PDFs)
   DOCUMENTS_DATA (js/documents-data.js, generated from
   documents.json) lists the PDFs the board uploads on /admin:
   [{id, section, title, file, uploadedAt}], newest first within a
   section. Forside shows the newest vedtægter as a button;
   Generalforsamling lists every section. js/admin.js reuses these
   helpers and keeps its own copy of the list after a change.
   ========================================================= */

'use strict';

// Mirrors document_sections() in server/lib.php (keys, order).
const DOC_SECTIONS = [
  { key: 'vedtaegter', label: 'Vedtægter' },
  { key: 'referat',    label: 'Referater' },
  { key: 'andet',      label: 'Andre dokumenter' },
];

function docAllDocuments() {
  return typeof DOCUMENTS_DATA !== 'undefined' && Array.isArray(DOCUMENTS_DATA) ? DOCUMENTS_DATA : [];
}

function docUrl(doc) {
  return '/public/files/' + encodeURIComponent(doc.file);
}

// A small PDF page icon, built like MatRevy's inline SVG icons.
function docPdfIcon() {
  return siteIcon('15', '1.3', ['M4 1.5h5.5L13 5v9.5H4z', 'M9.5 1.5V5H13', 'M6 9h5', 'M6 11.5h5']);
}

function docLink(doc) {
  const a = document.createElement('a');
  a.className = 'hf-doc-link';
  a.href = docUrl(doc);
  a.target = '_blank';
  a.rel = 'noopener';
  a.appendChild(docPdfIcon());
  const span = document.createElement('span');
  span.textContent = doc.title;
  a.appendChild(span);
  return a;
}

// Generalforsamling: one card per section that has documents.
function renderDocumentLists(container, docs) {
  container.textContent = '';
  for (const section of DOC_SECTIONS) {
    const inSection = docs.filter(d => d.section === section.key);
    if (inSection.length === 0) continue;
    const card = document.createElement('section');
    card.className = 'card';
    const h2 = document.createElement('h2');
    h2.textContent = section.label;
    card.appendChild(h2);
    const ul = document.createElement('ul');
    ul.className = 'hf-doc-list';
    for (const doc of inSection) {
      const li = document.createElement('li');
      li.appendChild(docLink(doc));
      ul.appendChild(li);
    }
    card.appendChild(ul);
    container.appendChild(card);
  }
}

// Forside: the newest vedtægter as a button.
function renderVedtaegterButton(slot, docs) {
  const newest = docs.find(d => d.section === 'vedtaegter');
  slot.textContent = '';
  if (!newest) return;
  const a = docLink(newest);
  a.className = 'btn-small hf-doc-button';
  slot.appendChild(a);
}

document.addEventListener('DOMContentLoaded', () => {
  const lists = document.getElementById('hf-documents');
  if (lists) renderDocumentLists(lists, docAllDocuments());
  const vedtaegter = document.getElementById('hf-vedtaegter');
  if (vedtaegter) renderVedtaegterButton(vedtaegter, docAllDocuments());
});
