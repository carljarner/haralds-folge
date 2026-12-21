<?php
// Router for PHP's built-in server, local development only (from the repo
// root):
//   HARALDS_DATA_DIR=./data ADMIN_PASSWORD=admin-test-123 BESTYRELSE_PASSWORD=bestyrelse-test \
//     php -S localhost:8742 server/dev-router.php
// Mirrors server/apache-site.conf (keep the two in sync): old-site
// redirects, clean URLs, the /data aliases and the two archive vhosts.
// php -S doesn't read server/php.ini, so uploads over 2 MB fail locally
// unless you add -d upload_max_filesize=21M -d post_max_size=22M.

$root = dirname(__DIR__);
$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
$query = parse_url($_SERVER['REQUEST_URI'], PHP_URL_QUERY);
$suffix = $query !== null && $query !== '' ? '?' . $query : '';
$dataDir = rtrim(getenv('HARALDS_DATA_DIR') ?: "$root/data", '/');
if ($dataDir[0] !== '/') $dataDir = "$root/" . preg_replace('#^\./#', '', $dataDir);

function dev_redirect($to) {
  header('Location: ' . $to, true, 301);
  exit;
}

function dev_status($code) {
  http_response_code($code);
  echo $code === 403 ? "403 Forbidden\n" : "404 Not Found\n";
  exit;
}

function dev_serve($file, $type) {
  if (!is_file($file)) dev_status(404);
  header("Content-Type: $type");
  header('Cache-Control: no-cache');
  header('Last-Modified: ' . gmdate('D, d M Y H:i:s', filemtime($file)) . ' GMT');
  readfile($file);
  exit;
}

// The other two vhosts, by host name: browsers send *.localhost to this
// machine, so http://dokumenter.localhost:8742/ and
// http://famos.localhost:8742/ reach them.
// $charset: famos' vhost has AddDefaultCharset utf-8 (its old pages
// carry none).
function dev_static($file, $charset = false) {
  $html = $charset ? 'text/html; charset=utf-8' : 'text/html';
  $types = ['pdf' => 'application/pdf', 'html' => $html, 'htm' => $html, 'css' => 'text/css',
    'png' => 'image/png', 'jpg' => 'image/jpeg', 'gif' => 'image/gif', 'svg' => 'image/svg+xml', 'ico' => 'image/x-icon'];
  $ext = strtolower(pathinfo($file, PATHINFO_EXTENSION));
  dev_serve($file, $types[$ext] ?? 'application/octet-stream');
}
$host = strtolower(preg_replace('/:\d+$/', '', $_SERVER['HTTP_HOST'] ?? ''));
$decoded = rawurldecode($path);
$hiddenOrCode = preg_match('#(^|/)\.#', $decoded) || preg_match('#\.(php[0-9]?|phtml|phar|phps|cgi|pl)$#i', $decoded);
if (str_starts_with($host, 'dokumenter.')) {
  if (preg_match('#^/_haralds/css/([a-z]+\.css)$#', $path, $m)) dev_serve("$root/css/{$m[1]}", 'text/css');
  if (preg_match('#^/_haralds/fonts/computer-modern/([A-Za-z-]+\.woff2)$#', $path, $m)) dev_serve("$root/fonts/computer-modern/{$m[1]}", 'font/woff2');
  if ($path === '/favicon.ico') dev_static("$root/favicon.ico");
  if (is_dir("$dataDir/dokumenter$decoded")) {
    putenv("HARALDS_DATA_DIR=$dataDir");
    require __DIR__ . '/dokumenter.php';
    return true;
  }
  if ($hiddenOrCode) dev_status(403);
  dev_static("$dataDir/dokumenter$decoded");
}
if (str_starts_with($host, 'famos.')) {
  if ($hiddenOrCode) dev_status(403);
  $file = "$dataDir/famos$decoded";
  if (is_dir($file)) {
    // Apache's mod_dir: a folder gets its trailing slash; without an
    // index.html it is 403 (Options None).
    if (!str_ends_with($path, '/')) dev_redirect($path . '/' . $suffix);
    $file .= 'index.html';
    if (!is_file($file)) dev_status(403);
  }
  dev_static($file, true);
}

// Old PHP-site addresses (Apache keeps the query string on these too).
if (preg_match('#^/foreningen/(generalforsamling|bestyrelse)(\.php)?/?$#', $path, $m)) dev_redirect('/' . $m[1] . $suffix);
if (preg_match('#^/api/calendar_ical(\.php)?$#', $path)) dev_redirect('/calendar.ics' . $suffix);
if ($path === '/public/harald.png') dev_redirect('/img/harald.png' . $suffix);
if ($path === '/index.php') dev_redirect('/' . $suffix);
if (preg_match('#^/([a-z-]+)\.php$#', $path, $m) && is_file("$root/{$m[1]}.html")) dev_redirect('/' . $m[1] . $suffix);

// The API, the MUH archive's file server and the health check live in
// server/ here (the Dockerfile moves them to the web root). lib.php and
// regenerate.php are never served.
if ($path === '/api.php' || $path === '/health.php' || $path === '/muh-file.php') {
  putenv("HARALDS_DATA_DIR=$dataDir");
  require __DIR__ . $path;
  return true;
}
if ($path === '/lib.php' || $path === '/regenerate.php') dev_status(403);

// The /data aliases.
if (preg_match('#^/public/files/([a-z0-9][a-z0-9._-]*\.pdf)$#', $path, $m)) dev_serve("$dataDir/files/{$m[1]}", 'application/pdf');
if (preg_match('#^/js/(calendar|academic|documents)-data\.js$#', $path, $m)) dev_serve("$dataDir/generated/{$m[1]}-data.js", 'text/javascript; charset=utf-8');
if ($path === '/calendar.ics') dev_serve("$dataDir/generated/calendar.ics", 'text/calendar; charset=utf-8');

// Clean URLs.
if (preg_match('#^/index(\.html)?$#', $path)) dev_redirect('/' . $suffix);
if (preg_match('#^/([a-z-]+)(\.html|/)$#', $path, $m) && is_file("$root/{$m[1]}.html")) dev_redirect('/' . $m[1] . $suffix);
if ($path === '/' || (preg_match('#^/([a-z-]+)$#', $path, $m) && is_file("$root/{$m[1]}.html"))) {
  dev_serve($path === '/' ? "$root/index.html" : "$root/{$m[1]}.html", 'text/html; charset=utf-8');
}
// Only what the image holds is served: never local data, planning, the
// server folder, docs or dotfiles (.dockerignore and the Dockerfile keep
// them out).
if (preg_match('#^/(data|plans|simply-export|server)(/|$)#', $path)
    || preg_match('#(^|/)\.|\.md$|^/docker-compose\.yml$#', $decoded)) {
  dev_status(404);
}
if (!is_file($root . $path)) dev_status(404);
return false;
