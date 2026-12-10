<?php
// One-time import of the old Simply site's data into a data folder
// (server/lib.php describes the layout):
//   php scripts/import-simply.php <old site dir> <data dir> [--force]
// <old site dir> is a copy of folge.dk@ssh.simply.com:haralds/ (with
// data/calendar.csv and public/files/*.pdf). Run it again right before the
// DNS switch, with a fresh copy, in case the board edited the CSV meanwhile.
// Without --force it refuses to overwrite an existing calendar.json or
// documents.json, so it can't wipe what the board has saved on web-1.
//
// calendar.csv rows are Title, Start, Slut, Beskrivelse, read the way the
// old FullCalendar page read them: Start is a date or a date-time; Slut is
// empty, a date (exclusive, as FullCalendar treats an all-day end) or a
// date-time; a few rows have the description in the Slut column. `//`
// lines are section comments. Categories are guessed from the title.

if (PHP_SAPI !== 'cli' || $argc < 3) {
  fwrite(STDERR, "Usage: php scripts/import-simply.php <old site dir> <data dir> [--force]\n");
  exit(2);
}
$src = rtrim($argv[1], '/');
$dst = rtrim($argv[2], '/');
$force = in_array('--force', $argv, true);
putenv("HARALDS_DATA_DIR=$dst");
require dirname(__DIR__) . '/server/lib.php';

if (!is_dir($dst)) mkdir($dst, 0775, true);

// ── Calendar ─────────────────────────────────────────────────

function guess_category($title, $note) {
  $t = mb_strtolower($title);
  if (preg_match('/^blok \d|eksamensuge|læseuge|mellemuge|ferie|tilmeld|instruktorat|studiestart(?!sfest)|kursus/u', $t)) return 'studie';
  if (preg_match('/haralds|harald bohr|bestyrelse/u', $t)) return 'foreningen';
  if (preg_match('/lecture|forelæsning|kollokvi|fagråd|didaktik|karriere|mc by night|an0|competition|oplæg|foredrag|workshop/u', $t)) return 'fagligt';
  if (preg_match('/zfc|mfb|mob\b|fredagsbar|frebar|fest|revy|galla|rustur|fut\b|skitur|tur\b|hyttetur|julefrokost|juleklip|madsøster|korollar|café|cafe|festival|eurovision|kage|løb|snapse|oslo|vejleder|hegnet|quiz/u', $t)) return 'socialt';
  return 'andet';
}

// [date, time or ''] from "2025-09-05" / "2025-09-05T12:00:00", or null.
// Recurring typos in the old CSV, fixed on import.
function fix_typos($text) {
  return strtr($text, [
    'tildmeld' => 'tilmeld', 'Tildmeld' => 'Tilmeld', 'tilmeldig ' => 'tilmelding ',
    'Kariereraften' => 'Karriereaften', 'Karriereraften' => 'Karriereaften',
    'Forbedredelse' => 'Forberedelse', 'Lørdagsforesilling' => 'Lørdagsforestilling',
    'Generelprøve' => 'Generalprøve', 'Tilmeldelse' => 'Tilmelding',
  ]);
}

function parse_when($s) {
  if (preg_match('/^(\d{4}-\d{2}-\d{2})(?:T(\d{2}):(\d{2})(?::\d{2})?)?$/', $s, $m)) {
    return [$m[1], isset($m[2]) ? "$m[2]:$m[3]" : ''];
  }
  return null;
}

function add_days($iso, $days) {
  return (new DateTime($iso))->modify(($days >= 0 ? '+' : '') . $days . ' day')->format('Y-m-d');
}

