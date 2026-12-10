<?php
// Rebuilds DATA_DIR/generated/ (calendar-data.js, documents-data.js,
// calendar.ics) from the JSON files. Run by the container at start
// (server/Dockerfile), so a fresh deploy or a restored backup serves
// current files; api.php does the same after every save.
//   php server/regenerate.php        (HARALDS_DATA_DIR defaults to /data)
if (PHP_SAPI !== 'cli') {
  http_response_code(404);
  exit;
}
require __DIR__ . '/lib.php';
$ok = regenerate();
fwrite($ok ? STDOUT : STDERR, ($ok ? 'Regenerated ' : 'FAILED to regenerate ') . data_dir() . "/generated\n");
exit($ok ? 0 : 1);
