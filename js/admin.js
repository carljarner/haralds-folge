/* =========================================================
   Haralds Følge – Admin (admin.html, bestyrelse level)
   Two cards:
   - Dokumenter: upload PDFs (vedtægter, referater, other) and
     rename, move or delete them (documents_* actions in
     server/api.php). The list is this page's own copy of
     DOCUMENTS_DATA, updated after each change.
   - Adgangskode: the board's shared password, shown in plain text
     and changed in place, like MatRevy's Adgangskoder card. Changing
     it asks for the current password again; everyone else logged
     in is logged out by site.js's once-per-session re-check.
   DOM is built via createElement/textContent only, no innerHTML.
   ========================================================= */

'use strict';

const ADMIN_MAX_DOCUMENT_MB = 20; // max_document_bytes() in server/lib.php

let adminDocs = docAllDocuments().slice();

function adminPillBtn(label, variant) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = variant || 'site-btn-warm';
  btn.textContent = label;
  return btn;
}

function adminSectionOptions() {
  return DOC_SECTIONS.map(s => ({ value: s.key, label: s.label }));
}

// "referat2025.pdf" -> a starting title the board can correct.
function adminTitleFromFile(name) {
  const base = name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim();
  return base ? base.charAt(0).toUpperCase() + base.slice(1) : '';
}

function adminDocErrorMessage(result) {
  if (result.error === 'not_pdf') return 'Filen er ikke en PDF.';
  if (result.error === 'too_large' || result.status === 413) return `Filen er for stor. Maks. ${ADMIN_MAX_DOCUMENT_MB} MB.`;
  if (result.error === 'not_found') return 'Dokumentet er slettet af en anden i mellemtiden. Genindlæs siden.';
  return result.message;
}

// ── Dokumenter ───────────────────────────────────────────────
function renderDocumentsCard() {
  const card = document.getElementById('admin-documents');
  card.textContent = '';

  const h2 = document.createElement('h2');
  h2.textContent = 'Dokumenter';
  card.appendChild(h2);

  const hint = document.createElement('p');
  hint.className = 'site-hint';
  hint.textContent = `PDF'er, du uploader her, vises på Generalforsamling. De nyeste vedtægter vises også på forsiden. Maks. ${ADMIN_MAX_DOCUMENT_MB} MB pr. fil.`;
  card.appendChild(hint);

  card.appendChild(buildUploadForm());

  for (const section of DOC_SECTIONS) {
    const docs = adminDocs.filter(d => d.section === section.key);
    const h3 = document.createElement('h3');
    h3.className = 'admin-section-title';
    h3.textContent = section.label;
    card.appendChild(h3);
    if (docs.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'site-muted';
      empty.textContent = 'Ingen dokumenter.';
      card.appendChild(empty);
      continue;
    }
    const list = document.createElement('ul');
    list.className = 'admin-doc-list';
    for (const doc of docs) list.appendChild(buildDocRow(doc));
    card.appendChild(list);
  }
}

function buildUploadForm() {
  const form = document.createElement('div');
  form.className = 'admin-upload';

  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = 'application/pdf,.pdf';
  fileInput.className = 'site-file-input';
  form.appendChild(siteEditField('PDF-fil', fileInput));

  const row = document.createElement('div');
  row.className = 'edit-field-row';
  const titleInput = document.createElement('input');
  titleInput.type = 'text';
  titleInput.placeholder = 'F.eks. Generalforsamling 2026';
  row.appendChild(siteEditField('Titel', titleInput));
  const sectionField = siteCreateDropdownField(adminSectionOptions(), 'referat');
  row.appendChild(siteEditField('Hvor', sectionField));
  form.appendChild(row);

  fileInput.addEventListener('change', () => {
    const file = fileInput.files[0];
    if (file && !titleInput.value.trim()) titleInput.value = adminTitleFromFile(file.name);
  });

  const error = document.createElement('div');
  error.className = 'login-error';
  form.appendChild(error);

  const actions = document.createElement('div');
  actions.className = 'admin-upload-actions';
  const upload = adminPillBtn('Upload', 'site-btn-success');
  actions.appendChild(upload);
  form.appendChild(actions);

  upload.addEventListener('click', async () => {
    const file = fileInput.files[0];
    const title = titleInput.value.trim();
    error.textContent = '';
    if (!file) { error.textContent = 'Vælg en PDF-fil.'; return; }
    if (!title) { error.textContent = 'Skriv en titel.'; return; }
    if (file.size > ADMIN_MAX_DOCUMENT_MB * 1024 * 1024) {
      error.textContent = `Filen er for stor. Maks. ${ADMIN_MAX_DOCUMENT_MB} MB.`;
      return;
    }
    upload.disabled = true;
    upload.textContent = 'Uploader…';
    const result = await siteApiUpload('documents_upload', { title, section: sectionField.value }, file);
    upload.disabled = false;
    upload.textContent = 'Upload';
    if (!result.ok) {
      error.textContent = adminDocErrorMessage(result);
      return;
    }
    adminDocs.unshift(result.data.document);
    renderDocumentsCard();
    siteShowToast(`"${title}" er uploadet.`);
  });

  return form;
}

