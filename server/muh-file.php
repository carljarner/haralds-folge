<?php
// The MUH archive's pictures and PDFs (lib.php "MUH archive"):
//   GET /muh-file.php?f=<path under DATA_DIR/muh/files>&t=<token>
// The token comes from api.php's muh_read, which needs a password. Only
// the archive's own file types are served, never anything outside its
// folder. Moved to the web root by server/Dockerfile.

require __DIR__ . '/lib.php';

function muh_file_fail($code) {
  http_response_code($code);
  header('Content-Type: text/plain; charset=utf-8');
  header('Cache-Control: no-store');
  echo $code === 403 ? "403 Forbidden\n" : "404 Not Found\n";
  exit;
}

if (!muh_token_valid($_GET['t'] ?? null)) muh_file_fail(403);

$rel = $_GET['f'] ?? '';
$types = [
  'jpg' => 'image/jpeg', 'jpeg' => 'image/jpeg', 'png' => 'image/png', 'gif' => 'image/gif',
  'pdf' => 'application/pdf', 'zip' => 'application/zip',
  'xlsx' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
];
// Plain relative paths in the three top folders, no dot segments.
if (!is_string($rel) || !preg_match('#^(uploads|profil|plugin)(/[^/\x00-\x1f]+)+$#u', $rel) || preg_match('#(^|/)\.#', $rel)) {
  muh_file_fail(404);
}
$ext = strtolower(pathinfo($rel, PATHINFO_EXTENSION));
if (!isset($types[$ext])) muh_file_fail(404);

$base = realpath(muh_dir() . '/files');
$file = $base ? realpath($base . '/' . $rel) : false;
if (!$file || !str_starts_with($file, $base . '/') || !is_file($file)) muh_file_fail(404);

header('Content-Type: ' . $types[$ext]);
header('Content-Length: ' . filesize($file));
header('X-Content-Type-Options: nosniff');
// Private: never kept by a shared cache. A day is fine, the files never change.
header('Cache-Control: private, max-age=86400');
$name = str_replace(['"', '\\'], '', basename($file));
$inline = in_array($ext, ['jpg', 'jpeg', 'png', 'gif', 'pdf'], true);
header('Content-Disposition: ' . ($inline ? 'inline' : 'attachment') . '; filename="' . $name . '"');
readfile($file);
