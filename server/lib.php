<?php
// Haralds Følge: shared server code for api.php and regenerate.php.
//
// Everything the site saves lives in DATA_DIR (/data in the container,
// /srv/haralds/data on web-1), never in git:
//   calendar.json      {events: [...]}            Kalender (schema below)
//   academic.json      {periods: [...]}           Kalender's Studieår card:
//                      blok dates and ferier (schema below)
//   documents.json     {documents: [...]}         PDFs the board uploads
//   files/<name>.pdf                               served at /public/files/
//   passwords.json     {bestyrelse?, updatedAt?}  the board's password
//   generated/         calendar-data.js, academic-data.js,
//                      documents-data.js, calendar.ics,
//                      rebuilt from the JSON after every save and at start
//
// The pages read the data as globals from js/<name>-data.js (Apache aliases
// them to generated/), the same way MatRevy embeds its data. regenerate()
// only rewrites a file whose content changed, so its Last-Modified means
// "the data changed" (site.js's stale-page banner relies on that).

date_default_timezone_set('Europe/Copenhagen');

function haralds_env($name, $default = '') {
  $value = getenv($name);
  return ($value === false || $value === '') ? $default : $value;
}

function data_dir() {
  return rtrim(haralds_env('HARALDS_DATA_DIR', '/data'), '/');
}

// ── Calendar categories ──────────────────────────────────────
// Mirrors CAL_CATEGORIES in js/calendar.js (labels, order) and the
// .cal-cat-* colours in css/calendar.css.
function calendar_categories() {
  return [
    'studie' => 'Studie',
    'socialt' => 'Socialt',
    'fagligt' => 'Fagligt',
    'foreningen' => 'Foreningen',
    'andet' => 'Andet',
  ];
}

// ── Document sections ────────────────────────────────────────
// Mirrors DOC_SECTIONS in js/documents.js.
function document_sections() {
  return ['vedtaegter' => 'Vedtægter', 'referat' => 'Referater', 'andet' => 'Andre dokumenter'];
}

function max_document_bytes() {
  return 20 * 1024 * 1024;
}

// ── JSON store ───────────────────────────────────────────────
// One lock for every write, held across read, change and write, so two
// saves can never interleave. A file's sha is the sha1 of its bytes (the
// calendar's read-apply-retry save sends it back as baseSha).

function store_lock($exclusive = true) {
  $dir = data_dir();
  if (!is_dir($dir)) @mkdir($dir, 0775, true);
  $lock = @fopen($dir . '/.write.lock', 'c');
  if ($lock === false) return null;
  flock($lock, $exclusive ? LOCK_EX : LOCK_SH);
  return $lock;
}

function store_unlock($lock) {
  if ($lock) {
    flock($lock, LOCK_UN);
    fclose($lock);
  }
}

// [decoded array or null when missing, sha or null]
function store_read($name) {
  $path = data_dir() . '/' . $name;
  if (!is_file($path)) return [null, null];
  $bytes = (string) @file_get_contents($path);
  $decoded = json_decode($bytes, true);
  return [is_array($decoded) ? $decoded : null, sha1($bytes)];
}

// Temp file + rename, so Apache never serves a half-written file.
// Returns the new sha, or null on failure.
function store_write($name, $data, $mode = 0664) {
  $bytes = json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n";
  return write_file_atomic(data_dir() . '/' . $name, $bytes, $mode) ? sha1($bytes) : null;
}

function write_file_atomic($path, $bytes, $mode = 0664) {
  $dir = dirname($path);
  if (!is_dir($dir) && !@mkdir($dir, 0775, true) && !is_dir($dir)) return false;
  $tmp = $path . '.tmp-' . bin2hex(random_bytes(4));
  if (@file_put_contents($tmp, $bytes) === false) return false;
  @chmod($tmp, $mode);
  if (!@rename($tmp, $path)) {
    @unlink($tmp);
    return false;
  }
  return true;
}

