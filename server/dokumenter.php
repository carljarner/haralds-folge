<?php
// dokumenter.folge.dk: the association's file archive (referater,
// regnskaber, old vedtægter, FAMØS issues). Replaces the h5ai file browser
// it had on Simply with one plain, Danish folder page in Haralds' design.
//
// Apache (server/apache-site.conf, the dokumenter vhost) serves the files
// themselves straight from DATA_DIR/dokumenter and sends every request for
// a folder here; server/dev-router.php does the same locally. The Dockerfile
// puts this file in /var/www, outside the web root, so haralds.folge.dk
// can't reach it. Old h5ai addresses (/Regnskaber/Årsregnskab/...) keep
// working because they are just the folder paths.

declare(strict_types=1);
date_default_timezone_set('Europe/Copenhagen');

$dataDir = rtrim(getenv('HARALDS_DATA_DIR') ?: '/data', '/');
$root = realpath("$dataDir/dokumenter");

$path = rawurldecode((string) parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH));
$segments = array_values(array_filter(explode('/', $path), fn($s) => $s !== ''));

// Only real, visible folders inside the archive: no dot names (which also
// rules out ..), no NUL, and the resolved path must stay under the root.
$dir = false;
if ($root !== false && !str_contains($path, "\0")) {
  $hidden = array_filter($segments, fn($s) => $s[0] === '.');
  if (!$hidden) {
    $dir = realpath($root . '/' . implode('/', $segments));
    if ($dir !== false && $dir !== $root && !str_starts_with($dir, "$root/")) $dir = false;
    if ($dir !== false && !is_dir($dir)) $dir = false;
  }
}

function url_for(array $segments, bool $isDir) {
  $url = '/' . implode('/', array_map('rawurlencode', $segments));
  return $isDir && $segments ? "$url/" : $url;
}

