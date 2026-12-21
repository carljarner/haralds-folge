<?php
// Haralds Følge API: login check and every write the site makes.
//
// POST, JSON body {action, password, ...} (documents_upload is multipart
// form data, so a PDF isn't inflated by base64). The password is one of the
// two shared passwords (lib.php, password_level()); every action except
// login needs bestyrelse or admin, which can do the same things.
//
//   login                              -> {ok, level}
//   resource_read {resource}            -> {ok, data, sha}
//   save {resource, payload:{<list>, baseSha?}} -> {ok, sha}
//       resource 'calendar' (list events) or 'academic' (list periods,
//       the Studieår card); full replace; a baseSha that isn't the live
//       file's -> 409 stale (js/site-utils.js siteSaveListResource
//       re-reads and retries)
//   documents_upload (multipart: section, title, file) -> {ok, document}
//   documents_update {id, title, section}  -> {ok}
//   documents_delete {id}                  -> {ok}
//   password_read                          -> {ok, password, source, updatedAt}
//   password_save {currentPassword, newPassword} -> {ok, ...password_read}
//   muh_read                           -> {ok, fileToken, data} (the MUH
//       archive, lib.php "MUH archive"; data is DATA_DIR/muh/muh.json)
//
// Same origin as the pages, so no CORS. Deployed in server/Dockerfile.

require __DIR__ . '/lib.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

// A PHP fatal error would otherwise send an HTML error page; turn it into
// JSON so the pages show their normal error message.
register_shutdown_function(function () {
  $err = error_get_last();
  if ($err && in_array($err['type'], [E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR], true) && !headers_sent()) {
    http_response_code(500);
    echo json_encode(['ok' => false, 'error' => 'server_fatal_error']);
  }
});

function respond($code, $data) {
  http_response_code($code);
  echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
  exit;
}

function fail($code, $error) {
  respond($code, ['ok' => false, 'error' => $error]);
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
  fail(405, 'method_not_allowed');
}

$isMultipart = stripos($_SERVER['CONTENT_TYPE'] ?? '', 'multipart/form-data') === 0;
if ($isMultipart) {
  // An upload over post_max_size arrives with empty $_POST/$_FILES.
  if (empty($_POST) && (int) ($_SERVER['CONTENT_LENGTH'] ?? 0) > 0) {
    fail(413, 'too_large');
  }
  $body = $_POST;
} else {
  $body = json_decode((string) file_get_contents('php://input'), true);
}
if (!is_array($body)) {
  fail(400, 'invalid_json');
}

// ── Login throttle ───────────────────────────────────────────
// The site is public and the passwords are shared, so a guesser gets 10
// wrong passwords per 10 minutes per address. Behind Traefik REMOTE_ADDR is
// the proxy; Traefik appends the real client as the last X-Forwarded-For
// entry (anything before it is whatever the client sent, so it's ignored).
function client_ip() {
  $xff = $_SERVER['HTTP_X_FORWARDED_FOR'] ?? '';
  if ($xff !== '') {
    $parts = array_map('trim', explode(',', $xff));
    return end($parts);
  }
  return $_SERVER['REMOTE_ADDR'] ?? 'unknown';
}

function throttle_path() {
  return data_dir() . '/.throttle/' . sha1(client_ip()) . '.json';
}

function throttle_state() {
  $doc = json_decode((string) @file_get_contents(throttle_path()), true);
  if (!is_array($doc) || time() - (int) ($doc['since'] ?? 0) > 600) return ['count' => 0, 'since' => time()];
  return $doc;
}

// Entries older than the window are dropped as new ones are written, so
// the folder only ever holds the last 10 minutes' addresses.
function throttle_record($state) {
  foreach (glob(dirname(throttle_path()) . '/*.json') ?: [] as $file) {
    if (time() - (int) @filemtime($file) > 600) @unlink($file);
  }
  write_file_atomic(throttle_path(), json_encode($state), 0660);
}

$throttle = throttle_state();
if ($throttle['count'] >= 10) {
  fail(429, 'too_many_attempts');
}

$level = password_level($body['password'] ?? '');
if ($level === null) {
  $throttle['count']++;
  throttle_record($throttle);
  fail(401, 'invalid_password');
}

$action = $body['action'] ?? '';

if ($action === 'login') {
  respond(200, ['ok' => true, 'level' => $level]);
}