// Writes only when the content differs (keeps Last-Modified meaningful).
function write_if_changed($path, $bytes) {
  if (is_file($path) && @file_get_contents($path) === $bytes) return true;
  return write_file_atomic($path, $bytes, 0664);
}

// ── Passwords ────────────────────────────────────────────────
// Two shared passwords, handed out verbally (deliberately not per-user
// accounts, like MatRevy). ADMIN_PASSWORD only ever comes from Coolify
// (Carl's, and the way back in if the board forgets theirs). The board's
// password is changed on /admin and stored in passwords.json; with no
// stored value, BESTYRELSE_PASSWORD from Coolify is used.

function admin_password() {
  return haralds_env('ADMIN_PASSWORD');
}

function stored_passwords() {
  [$doc] = store_read('passwords.json');
  return is_array($doc) ? $doc : [];
}

function bestyrelse_password() {
  $stored = stored_passwords()['bestyrelse'] ?? null;
  if (is_string($stored) && $stored !== '') return $stored;
  return haralds_env('BESTYRELSE_PASSWORD');
}

function password_level($pw) {
  if (!is_string($pw) || $pw === '') return null;
  $admin = admin_password();
  if ($admin !== '' && hash_equals($admin, $pw)) return 'admin';
  $board = bestyrelse_password();
  if ($board !== '' && hash_equals($board, $pw)) return 'bestyrelse';
  return null;
}

// ── MUH archive ──────────────────────────────────────────────
// The old m-u-h.dk (the maths students' unofficial site, 2002-2019), read
// only, for the board: DATA_DIR/muh/muh.json and DATA_DIR/muh/files/. It
// holds personal data (the personsøger's addresses and birthdays), so
// unlike the rest of the site nothing of it is public: the JSON only comes
// from api.php (muh_read, needs a password), and the pictures and PDFs
// from muh-file.php with a signed token muh_read hands out, since an
// <img> can't send the password.

function muh_dir() {
  return data_dir() . '/muh';
}

// Keyed by both passwords, so changing the board's password also ends
// every token handed out before (someone who left the board keeps nothing).
function muh_token_key() {
  return hash('sha256', 'muh-files|' . admin_password() . '|' . bestyrelse_password());
}

// Valid until midnight UTC the day after tomorrow: the same token all day,
// so the browser's cache of the pictures survives a reload.
function muh_file_token() {
  $expires = (intdiv(time(), 86400) + 2) * 86400;
  return $expires . '.' . substr(hash_hmac('sha256', (string) $expires, muh_token_key()), 0, 40);
}

function muh_token_valid($token) {
  if (!is_string($token) || !preg_match('/^(\d{10})\.([0-9a-f]{40})$/', $token, $m)) return false;
  $expires = (int) $m[1];
  if ($expires < time() || $expires > time() + 3 * 86400) return false;
  if (admin_password() === '' && bestyrelse_password() === '') return false;
  return hash_equals(substr(hash_hmac('sha256', $m[1], muh_token_key()), 0, 40), $m[2]);
}

// ── Generated files ──────────────────────────────────────────

function calendar_events() {
  [$doc] = store_read('calendar.json');
  return is_array($doc['events'] ?? null) ? $doc['events'] : [];
}

function academic_periods() {
  [$doc] = store_read('academic.json');
  return is_array($doc['periods'] ?? null) ? $doc['periods'] : [];
}

function documents_list() {
  [$doc] = store_read('documents.json');
  return is_array($doc['documents'] ?? null) ? $doc['documents'] : [];
}