function h($text) {
  return htmlspecialchars((string) $text, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

if ($dir === false) {
  http_response_code(404);
} elseif (!str_ends_with($path, '/')) {
  // Folder links work without the trailing slash, but relative links in
  // the page need it, so add it the way Apache's mod_dir would.
  header('Location: ' . url_for($segments, true), true, 301);
  exit;
}

// Sort key: case-insensitive natural order, with æ, ø, å after z in that
// order (byte order would give å, æ, ø).
function sort_key($name) {
  return strtr(mb_strtolower($name), ['æ' => '{1', 'ø' => '{2', 'å' => '{3']);
}

const MONTHS = ['jan.', 'feb.', 'mar.', 'apr.', 'maj', 'jun.', 'jul.', 'aug.', 'sep.', 'okt.', 'nov.', 'dec.'];

function format_date($time) {
  return date('j', $time) . '. ' . MONTHS[(int) date('n', $time) - 1] . ' ' . date('Y', $time);
}

function format_size($bytes) {
  if ($bytes < 1024) return "$bytes B";
  if ($bytes < 1024 * 1024) return number_format($bytes / 1024, 0, ',', '.') . ' kB';
  return number_format($bytes / 1024 / 1024, 1, ',', '.') . ' MB';
}

// What the listing shows: not dot names, links, or the code files Apache
// refuses to serve from /data (server/apache-haralds.conf).
function is_visible($dir, $name) {
  return $name[0] !== '.' && !is_link("$dir/$name")
    && !preg_match('/\.(php[0-9]?|phtml|phar|phps|cgi|pl)$/i', $name);
}

function visible_entries($dir) {
  $out = [];
  foreach (scandir($dir) ?: [] as $name) {
    if (!is_visible($dir, $name)) continue;
    $full = "$dir/$name";
    if (is_dir($full)) $out[] = ['name' => $name, 'dir' => true, 'time' => filemtime($full), 'count' => count(visible_names($full))];
    elseif (is_file($full)) $out[] = ['name' => $name, 'dir' => false, 'time' => filemtime($full), 'size' => filesize($full)];
  }
  usort($out, fn($a, $b) => ($b['dir'] <=> $a['dir']) ?: strnatcmp(sort_key($a['name']), sort_key($b['name'])));
  return $out;
}

function visible_names($dir) {
  return array_filter(scandir($dir) ?: [], fn($n) => is_visible($dir, $n));
}

// Inline icons drawn like the site's siteIcon() (16 px grid, stroked).
function icon(array $paths) {
  $d = implode('', array_map(fn($p) => '<path d="' . $p . '"/>', $paths));
  return '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' . $d . '</svg>';
}
$folderIcon = icon(['M1.5 4V13a.5.5 0 0 0 .5.5h12a.5.5 0 0 0 .5-.5V5.5a.5.5 0 0 0-.5-.5H8L6.5 3H2a.5.5 0 0 0-.5.5z']);
$fileIcon = icon(['M4 1.5h5.5L13 5v9.5H4z', 'M9.5 1.5V5H13', 'M6 9h5', 'M6 11.5h5']);

$title = $dir === false ? 'Ikke fundet' : ($segments ? end($segments) : 'Dokumenter');
$entries = $dir === false ? [] : visible_entries($dir);
header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-cache');
?>
<!DOCTYPE html>
<html lang="da">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="theme-color" content="#002d4a" />
  <title><?= h($title) ?> · Haralds Følges dokumenter</title>
  <link rel="stylesheet" href="/_haralds/css/style.css" />
  <link rel="stylesheet" href="/_haralds/css/pages.css" />
  <link rel="icon" href="/favicon.ico" />
</head>
<body>
  <header class="site-header">
    <a class="site-title" href="https://haralds.folge.dk/">Haralds Følge</a>
  </header>

  <main class="page-content hf-narrow">
<?php if ($segments): ?>
    <nav class="hf-crumbs" aria-label="Placering">
      <a href="/">Dokumenter</a>
<?php foreach ($segments as $i => $segment): ?>
      <span aria-hidden="true">/</span>
      <a href="<?= h(url_for(array_slice($segments, 0, $i + 1), true)) ?>"><?= h($segment) ?></a>
<?php endforeach; ?>
    </nav>
<?php endif; ?>
    <h1><?= h($title) ?></h1>

<?php if ($dir === false): ?>
    <section class="card hf-prose">
      <p>Mappen findes ikke. <a href="/">Gå til forsiden af arkivet</a>.</p>
    </section>
<?php elseif (!$entries): ?>
    <section class="card hf-prose">
      <p>Mappen er tom.</p>
    </section>
<?php else: ?>
    <section class="card hf-files-card">
      <table class="hf-files">
        <thead>
          <tr><th>Navn</th><th class="hf-files-date">Ændret</th><th class="hf-files-size">Størrelse</th></tr>
        </thead>
        <tbody>
<?php foreach ($entries as $e): $href = url_for([...$segments, $e['name']], $e['dir']); ?>
          <tr>
            <td><a class="hf-doc-link" href="<?= h($href) ?>"<?= $e['dir'] ? '' : ' target="_blank" rel="noopener"' ?>><?= $e['dir'] ? $folderIcon : $fileIcon ?><span><?= h($e['name']) ?></span></a></td>
            <td class="hf-files-date"><?= h(format_date($e['time'])) ?></td>
            <td class="hf-files-size"><?= h($e['dir'] ? ($e['count'] === 1 ? '1 element' : "{$e['count']} elementer") : format_size($e['size'])) ?></td>
          </tr>
<?php endforeach; ?>
        </tbody>
      </table>
    </section>
<?php endif; ?>
  </main>

  <footer class="site-footer">
    <div><a class="site-link" href="mailto:haralds@folge.dk">haralds@folge.dk</a></div>
    <div>Studenterforeningen Haralds Følge</div>
    <div>Matematik @ Københavns Universitet</div>
  </footer>
</body>
</html>
