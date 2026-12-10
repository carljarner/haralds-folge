<?php
// Router for PHP's built-in server, local development only (from the repo
// root):
//   HARALDS_DATA_DIR=./data ADMIN_PASSWORD=admin123 BESTYRELSE_PASSWORD=bestyrelse \
//     php -S localhost:8742 server/dev-router.php
// Mirrors server/apache-site.conf (keep the two in sync): old-site
// redirects, clean URLs, and the /data aliases.

$root = dirname(__DIR__);
$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
$query = parse_url($_SERVER['REQUEST_URI'], PHP_URL_QUERY);
$suffix = $query !== null && $query !== '' ? '?' . $query : '';
$dataDir = rtrim(getenv('HARALDS_DATA_DIR') ?: "$root/data", '/');
if ($dataDir[0] !== '/') $dataDir = "$root/" . ltrim($dataDir, './');

function dev_redirect($to) {
  header('Location: ' . $to, true, 301);
  exit;
}

function dev_serve($file, $type) {
  if (!is_file($file)) {
    http_response_code(404);
    echo "404 Not Found\n";
    exit;
  }
  header("Content-Type: $type");
  header('Cache-Control: no-cache');
  header('Last-Modified: ' . gmdate('D, d M Y H:i:s', filemtime($file)) . ' GMT');
  readfile($file);
  exit;
}

// The other two vhosts, by host name: browsers send *.localhost to this
// machine, so http://dokumenter.localhost:8742/ and
// http://famos.localhost:8742/ reach them.
function dev_static($file) {
  $types = ['pdf' => 'application/pdf', 'html' => 'text/html', 'htm' => 'text/html', 'css' => 'text/css',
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
  if ($hiddenOrCode) dev_serve('', '');
  dev_static("$dataDir/dokumenter$decoded");
}
if (str_starts_with($host, 'famos.')) {
  if ($hiddenOrCode) dev_serve('', '');
  $file = "$dataDir/famos$decoded";
  if (is_dir($file)) $file = rtrim($file, '/') . '/index.html';
  dev_static($file);
}

// Old PHP-site addresses.
if (preg_match('#^/foreningen/(generalforsamling|bestyrelse)(\.php)?/?$#', $path, $m)) dev_redirect('/' . $m[1]);
if (preg_match('#^/api/calendar_ical(\.php)?$#', $path)) dev_redirect('/calendar.ics');
if ($path === '/public/harald.png') dev_redirect('/img/harald.png');
if ($path === '/index.php') dev_redirect('/');
if (preg_match('#^/([a-z-]+)\.php$#', $path, $m) && is_file("$root/{$m[1]}.html")) dev_redirect('/' . $m[1]);

// The API and health check live in server/ here (the Dockerfile moves them
// to the web root). lib.php and regenerate.php are never served.
if ($path === '/api.php' || $path === '/health.php') {
  putenv("HARALDS_DATA_DIR=$dataDir");
  require __DIR__ . $path;
  return true;
}
if ($path === '/lib.php' || $path === '/regenerate.php') {
  http_response_code(404);
  return true;
}

// The /data aliases.
if (preg_match('#^/public/files/([a-z0-9][a-z0-9._-]*\.pdf)$#', $path, $m)) dev_serve("$dataDir/files/{$m[1]}", 'application/pdf');
if (preg_match('#^/js/(calendar|documents)-data\.js$#', $path, $m)) dev_serve("$dataDir/generated/{$m[1]}-data.js", 'text/javascript; charset=utf-8');
if ($path === '/calendar.ics') dev_serve("$dataDir/generated/calendar.ics", 'text/calendar; charset=utf-8');

// Clean URLs.
if (preg_match('#^/index(\.html)?$#', $path)) dev_redirect('/' . $suffix);
if (preg_match('#^/([a-z-]+)(\.html|/)$#', $path, $m) && is_file("$root/{$m[1]}.html")) dev_redirect('/' . $m[1] . $suffix);
if ($path === '/' || (preg_match('#^/([a-z-]+)$#', $path, $m) && is_file("$root/{$m[1]}.html"))) {
  dev_serve($path === '/' ? "$root/index.html" : "$root/{$m[1]}.html", 'text/html; charset=utf-8');
}
// Local data and planning are never served.
if (preg_match('#^/(data|plans|simply-export|server|scripts)(/|$)#', $path)) {
  http_response_code(404);
  return true;
}
if (!is_file($root . $path)) {
  http_response_code(404);
  echo "404 Not Found\n";
  return true;
}
return false;