// ── Calendar and Studieår ────────────────────────────────────
// Both are one list in one JSON file, saved whole by read-apply-retry.
// Each resource: its file, its list key, the validator for one item, the
// cap on the list's length, and the normaliser that keeps only the known
// keys (trimmed).
$listResources = [
  'calendar' => [
    'file' => 'calendar.json', 'key' => 'events', 'max' => 5000,
    'valid' => 'valid_calendar_event',
    'clean' => fn($ev) => [
      'id' => $ev['id'], 'date' => $ev['date'], 'endDate' => $ev['endDate'],
      'start' => $ev['start'], 'end' => $ev['end'], 'title' => trim($ev['title']),
      'category' => $ev['category'], 'location' => trim($ev['location']), 'note' => trim($ev['note']),
    ],
  ],
  'academic' => [
    'file' => 'academic.json', 'key' => 'periods', 'max' => 500,
    'valid' => 'valid_academic_period',
    'clean' => fn($p) => [
      'id' => $p['id'], 'kind' => $p['kind'], 'block' => $p['block'],
      'title' => trim($p['title']), 'start' => $p['start'], 'end' => $p['end'],
    ],
  ],
];

if ($action === 'resource_read' || $action === 'save') {
  $res = $listResources[$body['resource'] ?? ''] ?? null;
  if (!is_string($body['resource'] ?? null) || $res === null) fail(400, 'unknown_resource');
}

if ($action === 'resource_read') {
  $lock = store_lock(false);
  [$doc, $sha] = store_read($res['file']);
  store_unlock($lock);
  respond(200, ['ok' => true, 'data' => $doc ?? [$res['key'] => []], 'sha' => $sha]);
}

if ($action === 'save') {
  $payload = $body['payload'] ?? null;
  $items = is_array($payload) ? ($payload[$res['key']] ?? null) : null;
  if (!is_array($items) || !array_is_list($items) || count($items) > $res['max']) {
    fail(400, 'invalid_shape');
  }
  $ids = [];
  foreach ($items as $item) {
    if (!$res['valid']($item) || isset($ids[$item['id']])) fail(400, 'invalid_' . $res['key'] . '_shape');
    $ids[$item['id']] = true;
  }
  $baseSha = $payload['baseSha'] ?? null;
  if ($baseSha !== null && !is_string($baseSha)) fail(400, 'invalid_shape');

  $lock = store_lock();
  [, $sha] = store_read($res['file']);
  if ($baseSha !== null && $baseSha !== $sha) {
    store_unlock($lock);
    fail(409, 'stale');
  }
  $newSha = store_write($res['file'], [$res['key'] => array_map($res['clean'], $items)]);
  if ($newSha !== null) regenerate();
  store_unlock($lock);
  if ($newSha === null) fail(500, 'write_failed');
  respond(200, ['ok' => true, 'sha' => $newSha]);
}

// ── Documents ────────────────────────────────────────────────
// documents.json: {documents: [{id, section, title, file, uploadedAt}]},
// newest first within a section (an upload goes to the top). Each action
// changes one document under the write lock.

function valid_document_fields($title, $section) {
  return is_string($title) && trim($title) !== '' && mb_strlen($title) <= 200
    && is_string($section) && isset(document_sections()[$section]);
}

// The end of every documents_* action: writes the list (the caller holds
// the lock), rebuilds the generated files, unlocks and answers with
// {ok:true} + $reply. $onFail runs when the write failed.
function documents_save($lock, $list, $reply = [], $onFail = null) {
  $ok = store_write('documents.json', ['documents' => array_values($list)]) !== null;
  if ($ok) regenerate();
  elseif ($onFail) $onFail();
  store_unlock($lock);
  if (!$ok) fail(500, 'write_failed');
  respond(200, ['ok' => true] + $reply);
}

// Runs $mutate(list) under the lock; it returns the new list or an error
// string.
function documents_mutate($mutate) {
  $lock = store_lock();
  $next = $mutate(documents_list());
  if (is_string($next)) {
    store_unlock($lock);
    fail($next === 'not_found' ? 404 : 400, $next);
  }
  documents_save($lock, $next);
}