function buildDocRow(doc) {
  const li = document.createElement('li');
  li.className = 'admin-doc-row';
  const link = docLink(doc);
  li.appendChild(link);
  const meta = document.createElement('span');
  meta.className = 'site-muted admin-doc-meta';
  meta.textContent = doc.uploadedAt ? formatDaDate(doc.uploadedAt) : '';
  li.appendChild(meta);
  const edit = document.createElement('button');
  edit.type = 'button';
  edit.className = 'site-icon-btn';
  edit.title = 'Rediger';
  edit.setAttribute('aria-label', `Rediger ${doc.title}`);
  edit.appendChild(siteIcon('15', '1.3', ['M10.5 2.5l3 3-8 8-3.4 0.9 0.9-3.4z', 'M9 4l3 3']));
  edit.addEventListener('click', () => openDocEditor(doc));
  li.appendChild(edit);
  return li;
}

function openDocEditor(doc) {
  const { form, error, actions, close } = siteOpenModalWithClose('Rediger dokument');
  actions.classList.add('admin-doc-actions');

  const titleInput = document.createElement('input');
  titleInput.type = 'text';
  titleInput.value = doc.title;
  form.appendChild(siteEditField('Titel', titleInput));
  const sectionField = siteCreateDropdownField(adminSectionOptions(), doc.section);
  form.appendChild(siteEditField('Hvor', sectionField));
  const file = document.createElement('p');
  file.className = 'site-hint';
  file.textContent = `Fil: ${doc.file}`;
  form.appendChild(file);

  const del = adminPillBtn('Slet', 'site-btn-danger');
  del.addEventListener('click', () => openDocDeleteConfirm(doc, close));
  const save = adminPillBtn('Gem', 'site-btn-success');
  actions.append(del, save);

  save.addEventListener('click', async () => {
    const title = titleInput.value.trim();
    if (!title) { error.textContent = 'Skriv en titel.'; return; }
    save.disabled = true;
    error.textContent = '';
    const result = await siteApi('documents_update', { id: doc.id, title, section: sectionField.value });
    save.disabled = false;
    if (!result.ok) { error.textContent = adminDocErrorMessage(result); return; }
    // Same rule as the server: a document moved to another section goes
    // to the top of it.
    const updated = { ...doc, title, section: sectionField.value };
    if (updated.section !== doc.section) {
      adminDocs = [updated, ...adminDocs.filter(d => d.id !== doc.id)];
    } else {
      adminDocs = adminDocs.map(d => (d.id === doc.id ? updated : d));
    }
    close();
    renderDocumentsCard();
  });
  titleInput.focus();
}

function openDocDeleteConfirm(doc, onDeleted) {
  const { modal, form, error, actions, close } = siteOpenEditModal('');
  modal.classList.add('site-confirm-modal');
  const heading = modal.querySelector('h2');
  if (heading) heading.remove();
  const text = document.createElement('p');
  text.className = 'site-confirm-text';
  text.textContent = `Slet "${doc.title}"?`;
  form.appendChild(text);
  const sub = document.createElement('p');
  sub.className = 'site-confirm-sub';
  sub.textContent = 'PDF-filen slettes også. Dette kan ikke fortrydes.';
  form.appendChild(sub);

  const cancel = adminPillBtn('Annuller');
  cancel.addEventListener('click', close);
  const confirm = adminPillBtn('Slet', 'site-btn-danger');
  confirm.addEventListener('click', async () => {
    confirm.disabled = true;
    error.textContent = '';
    const result = await siteApi('documents_delete', { id: doc.id });
    if (!result.ok) {
      confirm.disabled = false;
      error.textContent = adminDocErrorMessage(result);
      return;
    }
    adminDocs = adminDocs.filter(d => d.id !== doc.id);
    close();
    onDeleted();
    renderDocumentsCard();
    siteShowToast(`"${doc.title}" er slettet.`);
  });
  actions.append(cancel, confirm);
}

// ── Adgangskode ──────────────────────────────────────────────
const adminPassword = { loaded: false, error: '', password: '', source: '', updatedAt: null, editing: false };

async function loadPassword() {
  const result = await siteApi('password_read');
  adminPassword.loaded = true;
  if (result.ok) {
    adminPassword.error = '';
    adminPassword.password = result.data.password;
    adminPassword.source = result.data.source;
    adminPassword.updatedAt = result.data.updatedAt;
  } else {
    adminPassword.error = result.message;
  }
  renderPasswordCard();
}