function js_global($name, $value, $source) {
  return "// Generated from $source by server/lib.php (regenerate()). Do not edit.\n"
    . "const $name = " . json_encode($value, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . ";\n";
}

function regenerate() {
  $gen = data_dir() . '/generated';
  $events = calendar_events();
  $ok = write_if_changed("$gen/calendar-data.js", js_global('CALENDAR_DATA', $events, 'calendar.json'));
  $ok = write_if_changed("$gen/academic-data.js", js_global('ACADEMIC_DATA', ['periods' => academic_periods()], 'academic.json')) && $ok;
  $ok = write_if_changed("$gen/documents-data.js", js_global('DOCUMENTS_DATA', documents_list(), 'documents.json')) && $ok;
  $ok = write_if_changed("$gen/calendar.ics", build_ics($events)) && $ok;
  return $ok;
}

// ── .ics subscribe feed ──────────────────────────────────────
// Same rules as MatRevy's feed (scripts/embed-scenes.js there): timed
// events are real UTC (Z) times, because Google Calendar's URL importer
// misreads floating local times and ignores an embedded VTIMEZONE; all-day
// events use VALUE=DATE with an exclusive DTEND one day past endDate.
// PHP knows Europe/Copenhagen's DST rules, so no hand-coded offset here.
// Only calendar.json's events go in: the Studieår card's blokuger and
// ferier (academic.json) are left out of the feed on purpose.

function ics_escape($text) {
  return str_replace(["\\", ";", ",", "\r\n", "\n"], ["\\\\", "\\;", "\\,", "\\n", "\\n"], (string) $text);
}

// RFC 5545 folds lines at 75 octets; never split a UTF-8 character.
function ics_fold($line) {
  $out = '';
  while (strlen($line) > 75) {
    $cut = 75;
    while ($cut > 0 && (ord($line[$cut]) & 0xC0) === 0x80) $cut--;
    $out .= substr($line, 0, $cut) . "\r\n ";
    $line = substr($line, $cut);
  }
  return $out . $line;
}

function ics_utc($date, $time) {
  $dt = new DateTime("$date $time", new DateTimeZone('Europe/Copenhagen'));
  $dt->setTimezone(new DateTimeZone('UTC'));
  return $dt->format('Ymd\THis\Z');
}

function build_ics($events) {
  $cats = calendar_categories();
  $lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Haralds Følge//Kalender//DA', 'CALSCALE:GREGORIAN',
    'X-WR-CALNAME:Haralds Følge', 'X-WR-TIMEZONE:Europe/Copenhagen',
  ];
  // DTSTAMP from when calendar.json was last saved, not "now": the file
  // must come out byte-identical when nothing changed (write_if_changed).
  $mtime = @filemtime(data_dir() . '/calendar.json');
  $stamp = gmdate('Ymd\THis\Z', $mtime ?: 0);
  foreach ($events as $ev) {
    $date = $ev['date'];
    $endDate = (isset($ev['endDate']) && $ev['endDate'] >= $date) ? $ev['endDate'] : $date;
    $lines[] = 'BEGIN:VEVENT';
    $lines[] = 'UID:' . ics_escape($ev['id']) . '@haralds.folge.dk';
    $lines[] = "DTSTAMP:$stamp";
    $lines[] = 'SUMMARY:' . ics_escape($ev['title']);
    if (($ev['start'] ?? '') !== '') {
      $endTime = ($ev['end'] ?? '') !== '' ? $ev['end'] : $ev['start'];
      $lines[] = 'DTSTART:' . ics_utc($date, $ev['start']);
      $lines[] = 'DTEND:' . ics_utc($endDate, $endTime);
    } else {
      $after = (new DateTime($endDate))->modify('+1 day')->format('Ymd');
      $lines[] = 'DTSTART;VALUE=DATE:' . str_replace('-', '', $date);
      $lines[] = "DTEND;VALUE=DATE:$after";
    }
    if (($ev['location'] ?? '') !== '') $lines[] = 'LOCATION:' . ics_escape($ev['location']);
    if (($ev['note'] ?? '') !== '') $lines[] = 'DESCRIPTION:' . ics_escape($ev['note']);
    $lines[] = 'CATEGORIES:' . ics_escape($cats[$ev['category'] ?? ''] ?? 'Andet');
    $lines[] = 'END:VEVENT';
  }
  $lines[] = 'END:VCALENDAR';
  return implode("\r\n", array_map('ics_fold', $lines)) . "\r\n";
}