if ($action === 'documents_upload') {
  $title = $body['title'] ?? '';
  $section = $body['section'] ?? '';
  if (!valid_document_fields($title, $section)) fail(400, 'invalid_shape');
  $file = $_FILES['file'] ?? null;
  if (!is_array($file) || ($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
    $tooBig = in_array($file['error'] ?? null, [UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE], true);
    fail($tooBig ? 413 : 400, $tooBig ? 'too_large' : 'no_file');
  }
  if ($file['size'] > max_document_bytes()) fail(413, 'too_large');
  $head = (string) @file_get_contents($file['tmp_name'], false, null, 0, 5);
  if ($head !== '%PDF-') fail(400, 'not_pdf');

  $lock = store_lock();
  $list = documents_list();
  $name = document_file_name($file['name'] ?? '', array_column($list, 'file'));
  if (!preg_match(document_file_re(), $name)) {
    store_unlock($lock);
    fail(400, 'bad_file_name');
  }
  $dir = data_dir() . '/files';
  if (!is_dir($dir)) @mkdir($dir, 0775, true);
  if (!move_uploaded_file($file['tmp_name'], "$dir/$name")) {
    store_unlock($lock);
    fail(500, 'write_failed');
  }
  @chmod("$dir/$name", 0664);
  $doc = [
    'id' => bin2hex(random_bytes(6)), 'section' => $section, 'title' => trim($title),
    'file' => $name, 'uploadedAt' => date('Y-m-d'),
  ];
  array_unshift($list, $doc);
  documents_save($lock, $list, ['document' => $doc], fn() => @unlink("$dir/$name"));
}

if ($action === 'documents_update') {
  $id = $body['id'] ?? '';
  $title = $body['title'] ?? '';
  $section = $body['section'] ?? '';
  if (!is_string($id) || !valid_document_fields($title, $section)) fail(400, 'invalid_shape');
  documents_mutate(function ($list) use ($id, $title, $section) {
    foreach ($list as $i => $doc) {
      if ($doc['id'] !== $id) continue;
      // A document moved to another section goes to the top of it.
      $list[$i]['title'] = trim($title);
      if ($doc['section'] !== $section) {
        $moved = $list[$i];
        $moved['section'] = $section;
        unset($list[$i]);
        array_unshift($list, $moved);
      }
      return $list;
    }
    return 'not_found';
  });
}

if ($action === 'documents_delete') {
  $id = $body['id'] ?? '';
  if (!is_string($id)) fail(400, 'invalid_shape');
  documents_mutate(function ($list) use ($id) {
    foreach ($list as $i => $doc) {
      if ($doc['id'] !== $id) continue;
      if (is_string($doc['file'] ?? null) && preg_match(document_file_re(), $doc['file'])) {
        @unlink(data_dir() . '/files/' . $doc['file']);
      }
      unset($list[$i]);
      return $list;
    }
    return 'not_found';
  });
}

// ── The board's password ─────────────────────────────────────
// Shown in plain text on /admin on purpose: it's shared and handed out by
// the board, like MatRevy's Adgangskoder card.

function password_reply() {
  $stored = stored_passwords();
  $fromSite = is_string($stored['bestyrelse'] ?? null) && $stored['bestyrelse'] !== '';
  return [
    'ok' => true,
    'password' => bestyrelse_password(),
    'source' => $fromSite ? 'site' : 'coolify',
    'updatedAt' => $fromSite && is_string($stored['updatedAt'] ?? null) ? $stored['updatedAt'] : null,
  ];
}

if ($action === 'password_read') {
  respond(200, password_reply());
}

if ($action === 'password_save') {
  // Asked for again, so a browser left logged in can't be used to lock the
  // board out.
  if (password_level($body['currentPassword'] ?? '') === null) {
    fail(403, 'wrong_current_password');
  }
  $new = $body['newPassword'] ?? null;
  if (!is_string($new)) fail(400, 'invalid_shape');
  // The login modal trims what's typed, so outer spaces could never match.
  $new = trim($new);
  if (mb_strlen($new) < 6 || mb_strlen($new) > 100 || preg_match('/[\x00-\x1f\x7f]/', $new)) {
    fail(400, 'invalid_password_format');
  }
  // password_level() checks admin first, so the same value would log the
  // board in as admin (and tell them the admin password).
  if (admin_password() !== '' && hash_equals(admin_password(), $new)) {
    fail(409, 'password_collision');
  }
  $lock = store_lock();
  $ok = store_write('passwords.json', ['bestyrelse' => $new, 'updatedAt' => date('c')], 0660) !== null;
  store_unlock($lock);
  if (!$ok) fail(500, 'write_failed');
  respond(200, password_reply());
}

// ── MUH archive ──────────────────────────────────────────────
// Read only. The JSON is passed through as it is on disk (1-2 MB).

if ($action === 'muh_read') {
  $raw = @file_get_contents(muh_dir() . '/muh.json');
  if ($raw === false || json_decode($raw) === null) fail(404, 'not_found');
  http_response_code(200);
  echo '{"ok":true,"fileToken":' . json_encode(muh_file_token()) . ',"data":' . $raw . '}';
  exit;
}

fail(400, 'unknown_action');