$csvPath = "$src/data/calendar.csv";
$events = [];
$warnings = [];
$handle = fopen($csvPath, 'r');
if ($handle === false) {
  fwrite(STDERR, "Can't read $csvPath\n");
  exit(1);
}
$lineNo = 0;
while (($line = fgets($handle)) !== false) {
  $lineNo++;
  $trimmed = trim($line);
  if ($lineNo === 1 || $trimmed === '' || str_starts_with($trimmed, '//')) continue;
  $cols = array_map(fn($c) => trim(trim($c), '"'), str_getcsv($trimmed, ',', '"', ''));
  // A quoted field after ", " keeps its quotes in str_getcsv; trimmed above.
  [$title, $startRaw, $endRaw, $note] = array_pad($cols, 4, '');
  if (count($cols) > 4) $note = implode(', ', array_slice($cols, 3));
  $start = parse_when($startRaw);
  if ($title === '' || $start === null) {
    $warnings[] = "line $lineNo skipped: $trimmed";
    continue;
  }
  $end = $endRaw === '' ? null : parse_when($endRaw);
  if ($endRaw !== '' && $end === null) {
    // The description was put in the Slut column.
    $note = trim($endRaw . ($note !== '' ? " $note" : ''));
    $end = null;
  }
  $title = fix_typos($title);
  $note = fix_typos($note);
  [$date, $startTime] = $start;
  $endDate = $date;
  $endTime = '';
  if ($end !== null) {
    [$eDate, $eTime] = $end;
    if ($startTime === '') {
      // All day: a bare end date is exclusive (FullCalendar), a date-time
      // end ("2025-10-19T23:00") names the last day.
      $endDate = $eTime === '' ? add_days($eDate, -1) : $eDate;
    } else {
      $endDate = $eDate;
      $endTime = $eTime;
    }
    if ($endDate < $date) $endDate = $date;
  }
  $id = substr(sha1("$title|$startRaw"), 0, 12);
  $n = 2;
  while (isset($events[$id])) $id = substr(sha1("$title|$startRaw|" . $n++), 0, 12);
  $events[$id] = [
    'id' => $id, 'date' => $date, 'endDate' => $endDate, 'start' => $startTime, 'end' => $endTime,
    'title' => $title, 'category' => guess_category($title, $note), 'location' => '', 'note' => $note,
  ];
}
fclose($handle);
$events = array_values($events);
usort($events, fn($a, $b) => [$a['date'], $a['start']] <=> [$b['date'], $b['start']]);
foreach ($events as $ev) {
  if (!valid_calendar_event($ev)) $warnings[] = 'invalid event: ' . json_encode($ev, JSON_UNESCAPED_UNICODE);
}

// ── Documents ────────────────────────────────────────────────
// Titles as the old Generalforsamling page listed them, newest first.
$known = [
  'vedtaegter2024.pdf' => ['vedtaegter', 'Vedtægter 2024'],
  'referat2025.pdf' => ['referat', 'Generalforsamling 2025'],
  'referat2024.pdf' => ['referat', 'Generalforsamling 2024'],
  'referat2023.pdf' => ['referat', 'Generalforsamling 2023'],
  'referat2022.pdf' => ['referat', 'Generalforsamling 2022'],
  'referat2021.pdf' => ['referat', 'Generalforsamling 2021'],
  'referat2020.pdf' => ['referat', 'Generalforsamling 2020'],
  'referat2019.pdf' => ['referat', 'Generalforsamling 2019'],
  'referat2018.pdf' => ['referat', 'Generalforsamling 2018'],
  'referat2017.pdf' => ['referat', 'Generalforsamling 2017'],
  'referat-nov2016.pdf' => ['referat', 'Ekstraordinær generalforsamling november 2016'],
  'referat-sep2016.pdf' => ['referat', 'Stiftende generalforsamling september 2016'],
];
$documents = [];
if (!is_dir("$dst/files")) mkdir("$dst/files", 0775, true);
foreach ($known as $file => [$section, $title]) {
  $from = "$src/public/files/$file";
  if (!is_file($from)) {
    $warnings[] = "missing $from";
    continue;
  }
  copy($from, "$dst/files/$file");
  $documents[] = [
    'id' => substr(sha1($file), 0, 12), 'section' => $section, 'title' => $title,
    'file' => $file, 'uploadedAt' => date('Y-m-d', filemtime($from)),
  ];
}
foreach (glob("$src/public/files/*.pdf") as $from) {
  if (!isset($known[basename($from)])) $warnings[] = 'not imported (unknown file): ' . basename($from);
}

// ── Write ────────────────────────────────────────────────────
foreach (['calendar.json' => ['events' => $events], 'documents.json' => ['documents' => $documents]] as $name => $doc) {
  if (is_file("$dst/$name") && !$force) {
    $warnings[] = "$name exists, not overwritten (use --force)";
    continue;
  }
  store_write($name, $doc);
  echo "Wrote $dst/$name\n";
}
regenerate();

$counts = array_count_values(array_column($events, 'category'));
echo count($events) . " events (" . implode(', ', array_map(fn($k, $v) => "$k $v", array_keys($counts), $counts)) . "), "
  . count($documents) . " documents\n";
foreach ($warnings as $w) echo "WARNING: $w\n";