// ── Calendar validation ──────────────────────────────────────
// Event: {id, date, endDate, start, end, title, category, location, note}.
// date/endDate YYYY-MM-DD (endDate >= date, = date for one day); start/end
// HH:MM or '' (no start = all day; end is on endDate).
function valid_calendar_event($ev) {
  if (!is_array($ev)) return false;
  foreach (['id', 'date', 'endDate', 'start', 'end', 'title', 'category', 'location', 'note'] as $key) {
    if (!isset($ev[$key]) || !is_string($ev[$key])) return false;
  }
  $isDate = fn($s) => (bool) preg_match('/^\d{4}-\d{2}-\d{2}$/', $s);
  $isTime = fn($s) => $s === '' || preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $s);
  return $ev['id'] !== '' && strlen($ev['id']) <= 40
    && $isDate($ev['date']) && $isDate($ev['endDate']) && $ev['endDate'] >= $ev['date']
    && $isTime($ev['start']) && $isTime($ev['end'])
    && trim($ev['title']) !== '' && mb_strlen($ev['title']) <= 200
    && isset(calendar_categories()[$ev['category']])
    && mb_strlen($ev['location']) <= 200 && mb_strlen($ev['note']) <= 5000;
}

// ── Studieår validation ──────────────────────────────────────
// Period: {id, kind, block, title, start, end}. kind 'blok' has block 1-4
// and title ''; kind 'ferie' has block 0 and a title. start/end
// YYYY-MM-DD, end >= start. Kalender turns a blok into the weekly tags
// (Blokuge 1-7, Oplæsning, Eksamen, Mellemuge) and a ferie into an all-day
// event; neither is in the .ics feed.
function valid_academic_period($p) {
  if (!is_array($p)) return false;
  foreach (['id', 'kind', 'title', 'start', 'end'] as $key) {
    if (!isset($p[$key]) || !is_string($p[$key])) return false;
  }
  if (!isset($p['block']) || !is_int($p['block'])) return false;
  $isDate = fn($s) => (bool) preg_match('/^\d{4}-\d{2}-\d{2}$/', $s);
  if ($p['id'] === '' || strlen($p['id']) > 40 || !$isDate($p['start']) || !$isDate($p['end']) || $p['end'] < $p['start']) {
    return false;
  }
  if ($p['kind'] === 'blok') return $p['block'] >= 1 && $p['block'] <= 4 && $p['title'] === '';
  if ($p['kind'] === 'ferie') return $p['block'] === 0 && trim($p['title']) !== '' && mb_strlen($p['title']) <= 200;
  return false;
}

// ── Document file names ──────────────────────────────────────
// Files keep a readable name (old links like /public/files/referat2024.pdf
// keep working), restricted to this pattern: the only guard on where an
// upload is written, so never relax it.
function document_file_re() {
  return '/^[a-z0-9][a-z0-9._-]{0,80}\.pdf$/';
}

function document_file_name($original, $taken) {
  $base = preg_replace('/\.pdf$/i', '', (string) $original);
  $base = strtr(mb_strtolower($base), ['æ' => 'ae', 'ø' => 'oe', 'å' => 'aa', 'é' => 'e', 'ü' => 'u', 'ö' => 'o', 'ä' => 'a']);
  $base = trim(preg_replace('/[^a-z0-9]+/', '-', $base), '-');
  if ($base === '') $base = 'dokument';
  $base = substr($base, 0, 70);
  $name = "$base.pdf";
  for ($i = 2; in_array($name, $taken, true) || is_file(data_dir() . "/files/$name"); $i++) {
    $name = "$base-$i.pdf";
  }
  return $name;
}