function renderPasswordCard() {
  const card = document.getElementById('admin-password');
  card.textContent = '';

  const head = document.createElement('div');
  head.className = 'card-head';
  const h2 = document.createElement('h2');
  h2.textContent = 'Adgangskode';
  head.appendChild(h2);
  card.appendChild(head);

  const hint = document.createElement('p');
  hint.className = 'site-hint';
  hint.textContent = 'Bestyrelsens fælles adgangskode til at logge ind her på siden. Når den skiftes, bliver alle andre logget ud og skal bruge den nye.';
  card.appendChild(hint);

  if (!adminPassword.loaded) {
    const p = document.createElement('p');
    p.className = 'site-muted';
    p.textContent = 'Henter…';
    card.appendChild(p);
    return;
  }
  if (adminPassword.error) {
    const p = document.createElement('p');
    p.className = 'login-error';
    p.textContent = adminPassword.error;
    card.appendChild(p);
    return;
  }

  const field = document.createElement('input');
  field.type = 'text';
  field.className = 'site-inline-field site-field-labeled admin-password-field';
  field.value = adminPassword.password;
  field.readOnly = !adminPassword.editing;
  field.autocomplete = 'off';
  field.spellcheck = false;
  field.setAttribute('aria-label', 'Adgangskode');

  const row = document.createElement('div');
  row.className = 'admin-password-row';
  const label = document.createElement('span');
  label.className = 'admin-password-label';
  label.textContent = 'Adgangskode:';
  row.append(label, field);
  card.appendChild(row);

  const status = document.createElement('p');
  status.className = 'site-save-status';
  status.textContent = adminPassword.source === 'site' && adminPassword.updatedAt
    ? `Ændret ${formatDaDateTime(adminPassword.updatedAt.slice(0, 19))}`
    : 'Startadgangskoden fra serveren (ikke ændret her endnu)';
  card.appendChild(status);

  const error = document.createElement('div');
  error.className = 'login-error';
  card.appendChild(error);

  head.appendChild(siteEditToggle(adminPassword.editing, () => {
    if (!adminPassword.editing) {
      adminPassword.editing = true;
      renderPasswordCard();
      const input = document.querySelector('.admin-password-field');
      input.focus();
      input.select();
      return;
    }
    const next = field.value.trim();
    if (next === adminPassword.password) {
      adminPassword.editing = false;
      renderPasswordCard();
      return;
    }
    if (next.length < 6 || next.length > 100) {
      error.textContent = 'Adgangskoden skal være mellem 6 og 100 tegn.';
      return;
    }
    openPasswordConfirm(next);
  }, { editLabel: 'Skift adgangskode', doneLabel: 'Gem adgangskode' }));

  field.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && adminPassword.editing) head.querySelector('.site-edit-toggle').click();
    if (e.key === 'Escape' && adminPassword.editing) {
      adminPassword.editing = false;
      renderPasswordCard();
    }
  });
}

function openPasswordConfirm(newPassword) {
  const { form, error, actions, close } = siteOpenModalWithClose('Skift adgangskode?');
  const info = document.createElement('p');
  info.textContent = `Den nye adgangskode bliver "${newPassword}". Skriv den nuværende adgangskode for at bekræfte.`;
  form.appendChild(info);
  const current = document.createElement('input');
  current.type = 'password';
  current.autocomplete = 'current-password';
  form.appendChild(siteEditField('Nuværende adgangskode', current));

  const cancel = adminPillBtn('Annuller');
  cancel.addEventListener('click', close);
  const save = adminPillBtn('Skift', 'site-btn-success');
  actions.append(cancel, save);
  current.addEventListener('keydown', (e) => { if (e.key === 'Enter') save.click(); });

  save.addEventListener('click', async () => {
    if (!current.value.trim()) { error.textContent = 'Skriv den nuværende adgangskode.'; return; }
    save.disabled = true;
    error.textContent = '';
    const result = await siteApi('password_save', { currentPassword: current.value.trim(), newPassword });
    save.disabled = false;
    if (!result.ok) {
      if (result.error === 'wrong_current_password') error.textContent = 'Forkert nuværende adgangskode.';
      else if (result.error === 'invalid_password_format') error.textContent = 'Adgangskoden skal være mellem 6 og 100 tegn, uden linjeskift.';
      else if (result.error === 'password_collision') error.textContent = 'Den adgangskode kan ikke bruges. Vælg en anden.';
      else error.textContent = result.message;
      return;
    }
    // Keep this browser logged in with the new password.
    const auth = getSiteAuth();
    if (auth && auth.level === 'bestyrelse') siteStoreAuth('bestyrelse', newPassword);
    adminPassword.password = result.data.password;
    adminPassword.source = result.data.source;
    adminPassword.updatedAt = result.data.updatedAt;
    adminPassword.editing = false;
    close();
    renderPasswordCard();
    siteShowToast('Adgangskoden er skiftet.');
  });
  current.focus();
}

// ── Init ─────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  // The page gate (site.js) hides the page below bestyrelse level.
  if (!siteHasLevel('bestyrelse')) return;
  renderDocumentsCard();
  renderPasswordCard();
  loadPassword();
});
