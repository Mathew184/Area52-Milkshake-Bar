<?php
/**
 * Area 52 Milkshake Bar · "Save Santa" owner page
 * ---------------------------------------------------------------------------
 * Open https://your-website/admin/ , log in and update the numbers.
 * Saving writes ../data/santa-tracker.json, which santa.html shows to visitors.
 * Needs PHP 7.4 or newer (standard on cPanel hosting). No database required.
 */
declare(strict_types=1);

const A52_DATA_FILE     = __DIR__ . '/../data/santa-tracker.json';
const A52_PASSWORD_FILE = __DIR__ . '/owner-password.php';
const A52_STATE_DIR     = __DIR__ . '/state';
const A52_MAX_ATTEMPTS  = 5;      // wrong passwords allowed before a pause
const A52_LOCK_SECONDS  = 900;    // the pause lasts 15 minutes
const A52_IDLE_SECONDS  = 28800;  // stay logged in for up to 8 idle hours
const A52_GUARD         = "<?php http_response_code(404); exit; ?>\n";
const A52_SHAKES        = 6;
const A52_DEFAULTS      = '{"goal":200,"nice":0,"naughty":0,"deadline":"2026-12-24T23:59:00+02:00","updatedAt":null,"sampleShakes":true,"shakes":[{"name":"Candy Cane Comet","description":"Peppermint and vanilla, swirled with crushed candy cane.","price":"","list":"nice","theme":"candycane","look":{"shake":"#ffd2dc","drip":"#e3193f","straw":"#e3193f","top":"top-candycane"}},{"name":"Reindeer Red Velvet","description":"Red velvet cake shake with a cream cheese drizzle and holly on top.","price":"","list":"nice","theme":"redvelvet","look":{"shake":"#c81d3a","drip":"#fff3ea","straw":"#b8ff3c","top":"top-holly"}},{"name":"Snowball Supernova","description":"Vanilla, marshmallow and white chocolate snow.","price":"","list":"nice","theme":"snowball","look":{"shake":"#e6f3ff","drip":"#7fcfff","straw":"#8b5cf6","top":"top-snow"}},{"name":"Lump of Coal","description":"Dark chocolate and cookie crumble, for earthlings who have been a little naughty.","price":"","list":"naughty","theme":"coal","look":{"shake":"#4a3a40","drip":"#120c12","straw":"#ff3d9a","top":"top-coal"}},{"name":"Gingerbread Getaway","description":"Spiced gingerbread and caramel, with a runaway gingerbread man.","price":"","list":"naughty","theme":"gingerbread","look":{"shake":"#c8874a","drip":"#7a3f16","straw":"#b8ff3c","top":"top-gingerbread"}},{"name":"Santa Hat Heist","description":"Strawberries and cream, wearing Santa\'s stolen hat.","price":"","list":"naughty","theme":"santahat","look":{"shake":"#ff7a95","drip":"#fff6ee","straw":"#b8ff3c","top":"top-santahat"}}]}';
const A52_THEMES = [
    'candycane'   => ['label' => 'Candy cane',   'shake' => '#ffd2dc', 'drip' => '#e3193f', 'straw' => '#e3193f', 'top' => 'top-candycane'],
    'redvelvet'   => ['label' => 'Red velvet',   'shake' => '#c81d3a', 'drip' => '#fff3ea', 'straw' => '#b8ff3c', 'top' => 'top-holly'],
    'snowball'    => ['label' => 'Snowball',     'shake' => '#e6f3ff', 'drip' => '#7fcfff', 'straw' => '#8b5cf6', 'top' => 'top-snow'],
    'mintchoc'    => ['label' => 'Mint choc',    'shake' => '#8eeaa9', 'drip' => '#3b1f14', 'straw' => '#e3193f', 'top' => 'top-mint'],
    'gingerbread' => ['label' => 'Gingerbread',  'shake' => '#c8874a', 'drip' => '#7a3f16', 'straw' => '#b8ff3c', 'top' => 'top-gingerbread'],
    'santahat'    => ['label' => 'Santa hat',    'shake' => '#ff7a95', 'drip' => '#fff6ee', 'straw' => '#b8ff3c', 'top' => 'top-santahat'],
    'goldstar'    => ['label' => 'Golden star',  'shake' => '#f3d28b', 'drip' => '#d9a92e', 'straw' => '#ff3d9a', 'top' => 'top-star'],
    'coal'        => ['label' => 'Lump of coal', 'shake' => '#4a3a40', 'drip' => '#120c12', 'straw' => '#ff3d9a', 'top' => 'top-coal'],
];

/* ---------- security headers + session ---------- */
$a52_https = (!empty($_SERVER['HTTPS']) && strtolower((string) $_SERVER['HTTPS']) !== 'off')
    || (isset($_SERVER['SERVER_PORT']) && (int) $_SERVER['SERVER_PORT'] === 443);
$a52_nonce = base64_encode(random_bytes(16));
header('X-Frame-Options: DENY');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: same-origin');
header('Cache-Control: no-store, max-age=0');
header('X-Robots-Tag: noindex, nofollow');
header("Content-Security-Policy: default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; script-src 'nonce-{$a52_nonce}'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'");

$a52_cookie_path = rtrim(str_replace('\\', '/', dirname((string) ($_SERVER['SCRIPT_NAME'] ?? '/admin/index.php'))), '/') . '/';
ini_set('session.use_strict_mode', '1');
ini_set('session.use_only_cookies', '1');
session_name('a52owner');
session_set_cookie_params(['lifetime' => 0, 'path' => $a52_cookie_path, 'secure' => $a52_https, 'httponly' => true, 'samesite' => 'Strict']);
session_start();
if (empty($_SESSION['csrf'])) {
    $_SESSION['csrf'] = bin2hex(random_bytes(32));
}

/* ---------- helpers ---------- */
function a52_h($value): string
{
    return htmlspecialchars((string) $value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

function a52_write(string $file, string $contents): bool
{
    $dir = dirname($file);
    if (!is_dir($dir) && !@mkdir($dir, 0755, true)) {
        return false;
    }
    $tmp = $dir . '/.tmp-' . bin2hex(random_bytes(6));
    if (@file_put_contents($tmp, $contents, LOCK_EX) === false) {
        return false;
    }
    if (!@rename($tmp, $file)) {
        @unlink($tmp);
        return false;
    }
    @chmod($file, 0644);
    return true;
}

/** Private files are PHP files that print nothing when opened in a browser. */
function a52_read_private(string $file): array
{
    if (!is_file($file)) {
        return [];
    }
    $raw = (string) @file_get_contents($file);
    $pos = strpos($raw, "\n");
    $data = $pos === false ? null : json_decode(substr($raw, $pos + 1), true);
    return is_array($data) ? $data : [];
}

function a52_write_private(string $file, array $data): bool
{
    return a52_write($file, A52_GUARD . json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE));
}

function a52_defaults(): array
{
    $d = json_decode(A52_DEFAULTS, true);
    return is_array($d) ? $d : ['goal' => 200, 'nice' => 0, 'naughty' => 0, 'deadline' => '2026-12-24T23:59:00+02:00', 'updatedAt' => null, 'sampleShakes' => true, 'shakes' => []];
}

function a52_load(): array
{
    $saved = is_file(A52_DATA_FILE) ? json_decode((string) @file_get_contents(A52_DATA_FILE), true) : null;
    $data = array_replace(a52_defaults(), is_array($saved) ? $saved : []);
    $shakes = is_array($data['shakes'] ?? null) ? array_values($data['shakes']) : [];
    $fallback = a52_defaults()['shakes'];
    for ($i = 0; $i < A52_SHAKES; $i++) {
        $shakes[$i] = is_array($shakes[$i] ?? null) ? $shakes[$i] : ($fallback[$i] ?? ['name' => '', 'description' => '', 'price' => '', 'list' => 'nice', 'theme' => 'candycane']);
    }
    $data['shakes'] = array_slice($shakes, 0, A52_SHAKES);
    return $data;
}

function a52_clean_text($value, int $max): string
{
    $s = is_string($value) ? $value : '';
    if (!preg_match('//u', $s)) {
        return '';
    }
    $s = (string) preg_replace('/[\x00-\x1F\x7F]+/u', ' ', $s);
    $s = trim((string) preg_replace('/\s+/u', ' ', $s));
    if (function_exists('mb_substr')) {
        return mb_substr($s, 0, $max, 'UTF-8');
    }
    return strlen($s) > $max ? substr($s, 0, $max) : $s;
}

function a52_now(): string
{
    return (new DateTime('now', new DateTimeZone('Africa/Johannesburg')))->format('c');
}

function a52_when(?string $iso): string
{
    if (!$iso) {
        return 'never';
    }
    try {
        $d = new DateTime($iso);
        $d->setTimezone(new DateTimeZone('Africa/Johannesburg'));
        return $d->format('D j M, H:i');
    } catch (Exception $e) {
        return 'unknown';
    }
}

function a52_redirect(string $flash = ''): void
{
    if ($flash !== '') {
        $_SESSION['flash'] = $flash;
    }
    $self = strtok((string) ($_SERVER['REQUEST_URI'] ?? './'), '?');
    header('Location: ' . ($self ?: './'), true, 303);
    exit;
}

/* ---------- login protection ---------- */
function a52_client(): string
{
    return hash('sha256', (string) ($_SERVER['REMOTE_ADDR'] ?? 'unknown') . '|area52');
}

function a52_attempts(): array
{
    $all = a52_read_private(A52_STATE_DIR . '/attempts.php');
    foreach ($all as $key => $row) {
        if (!is_array($row) || (int) ($row['last'] ?? 0) < time() - A52_LOCK_SECONDS) {
            unset($all[$key]);
        }
    }
    return $all;
}

function a52_wait_seconds(): int
{
    $me = a52_attempts()[a52_client()] ?? null;
    if (!$me || (int) $me['count'] < A52_MAX_ATTEMPTS) {
        return 0;
    }
    return max(0, (int) $me['last'] + A52_LOCK_SECONDS - time());
}

function a52_failed(): int
{
    $all = a52_attempts();
    $key = a52_client();
    $count = (int) ($all[$key]['count'] ?? 0) + 1;
    $all[$key] = ['count' => $count, 'last' => time()];
    a52_write_private(A52_STATE_DIR . '/attempts.php', $all);
    return $count;
}

function a52_forget_failures(): void
{
    $all = a52_attempts();
    unset($all[a52_client()]);
    a52_write_private(A52_STATE_DIR . '/attempts.php', $all);
}

function a52_password(): array
{
    $p = a52_read_private(A52_PASSWORD_FILE);
    return ['hash' => (string) ($p['hash'] ?? ''), 'mustChange' => !empty($p['mustChange'])];
}

/* ---------- who is here? ---------- */
$a52_logged_in = !empty($_SESSION['owner']) && (time() - (int) ($_SESSION['seen'] ?? 0)) < A52_IDLE_SECONDS;
if (!empty($_SESSION['owner']) && !$a52_logged_in) {
    $_SESSION = ['csrf' => bin2hex(random_bytes(32)), 'flash' => 'expired'];
    session_regenerate_id(true);
}
if ($a52_logged_in) {
    $_SESSION['seen'] = time();
}
$a52_pw = a52_password();
$a52_errors = [];
$a52_form = null; // the owner's typed values, shown again if something needs fixing

/* ---------- handle the forms ---------- */
$a52_action = ($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST' ? (string) ($_POST['action'] ?? '') : '';
if ($a52_action !== '' && (!isset($_POST['csrf']) || !is_string($_POST['csrf']) || !hash_equals((string) $_SESSION['csrf'], $_POST['csrf']))) {
    $a52_errors[] = 'This page was open for a long time, so we couldn’t trust that request. Please try again.';
    $a52_action = '';
}

if ($a52_action === 'login') {
    $wait = a52_wait_seconds();
    if ($a52_pw['hash'] === '') {
        $a52_errors[] = 'No owner password is set up yet. Upload the owner-password.php file that came with the website.';
    } elseif ($wait > 0) {
        $a52_errors[] = 'Too many wrong passwords. For safety, please wait ' . (int) ceil($wait / 60) . ' minutes and try again.';
    } elseif (password_verify((string) ($_POST['password'] ?? ''), $a52_pw['hash'])) {
        a52_forget_failures();
        session_regenerate_id(true);
        $_SESSION['owner'] = true;
        $_SESSION['seen'] = time();
        $_SESSION['csrf'] = bin2hex(random_bytes(32));
        a52_redirect('welcome');
    } else {
        $count = a52_failed();
        usleep(400000);
        $left = A52_MAX_ATTEMPTS - $count;
        $a52_errors[] = $left > 0
            ? 'That password isn’t right. ' . $left . ($left === 1 ? ' try' : ' tries') . ' left before a short pause.'
            : 'Too many wrong passwords. For safety, please wait 15 minutes and try again.';
    }
}

if ($a52_action === 'logout') {
    $_SESSION = [];
    if (ini_get('session.use_cookies')) {
        setcookie(session_name(), '', ['expires' => time() - 3600, 'path' => $a52_cookie_path, 'secure' => $a52_https, 'httponly' => true, 'samesite' => 'Strict']);
    }
    session_destroy();
    session_start();
    session_regenerate_id(true);
    $_SESSION['csrf'] = bin2hex(random_bytes(32));
    a52_redirect('bye');
}

if ($a52_action === 'password') {
    if (!$a52_logged_in) {
        $a52_errors[] = 'Please log in first.';
    } else {
        $current = (string) ($_POST['current'] ?? '');
        $new = (string) ($_POST['new'] ?? '');
        $confirm = (string) ($_POST['confirm'] ?? '');
        if (!password_verify($current, $a52_pw['hash'])) {
            $a52_errors[] = 'Your current password isn’t right.';
        } elseif (strlen($new) < 10) {
            $a52_errors[] = 'Please choose a new password with at least 10 characters.';
        } elseif ($new !== $confirm) {
            $a52_errors[] = 'The two new passwords don’t match.';
        } elseif (hash_equals($current, $new)) {
            $a52_errors[] = 'Please choose a password that’s different from the current one.';
        } elseif (!a52_write_private(A52_PASSWORD_FILE, ['hash' => password_hash($new, PASSWORD_DEFAULT), 'mustChange' => false, 'changedAt' => a52_now()])) {
            $a52_errors[] = 'Couldn’t save the new password. Your hosting may not let PHP write to the admin folder.';
        } else {
            session_regenerate_id(true);
            a52_redirect('password');
        }
    }
}

if ($a52_action === 'save') {
    if (!$a52_logged_in) {
        $a52_errors[] = 'Please log in first.';
    } elseif ($a52_pw['mustChange']) {
        $a52_errors[] = 'Please choose your own password before making changes.';
    } else {
        $data = a52_load();
        $int = function (string $key, int $min, int $max, string $label) use (&$a52_errors): int {
            $value = filter_var(trim((string) ($_POST[$key] ?? '')), FILTER_VALIDATE_INT, ['options' => ['min_range' => $min, 'max_range' => $max]]);
            if ($value === false) {
                $a52_errors[] = $label . ' must be a whole number between ' . number_format($min) . ' and ' . number_format($max) . '.';
                return $min;
            }
            return (int) $value;
        };
        $nice = $int('nice', 0, 1000000, 'Nice shakes sold');
        $naughty = $int('naughty', 0, 1000000, 'Naughty shakes sold');
        $goal = $int('goal', 1, 100000, 'The goal');

        $date = (string) ($_POST['deadline_date'] ?? '');
        $time = (string) ($_POST['deadline_time'] ?? '23:59');
        $deadline = (string) ($data['deadline'] ?? '');
        if (preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $date, $m) && checkdate((int) $m[2], (int) $m[3], (int) $m[1]) && preg_match('/^([01]\d|2[0-3]):([0-5]\d)$/', $time)) {
            $deadline = $date . 'T' . $time . ':00+02:00';
        } else {
            $a52_errors[] = 'Please enter a valid end date and time for the mission.';
        }

        $shakes = [];
        $names = (array) ($_POST['shake_name'] ?? []);
        $descs = (array) ($_POST['shake_desc'] ?? []);
        $prices = (array) ($_POST['shake_price'] ?? []);
        $lists = (array) ($_POST['shake_list'] ?? []);
        $looks = (array) ($_POST['shake_theme'] ?? []);
        for ($i = 0; $i < A52_SHAKES; $i++) {
            $name = a52_clean_text($names[$i] ?? '', 40);
            $desc = a52_clean_text($descs[$i] ?? '', 140);
            $priceRaw = preg_replace('/\s+/', '', a52_clean_text($prices[$i] ?? '', 12));
            $price = '';
            if ($priceRaw !== '') {
                if (preg_match('/^[Rr]?(\d{1,4})(?:[.,](\d{1,2}))?$/', (string) $priceRaw, $pm)) {
                    $price = 'R' . $pm[1] . (isset($pm[2]) && $pm[2] !== '' ? '.' . str_pad($pm[2], 2, '0') : '');
                } else {
                    $a52_errors[] = 'Shake ' . ($i + 1) . ': the price should look like R75 (or leave it empty).';
                }
            }
            $list = ($lists[$i] ?? '') === 'naughty' ? 'naughty' : 'nice';
            $theme = is_string($looks[$i] ?? null) && isset(A52_THEMES[$looks[$i]]) ? $looks[$i] : 'candycane';
            if ($name === '') {
                $a52_errors[] = 'Shake ' . ($i + 1) . ' needs a name.';
            }
            $t = A52_THEMES[$theme];
            $shakes[] = [
                'name' => $name, 'description' => $desc, 'price' => $price, 'list' => $list, 'theme' => $theme,
                'look' => ['shake' => $t['shake'], 'drip' => $t['drip'], 'straw' => $t['straw'], 'top' => $t['top']],
            ];
        }

        $sample = true;
        $defaultShakes = a52_defaults()['shakes'];
        foreach ($shakes as $i => $s) {
            if (($defaultShakes[$i]['name'] ?? null) !== $s['name'] || ($defaultShakes[$i]['description'] ?? null) !== $s['description']) {
                $sample = false;
            }
        }

        $new = [
            'goal' => $goal, 'nice' => $nice, 'naughty' => $naughty, 'deadline' => $deadline,
            'updatedAt' => a52_now(), 'sampleShakes' => $sample, 'shakes' => $shakes,
        ];
        if ($a52_errors) {
            $a52_form = $new;
        } elseif (!a52_write(A52_DATA_FILE, json_encode($new, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) . "\n")) {
            $a52_errors[] = 'Couldn’t save. Your hosting may not let PHP write to the “data” folder. Ask your host to make it writable.';
            $a52_form = $new;
        } else {
            $history = a52_read_private(A52_STATE_DIR . '/history.php');
            $history[] = ['at' => $new['updatedAt'], 'nice' => $nice, 'naughty' => $naughty, 'goal' => $goal];
            a52_write_private(A52_STATE_DIR . '/history.php', array_slice($history, -40));
            a52_redirect('saved');
        }
    }
}

$a52_flash = (string) ($_SESSION['flash'] ?? '');
unset($_SESSION['flash']);
$a52_pw = a52_password();
$a52_view = !$a52_logged_in ? 'login' : ($a52_pw['mustChange'] ? 'setup' : 'dashboard');
$a52_data = $a52_form ?? a52_load();
$a52_saved = a52_load();
$a52_deadline_date = substr((string) $a52_data['deadline'], 0, 10);
$a52_deadline_time = substr((string) $a52_data['deadline'], 11, 5);
$a52_net = (int) $a52_data['nice'] - (int) $a52_data['naughty'];
?><!DOCTYPE html>
<html lang="en-ZA">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<meta name="theme-color" content="#07061a">
<title>Owner dashboard · Area 52 Save Santa</title>
<link rel="icon" href="../assets/img/favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=DM+Sans:ital,opsz,wght@0,9..40,400..800;1,9..40,400&amp;family=Unbounded:wght@500..900&amp;display=swap">
<link rel="stylesheet" href="../css/style.css">
<link rel="stylesheet" href="admin.css">
</head>
<body class="owner owner--<?= a52_h($a52_view) ?>">
<!-- ========== SVG library: icons + milkshake illustrations (each symbol is referenced by the use elements below) ========== -->
<svg class="sprite" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <defs>
    <!-- shared shading for the shake illustrations -->
    <linearGradient id="g-shade-x" x1="0" x2="1" y1="0" y2="0">
      <stop offset="0" stop-color="#fff" stop-opacity=".34"/>
      <stop offset=".22" stop-color="#fff" stop-opacity=".06"/>
      <stop offset=".6" stop-color="#000" stop-opacity="0"/>
      <stop offset="1" stop-color="#000" stop-opacity=".34"/>
    </linearGradient>
    <linearGradient id="g-shade-y" x1="0" x2="0" y1="0" y2="1">
      <stop offset="0" stop-color="#fff" stop-opacity=".2"/>
      <stop offset=".32" stop-color="#fff" stop-opacity="0"/>
      <stop offset="1" stop-color="#000" stop-opacity=".32"/>
    </linearGradient>
    <linearGradient id="g-glass" x1="0" x2="1" y1="0" y2="0">
      <stop offset="0" stop-color="#fff" stop-opacity=".16"/>
      <stop offset=".5" stop-color="#fff" stop-opacity=".04"/>
      <stop offset="1" stop-color="#fff" stop-opacity=".12"/>
    </linearGradient>
    <radialGradient id="g-floor">
      <stop offset="0" stop-color="#000" stop-opacity=".6"/>
      <stop offset="1" stop-color="#000" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="g-ball" cx=".35" cy=".3" r=".75">
      <stop offset="0" stop-color="#fff" stop-opacity=".55"/>
      <stop offset=".35" stop-color="#fff" stop-opacity="0"/>
      <stop offset="1" stop-color="#000" stop-opacity=".35"/>
    </radialGradient>
    <pattern id="p-stripes" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(-40)">
      <rect width="4.5" height="10" fill="#fff"/>
    </pattern>
    <pattern id="p-speckle" width="16" height="16" patternUnits="userSpaceOnUse">
      <circle cx="3" cy="3" r="1.6" fill="#2b1f1c"/><circle cx="11" cy="7" r="1.15" fill="#2b1f1c"/>
      <circle cx="6" cy="12.5" r="1.35" fill="#2b1f1c"/><circle cx="14" cy="14" r=".95" fill="#2b1f1c"/>
    </pattern>
    <!-- whipped cream tiers: no fill, they inherit it from each <use> -->
    <g id="cream-1"><circle cx="54" cy="118" r="15"/><circle cx="76" cy="114" r="16"/><circle cx="100" cy="112" r="16.5"/><circle cx="124" cy="114" r="16"/><circle cx="146" cy="118" r="15"/><rect x="54" y="110" width="92" height="23" rx="10"/></g>
    <g id="cream-2"><circle cx="67" cy="96" r="14"/><circle cx="88" cy="90" r="15"/><circle cx="112" cy="90" r="15"/><circle cx="133" cy="96" r="14"/><rect x="67" y="90" width="66" height="19" rx="9"/></g>
    <g id="cream-3"><circle cx="81" cy="74" r="13"/><circle cx="100" cy="68" r="14"/><circle cx="119" cy="74" r="13"/><rect x="81" y="70" width="38" height="16" rx="8"/></g>
    <path id="cream-tip" d="M100,33 C107,42 116,49 114.5,58 C113,67 87,67 85.5,58 C84,49 93,42 100,33 Z"/>
    <!-- Santa's colours -->
    <radialGradient id="s-suit" cx=".38" cy=".3" r=".85"><stop offset="0" stop-color="#ff5a5f"/><stop offset=".55" stop-color="#e3262e"/><stop offset="1" stop-color="#9e1020"/></radialGradient>
    <radialGradient id="s-face" cx=".4" cy=".35" r=".8"><stop offset="0" stop-color="#ffe2c8"/><stop offset="1" stop-color="#f2b48c"/></radialGradient>
    <linearGradient id="s-fur" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#dfe6f2"/></linearGradient>
    <!-- a sandwich cookie, reused by several toppings -->
    <g id="sandwich-cookie">
      <circle cx="4" cy="0" r="15" fill="#241a18"/>
      <circle cx="1.6" cy="0" r="15" fill="#f6f0e6"/>
      <circle cx="-1.6" cy="0" r="15" fill="#2e2320"/>
      <circle cx="-1.6" cy="0" r="10" fill="none" stroke="#4a3934" stroke-width="2"/>
      <circle cx="-1.6" cy="0" r="4" fill="none" stroke="#4a3934" stroke-width="1.6"/>
    </g>
  </defs>

  <!-- ===== The milkshake. Colour it with CSS custom properties on the <svg>:
       --shake (drink), --drip (sauce), --straw, --cream, --speckle (0 or 1) ===== -->
  <symbol id="shake" viewBox="0 0 200 280">
    <ellipse cx="100" cy="268" rx="62" ry="9" fill="url(#g-floor)"/>
    <g transform="translate(108 106) rotate(13)">
      <rect x="-5.5" y="-106" width="11" height="106" rx="2.5" style="fill:var(--straw,#ff3d9a)"/>
      <rect x="-5.5" y="-106" width="11" height="106" rx="2.5" fill="url(#p-stripes)" opacity=".78"/>
      <rect x="-5.5" y="-106" width="3.5" height="106" rx="1.75" fill="#fff" opacity=".28"/>
      <rect x="2.5" y="-106" width="3" height="106" rx="1.5" fill="#000" opacity=".18"/>
    </g>
    <path d="M46,124 H154 L137,258 Q136,266 128,266 H72 Q64,266 63,258 Z" fill="url(#g-glass)"/>
    <path id="shake-liquid" d="M51.8,130 H148.2 L133,250 Q132.2,258 124.5,258 H75.5 Q67.8,258 67,250 Z" style="fill:var(--shake,#ff7ab6)"/>
    <path d="M51.8,130 H148.2 L133,250 Q132.2,258 124.5,258 H75.5 Q67.8,258 67,250 Z" fill="url(#p-speckle)" style="opacity:var(--speckle,0)"/>
    <path d="M51.8,130 H148.2 L133,250 Q132.2,258 124.5,258 H75.5 Q67.8,258 67,250 Z" fill="url(#g-shade-x)"/>
    <path d="M51.8,130 H148.2 L133,250 Q132.2,258 124.5,258 H75.5 Q67.8,258 67,250 Z" fill="url(#g-shade-y)"/>
    <g style="fill:var(--drip,#4a2418)">
      <rect x="43" y="117" width="114" height="15" rx="7.5"/>
      <rect x="51.5" y="124" width="9" height="26" rx="4.5"/>
      <rect x="66.5" y="124" width="11" height="50" rx="5.5"/>
      <rect x="85" y="124" width="10" height="31" rx="5"/>
      <rect x="100" y="124" width="12" height="62" rx="6"/>
      <rect x="119" y="124" width="10" height="39" rx="5"/>
      <rect x="135.5" y="124" width="9" height="25" rx="4.5"/>
    </g>
    <g fill="#fff" opacity=".3">
      <rect x="68.6" y="132" width="3" height="36" rx="1.5"/>
      <rect x="102.4" y="132" width="3.4" height="48" rx="1.7"/>
      <rect x="121" y="132" width="2.6" height="24" rx="1.3"/>
    </g>
    <g transform="translate(100 212)">
      <circle r="19" fill="#0d0a1a"/>
      <circle r="19" fill="none" stroke="#b8ff3c" stroke-width="2.2"/>
      <path d="M0,-11.5 C6.8,-11.5 10.4,-6.9 10.4,-1.7 C10.4,4.2 5.2,9.4 0,11.8 C-5.2,9.4 -10.4,4.2 -10.4,-1.7 C-10.4,-6.9 -6.8,-11.5 0,-11.5 Z" fill="#b8ff3c"/>
      <ellipse cx="-4.4" cy=".4" rx="3.6" ry="2.2" transform="rotate(28 -4.4 .4)" fill="#0d0a1a"/>
      <ellipse cx="4.4" cy=".4" rx="3.6" ry="2.2" transform="rotate(-28 4.4 .4)" fill="#0d0a1a"/>
    </g>
    <path d="M46,124 H154 L137,258 Q136,266 128,266 H72 Q64,266 63,258 Z" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="2"/>
    <path d="M55.5,140 L61.5,140 L72.5,246 L68,246 Z" fill="#fff" opacity=".4"/>
    <path d="M140,148 L143,148 L132.4,236 L130.4,236 Z" fill="#fff" opacity=".22"/>
    <use href="#cream-1" y="4" fill="#4b2453" fill-opacity=".34"/>
    <use href="#cream-1" style="fill:var(--cream,#fff8f0)"/>
    <use href="#cream-2" y="4" fill="#4b2453" fill-opacity=".28"/>
    <use href="#cream-2" style="fill:var(--cream,#fff8f0)"/>
    <use href="#cream-3" y="4" fill="#4b2453" fill-opacity=".24"/>
    <use href="#cream-3" style="fill:var(--cream,#fff8f0)"/>
    <use href="#cream-tip" y="3" fill="#4b2453" fill-opacity=".2"/>
    <use href="#cream-tip" style="fill:var(--cream,#fff8f0)"/>
    <path d="M58,118 Q72,106 86,118 T114,116 T144,118" fill="none" style="stroke:var(--drip,#4a2418)" stroke-width="4.2" stroke-linecap="round"/>
    <path d="M72,98 Q86,88 100,98 T128,96" fill="none" style="stroke:var(--drip,#4a2418)" stroke-width="3.6" stroke-linecap="round"/>
    <g fill="#fff" opacity=".85">
      <ellipse cx="64" cy="110" rx="6" ry="3" transform="rotate(-18 64 110)"/>
      <ellipse cx="78" cy="86" rx="5" ry="2.6" transform="rotate(-18 78 86)"/>
      <ellipse cx="91" cy="64" rx="4.4" ry="2.3" transform="rotate(-20 91 64)"/>
      <ellipse cx="96" cy="46" rx="2.6" ry="4.6" transform="rotate(28 96 46)"/>
    </g>
  </symbol>

  <!-- ===== Toppings (same 200x280 coordinate space as #shake, drawn on top of it) ===== -->
  <symbol id="top-cherry" viewBox="0 0 200 280">
    <g transform="translate(70 76) rotate(-26)">
      <rect x="-6.5" y="-44" width="13" height="50" rx="3" fill="#6a3418"/>
      <path d="M-6.5,-33 H6.5 M-6.5,-21 H6.5 M-6.5,-9 H6.5" stroke="#4a220f" stroke-width="2"/>
      <rect x="-6.5" y="-44" width="4.5" height="50" rx="2" fill="#b0703a" opacity=".55"/>
    </g>
    <path d="M104,36 C106,25 113,16 123,11" fill="none" stroke="#3d6b12" stroke-width="3.4" stroke-linecap="round"/>
    <circle cx="101" cy="47" r="13.5" fill="#d8113f"/>
    <circle cx="101" cy="47" r="13.5" fill="url(#g-ball)"/>
    <ellipse cx="96" cy="41.5" rx="4.2" ry="3" fill="#fff" opacity=".75" transform="rotate(-25 96 41.5)"/>
  </symbol>

  <symbol id="top-tropic" viewBox="0 0 200 280">
    <g transform="translate(150 118) rotate(-8)">
      <path d="M0,0 L30,-36 A47,47 0 0 1 44,6 Z" fill="#ffd94a"/>
      <path d="M30,-36 A47,47 0 0 1 44,6" fill="none" stroke="#d9861b" stroke-width="7" stroke-linecap="round"/>
      <path d="M30,-36 A47,47 0 0 1 44,6" fill="none" stroke="#8a5a12" stroke-width="2" stroke-dasharray="3 6" stroke-linecap="round"/>
      <path d="M6,-3 L33,-27 M8,1 L39,-6" stroke="#f2b632" stroke-width="2" stroke-linecap="round"/>
      <path d="M0,0 L30,-36 A47,47 0 0 1 44,6 Z" fill="url(#g-shade-x)" opacity=".5"/>
    </g>
    <g transform="translate(99 47) rotate(-14)"><use href="#sandwich-cookie"/></g>
    <g fill="#2e2320">
      <circle cx="78" cy="80" r="2.6"/><circle cx="123" cy="78" r="3"/><circle cx="70" cy="104" r="2.4"/>
      <circle cx="132" cy="104" r="2.2"/><circle cx="96" cy="88" r="2"/><circle cx="111" cy="66" r="2.2"/>
      <rect x="85" y="112" width="5" height="4" rx="1.4" transform="rotate(20 87 114)"/>
    </g>
  </symbol>

  <symbol id="top-gold" viewBox="0 0 200 280">
    <g transform="translate(66 74) rotate(-22)">
      <rect x="-12" y="-40" width="24" height="44" rx="3" fill="#5a2c12"/>
      <path d="M-12,-26 H12 M-12,-12 H12 M0,-40 V4" stroke="#3f1d0a" stroke-width="2"/>
      <path d="M-13,-6 H13 V10 H-13 Z" fill="#f4c542"/>
      <path d="M-13,-6 H13 V-1 H-13 Z" fill="#fff3b0" opacity=".7"/>
      <path d="M-4,-6 L-1,10 M6,-6 L9,10" stroke="#c9962a" stroke-width="1.6"/>
    </g>
    <g transform="translate(110 46) rotate(12)"><use href="#sandwich-cookie"/></g>
    <g fill="#ffe27a">
      <path d="M140,58 l2.2,6 6,2.2 -6,2.2 -2.2,6 -2.2,-6 -6,-2.2 6,-2.2 Z"/>
      <path d="M56,46 l1.6,4.4 4.4,1.6 -4.4,1.6 -1.6,4.4 -1.6,-4.4 -4.4,-1.6 4.4,-1.6 Z"/>
      <path d="M150,96 l1.3,3.6 3.6,1.3 -3.6,1.3 -1.3,3.6 -1.3,-3.6 -3.6,-1.3 3.6,-1.3 Z"/>
    </g>
  </symbol>

  <symbol id="top-cookies" viewBox="0 0 200 280">
    <g transform="translate(82 56) rotate(-18)">
      <rect x="-16" y="-11" width="32" height="22" rx="6" fill="#d39a55"/>
      <rect x="-15" y="-13" width="30" height="15" rx="6" fill="#ff8ec4"/>
      <circle cx="-8" cy="-8" r="1.5" fill="#fff"/><circle cx="-1" cy="-5" r="1.5" fill="#ffd23f"/><circle cx="6" cy="-9" r="1.5" fill="#33c4ff"/><circle cx="10" cy="-4" r="1.5" fill="#b8ff3c"/><circle cx="-11" cy="-3" r="1.4" fill="#7c4dff"/><circle cx="2" cy="-10.5" r="1.3" fill="#fff"/>
    </g>
    <g transform="translate(118 52) rotate(16)">
      <rect x="-15" y="-10" width="30" height="21" rx="6" fill="#c98b48"/>
      <rect x="-14" y="-12" width="28" height="14" rx="6" fill="#fff4ea"/>
      <circle cx="-7" cy="-7" r="1.5" fill="#ff5fa8"/><circle cx="0" cy="-4" r="1.5" fill="#33c4ff"/><circle cx="7" cy="-8" r="1.5" fill="#ffd23f"/><circle cx="-10" cy="-3" r="1.4" fill="#b8ff3c"/><circle cx="9" cy="-3" r="1.3" fill="#7c4dff"/>
    </g>
    <g fill="#3a2a24">
      <circle cx="70" cy="100" r="2.6"/><circle cx="132" cy="100" r="2.4"/><circle cx="100" cy="82" r="2.2"/>
      <circle cx="122" cy="80" r="2"/><circle cx="62" cy="120" r="2.2"/><circle cx="140" cy="122" r="2.4"/><circle cx="86" cy="104" r="1.8"/>
    </g>
  </symbol>

  <symbol id="top-mint" viewBox="0 0 200 280">
    <g transform="translate(80 58) rotate(-15)">
      <rect x="-17" y="-15" width="34" height="30" rx="4" fill="#4a2614"/>
      <rect x="-13.5" y="-11.5" width="27" height="23" rx="2.5" fill="#a3f0ad"/>
      <circle cx="-7" cy="-5" r="3" fill="#6fd17f"/><circle cx="3" cy="-6" r="2.2" fill="#6fd17f"/><circle cx="8" cy="3" r="3.2" fill="#6fd17f"/>
      <circle cx="-3" cy="5" r="2.4" fill="#6fd17f"/><circle cx="-9" cy="4" r="1.6" fill="#d9ffde"/><circle cx="2" cy="0" r="1.5" fill="#d9ffde"/>
      <rect x="-17" y="-15" width="34" height="6" rx="3" fill="#6a3a1f"/>
    </g>
    <g transform="translate(108 44) rotate(-38)">
      <path d="M0,0 C8,-11 23,-11 31,0 C23,11 8,11 0,0 Z" fill="#35b24f"/>
      <path d="M2,0 H27" stroke="#1f8a37" stroke-width="1.8" stroke-linecap="round"/>
    </g>
    <g transform="translate(110 47) rotate(12)">
      <path d="M0,0 C7,-9 20,-9 27,0 C20,9 7,9 0,0 Z" fill="#46c75d"/>
      <path d="M2,0 H23" stroke="#239a3e" stroke-width="1.6" stroke-linecap="round"/>
    </g>
    <g fill="#3b1f14">
      <rect x="122" y="80" width="6" height="4" rx="1.5" transform="rotate(25 125 82)"/>
      <rect x="66" y="100" width="6" height="4" rx="1.5" transform="rotate(-20 69 102)"/>
      <rect x="132" y="104" width="5" height="4" rx="1.5" transform="rotate(35 134 106)"/>
      <rect x="98" y="84" width="5" height="3.5" rx="1.5"/>
    </g>
  </symbol>

  <symbol id="top-galaxy" viewBox="0 0 200 280">
    <g transform="translate(100 44)">
      <path d="M0,-14 C9,-14 15,-6 13,2 C11,10 5,15 0,16 C-5,15 -11,10 -13,2 C-15,-6 -9,-14 0,-14 Z" fill="#ff3355"/>
      <path d="M0,-14 C9,-14 15,-6 13,2 C11,10 5,15 0,16 C-5,15 -11,10 -13,2 C-15,-6 -9,-14 0,-14 Z" fill="url(#g-ball)"/>
      <g fill="#ffe08a"><ellipse cx="-5" cy="-3" rx="1" ry="1.6"/><ellipse cx="4" cy="-5" rx="1" ry="1.6"/><ellipse cx="6" cy="4" rx="1" ry="1.6"/><ellipse cx="-4" cy="6" rx="1" ry="1.6"/><ellipse cx="0" cy="1" rx="1" ry="1.6"/></g>
      <path d="M0,-12 L-9,-18 L-3,-13 L-6,-22 L0,-15 L6,-22 L3,-13 L9,-18 Z" fill="#35b24f"/>
    </g>
    <g transform="translate(132 72) rotate(-22)">
      <circle r="7.5" fill="#ff5fa8"/><circle r="7.5" fill="url(#g-ball)"/>
      <ellipse rx="13.5" ry="3.6" fill="none" stroke="#ffd23f" stroke-width="2.4"/>
      <path d="M-7.4,-1.2 A7.5,7.5 0 0 1 7.4,-1.2" fill="#ff5fa8"/>
    </g>
    <g>
      <circle cx="66" cy="106" r="5.2" fill="#ffcc33"/><circle cx="84" cy="92" r="5" fill="#33c4ff"/><circle cx="120" cy="96" r="5" fill="#b8ff3c"/>
      <circle cx="142" cy="112" r="5.2" fill="#ff8a3d"/><circle cx="76" cy="70" r="4.6" fill="#8b5cf6"/><circle cx="104" cy="112" r="4.8" fill="#ff5fa8"/>
      <circle cx="56" cy="124" r="4.4" fill="#33c4ff"/>
    </g>
    <g fill="#fff" opacity=".7">
      <circle cx="64.4" cy="104.4" r="1.6"/><circle cx="82.4" cy="90.4" r="1.5"/><circle cx="118.4" cy="94.4" r="1.5"/>
      <circle cx="140.4" cy="110.4" r="1.6"/><circle cx="74.6" cy="68.6" r="1.4"/><circle cx="102.4" cy="110.4" r="1.5"/><circle cx="54.6" cy="122.6" r="1.3"/>
    </g>
    <g fill="#3b4cc0"><circle cx="130" cy="122" r="5.5"/><circle cx="122" cy="126" r="5"/></g>
    <g fill="#fff" opacity=".45"><circle cx="128.5" cy="120.2" r="1.5"/><circle cx="120.5" cy="124.4" r="1.4"/></g>
  </symbol>

  <symbol id="top-nut" viewBox="0 0 200 280">
    <g transform="translate(100 46) rotate(-8)">
      <path d="M-17,-5 L17,-5 L12.5,13 L-12.5,13 Z" fill="#5b3016"/>
      <path d="M-11,-5 L-8.5,13 M-4,-5 L-3,13 M4,-5 L3,13 M11,-5 L8.5,13" stroke="#3f1f0c" stroke-width="1.8"/>
      <ellipse cx="0" cy="-5" rx="17" ry="5" fill="#7a4420"/>
      <ellipse cx="-3" cy="-6.4" rx="8" ry="1.8" fill="#a8693a" opacity=".7"/>
    </g>
    <g transform="translate(70 98) rotate(32)">
      <circle cx="-4.5" r="6" fill="#e3b47c"/><circle cx="4.5" r="5.4" fill="#e3b47c"/>
      <path d="M-8,-2 h3 M-6,2 h3 M2,-2 h3 M4,2 h3" stroke="#b9854c" stroke-width="1.3" stroke-linecap="round"/>
    </g>
    <g transform="translate(134 92) rotate(-24)">
      <circle cx="-4.5" r="6" fill="#e3b47c"/><circle cx="4.5" r="5.4" fill="#e3b47c"/>
      <path d="M-8,-2 h3 M-6,2 h3 M2,-2 h3 M4,2 h3" stroke="#b9854c" stroke-width="1.3" stroke-linecap="round"/>
    </g>
    <g fill="#f2d3a2">
      <path d="M84,80 l5,-2 2,4 -4,3 Z"/><path d="M116,74 l4,1 -1,4 -4,-1 Z"/><path d="M98,108 l5,0 1,4 -5,1 Z"/>
      <path d="M58,120 l4,-1 1,4 -4,1 Z"/><path d="M142,118 l4,1 -1,4 -4,-1 Z"/><path d="M120,108 l4,-2 2,3 -4,2 Z"/>
    </g>
    <circle cx="80" cy="62" r="5.4" fill="#ff3d9a"/><circle cx="80" cy="62" r="5.4" fill="url(#g-ball)"/>
    <circle cx="124" cy="60" r="5" fill="#ffcc33"/><circle cx="124" cy="60" r="5" fill="url(#g-ball)"/>
  </symbol>

  <!-- ===== Christmas toppings ===== -->
  <symbol id="top-candycane" viewBox="0 0 200 280">
    <path d="M150,150 L150,84 C150,62 176,58 178,80" fill="none" stroke="#fff8f2" stroke-width="11" stroke-linecap="round"/>
    <path d="M150,150 L150,84 C150,62 176,58 178,80" fill="none" stroke="#e3193f" stroke-width="11" stroke-linecap="round" stroke-dasharray="7 7"/>
    <path d="M146,146 L146,86" stroke="#fff" stroke-width="2.5" stroke-linecap="round" opacity=".5"/>
    <g transform="translate(78 62)"><circle r="12" fill="#fff8f2"/><path d="M0,0 L0,-12 A12,12 0 0 1 10.4,-6 Z M0,0 L10.4,6 A12,12 0 0 1 0,12 Z M0,0 L-10.4,6 A12,12 0 0 1 -10.4,-6 Z" fill="#e3193f"/><circle r="12" fill="url(#g-ball)"/></g>
    <g transform="translate(116 52) scale(.8)"><circle r="12" fill="#fff8f2"/><path d="M0,0 L0,-12 A12,12 0 0 1 10.4,-6 Z M0,0 L10.4,6 A12,12 0 0 1 0,12 Z M0,0 L-10.4,6 A12,12 0 0 1 -10.4,-6 Z" fill="#2fb455"/><circle r="12" fill="url(#g-ball)"/></g>
    <g fill="#e3193f"><rect x="70" y="96" width="6" height="3" rx="1.5" transform="rotate(30 73 97)"/><rect x="124" y="98" width="6" height="3" rx="1.5" transform="rotate(-25 127 99)"/><rect x="96" y="84" width="6" height="3" rx="1.5"/><rect x="60" y="116" width="6" height="3" rx="1.5" transform="rotate(50 63 117)"/></g>
  </symbol>

  <symbol id="top-holly" viewBox="0 0 200 280">
    <path d="M100,46 C88,34 74,36 62,30 C66,40 60,46 66,52 C60,54 58,62 52,64 C66,68 80,62 100,50 Z" fill="#1f8a3f"/>
    <path d="M100,46 C112,34 126,36 138,30 C134,40 140,46 134,52 C140,54 142,62 148,64 C134,68 120,62 100,50 Z" fill="#27a34b"/>
    <path d="M100,48 C86,42 74,44 62,32 M100,48 C114,42 126,44 138,32" fill="none" stroke="#14632b" stroke-width="1.6"/>
    <circle cx="94" cy="44" r="7.5" fill="#d8113f"/><circle cx="106" cy="44" r="7.5" fill="#e3193f"/><circle cx="100" cy="35" r="7.5" fill="#c80f38"/>
    <g fill="#fff" opacity=".7"><circle cx="91.5" cy="41.5" r="2"/><circle cx="103.5" cy="41.5" r="2"/><circle cx="97.5" cy="32.5" r="2"/></g>
  </symbol>

  <symbol id="top-snow" viewBox="0 0 200 280">
    <g fill="#fff" stroke="#cfe6ff" stroke-width="1"><rect x="84" y="40" width="14" height="12" rx="4" transform="rotate(-12 91 46)"/><rect x="104" y="44" width="14" height="12" rx="4" transform="rotate(14 111 50)"/><rect x="94" y="30" width="13" height="11" rx="4"/></g>
    <g stroke="#7fcfff" stroke-width="2.4" stroke-linecap="round">
      <g transform="translate(70 90)"><path d="M0,-7 V7 M-6,-3.5 L6,3.5 M-6,3.5 L6,-3.5"/></g>
      <g transform="translate(130 96)"><path d="M0,-7 V7 M-6,-3.5 L6,3.5 M-6,3.5 L6,-3.5"/></g>
      <g transform="translate(100 112) scale(.8)"><path d="M0,-7 V7 M-6,-3.5 L6,3.5 M-6,3.5 L6,-3.5"/></g>
      <g transform="translate(58 116) scale(.7)"><path d="M0,-7 V7 M-6,-3.5 L6,3.5 M-6,3.5 L6,-3.5"/></g>
      <g transform="translate(142 120) scale(.7)"><path d="M0,-7 V7 M-6,-3.5 L6,3.5 M-6,3.5 L6,-3.5"/></g>
    </g>
    <g fill="#e8eef7"><circle cx="82" cy="72" r="3.2"/><circle cx="120" cy="74" r="3.2"/><circle cx="110" cy="94" r="2.6"/><circle cx="88" cy="100" r="2.6"/></g>
    <g fill="#fff"><circle cx="81" cy="71" r="1.1"/><circle cx="119" cy="73" r="1.1"/></g>
  </symbol>

  <symbol id="top-coal" viewBox="0 0 200 280">
    <path d="M86,50 L94,34 L110,30 L120,42 L116,58 L98,62 Z" fill="#1d1820"/>
    <path d="M94,34 L110,30 L106,44 Z" fill="#3d3540"/><path d="M110,30 L120,42 L106,44 Z" fill="#2c2630"/>
    <path d="M60,108 L66,98 L78,98 L80,110 L70,116 Z" fill="#231d26"/><path d="M66,98 L78,98 L72,104 Z" fill="#40384a"/>
    <path d="M124,100 L132,90 L144,94 L142,106 L130,108 Z" fill="#1d1820"/><path d="M132,90 L144,94 L136,98 Z" fill="#3d3540"/>
    <path d="M100,96 L106,88 L114,92 L112,100 L104,102 Z" fill="#231d26"/>
    <g fill="#ff8a3d" opacity=".85"><circle cx="112" cy="40" r="1.6"/><circle cx="74" cy="102" r="1.2"/><circle cx="138" cy="96" r="1.2"/></g>
  </symbol>

  <symbol id="top-gingerbread" viewBox="0 0 200 280">
    <g transform="translate(60 78) rotate(-28)"><rect x="-4" y="-46" width="8" height="52" rx="3" fill="#8a4a22"/><path d="M-4,-36 H4 M-4,-24 H4 M-4,-12 H4" stroke="#5e2f13" stroke-width="1.6"/></g>
    <g transform="translate(108 48) rotate(14)">
      <circle cy="-19" r="11" fill="#b8692d"/>
      <path d="M-10,-6 C-20,-8 -24,-2 -18,2 L-9,4 L-8,14 C-12,22 -6,26 -2,20 L0,14 L2,20 C6,26 12,22 8,14 L9,4 L18,2 C24,-2 20,-8 10,-6 Z" fill="#b8692d"/>
      <circle cx="-4" cy="-21" r="1.8" fill="#2a1408"/><circle cx="4" cy="-21" r="1.8" fill="#2a1408"/>
      <path d="M-4,-15 Q0,-12 4,-15" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/>
      <path d="M-18,-3 h4 M14,-3 h4 M-8,17 h4 M4,17 h4" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/>
      <circle cy="-1" r="1.8" fill="#e3193f"/><circle cy="6" r="1.8" fill="#2fb455"/>
    </g>
  </symbol>

  <symbol id="top-santahat" viewBox="0 0 200 280">
    <path d="M72,56 C70,30 92,14 116,18 C132,20 142,30 146,42 C150,52 142,58 136,52 C130,42 124,40 118,44 C126,48 130,52 128,56 Z" fill="#e3263b"/>
    <path d="M78,34 C88,22 104,18 118,22" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".25"/>
    <rect x="66" y="50" width="68" height="15" rx="7.5" fill="#fff8f2"/>
    <rect x="66" y="58" width="68" height="7" rx="3.5" fill="#4b2453" opacity=".12"/>
    <circle cx="142" cy="54" r="9" fill="#fff8f2"/><circle cx="139" cy="51" r="3" fill="#fff"/>
  </symbol>

  <symbol id="top-star" viewBox="0 0 200 280">
    <path d="M100,16 L107,31 L123,33 L111,44 L114,60 L100,52 L86,60 L89,44 L77,33 L93,31 Z" fill="#ffd23f" stroke="#e59b0c" stroke-width="2" stroke-linejoin="round"/>
    <path d="M100,22 L104,32 L100,46 Z" fill="#fff6c2" opacity=".8"/>
    <g fill="#ffd23f"><circle cx="70" cy="96" r="2.4"/><circle cx="132" cy="100" r="2.4"/><circle cx="88" cy="82" r="2"/><circle cx="116" cy="84" r="2"/><circle cx="60" cy="118" r="2"/><circle cx="142" cy="120" r="2"/></g>
    <g fill="#fff" opacity=".9"><path d="M140,70 l1.4,3.6 3.6,1.4 -3.6,1.4 -1.4,3.6 -1.4,-3.6 -3.6,-1.4 3.6,-1.4 Z"/><path d="M62,62 l1,2.6 2.6,1 -2.6,1 -1,2.6 -1,-2.6 -2.6,-1 2.6,-1 Z"/></g>
  </symbol>

  <!-- ===== Santa (floating in the tractor beam) ===== -->
  <symbol id="santa" viewBox="0 0 200 250">
    <!-- arms raised (being lifted) -->
    <path d="M64,136 C50,124 40,108 34,90" fill="none" stroke="#c81e2a" stroke-width="20" stroke-linecap="round"/>
    <path d="M136,136 C150,124 160,108 166,90" fill="none" stroke="#c81e2a" stroke-width="20" stroke-linecap="round"/>
    <ellipse cx="33" cy="86" rx="13" ry="8" transform="rotate(-62 33 86)" fill="url(#s-fur)"/>
    <ellipse cx="167" cy="86" rx="13" ry="8" transform="rotate(62 167 86)" fill="url(#s-fur)"/>
    <circle cx="28" cy="72" r="11" fill="#1d1a22"/><circle cx="172" cy="72" r="11" fill="#1d1a22"/>
    <circle cx="25" cy="69" r="3.5" fill="#fff" opacity=".25"/><circle cx="169" cy="69" r="3.5" fill="#fff" opacity=".25"/>
    <!-- legs + boots -->
    <rect x="72" y="186" width="20" height="34" rx="9" fill="#b71b27"/>
    <rect x="108" y="186" width="20" height="34" rx="9" fill="#b71b27"/>
    <ellipse cx="80" cy="226" rx="17" ry="11" fill="#1d1a22"/><ellipse cx="122" cy="226" rx="17" ry="11" fill="#1d1a22"/>
    <ellipse cx="76" cy="222" rx="6" ry="3" fill="#fff" opacity=".2"/><ellipse cx="118" cy="222" rx="6" ry="3" fill="#fff" opacity=".2"/>
    <!-- body -->
    <ellipse cx="100" cy="158" rx="50" ry="44" fill="url(#s-suit)"/>
    <rect x="93" y="118" width="14" height="80" fill="url(#s-fur)"/>
    <path d="M52,180 C70,206 130,206 148,180 C150,190 146,200 140,203 C120,214 80,214 60,203 C54,200 50,190 52,180 Z" fill="url(#s-fur)"/>
    <rect x="50" y="158" width="100" height="15" fill="#1d1a22"/>
    <rect x="88" y="154" width="24" height="23" rx="4" fill="none" stroke="#ffd23f" stroke-width="4.5"/>
    <!-- head -->
    <circle cx="100" cy="86" r="32" fill="url(#s-face)"/>
    <ellipse cx="80" cy="96" rx="8" ry="5.5" fill="#ff8f8f" opacity=".55"/><ellipse cx="120" cy="96" rx="8" ry="5.5" fill="#ff8f8f" opacity=".55"/>
    <!-- beard -->
    <g fill="url(#s-fur)">
      <circle cx="72" cy="104" r="15"/><circle cx="82" cy="122" r="17"/><circle cx="100" cy="130" r="19"/><circle cx="118" cy="122" r="17"/><circle cx="128" cy="104" r="15"/>
      <ellipse cx="100" cy="114" rx="30" ry="20"/>
    </g>
    <ellipse cx="100" cy="115" rx="6" ry="7" fill="#7a1621"/><ellipse cx="100" cy="117" rx="3.4" ry="3" fill="#ff7a7a"/>
    <!-- moustache + nose -->
    <path d="M100,104 C92,98 80,98 74,106 C82,110 92,110 100,106 C108,110 118,110 126,106 C120,98 108,98 100,104 Z" fill="#fff"/>
    <circle cx="100" cy="98" r="7" fill="#ff9e8a"/><circle cx="98" cy="96" r="2.2" fill="#fff" opacity=".6"/>
    <!-- eyes + brows (surprised) -->
    <ellipse cx="89" cy="83" rx="4.2" ry="5.4" fill="#1d1a22"/><ellipse cx="111" cy="83" rx="4.2" ry="5.4" fill="#1d1a22"/>
    <circle cx="90.4" cy="81" r="1.6" fill="#fff"/><circle cx="112.4" cy="81" r="1.6" fill="#fff"/>
    <path d="M80,72 C84,66 92,66 96,70" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round"/>
    <path d="M104,70 C108,66 116,66 120,72" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round"/>
    <!-- hat -->
    <path d="M66,66 C64,34 88,16 114,20 C134,22 150,34 156,50 C160,60 150,66 144,58 C138,46 130,42 122,44 C132,50 136,58 134,64 Z" fill="url(#s-suit)"/>
    <rect x="62" y="58" width="76" height="17" rx="8.5" fill="url(#s-fur)"/>
    <circle cx="152" cy="62" r="10" fill="url(#s-fur)"/>
  </symbol>

  <!-- ===== Gift box (colour with --gift and --ribbon) ===== -->
  <symbol id="gift" viewBox="0 0 60 60">
    <rect x="8" y="24" width="44" height="32" rx="4" style="fill:var(--gift,#8b5cf6)"/>
    <rect x="4" y="16" width="52" height="12" rx="3" style="fill:var(--gift,#8b5cf6)"/>
    <rect x="4" y="16" width="52" height="12" rx="3" fill="#fff" opacity=".15"/>
    <rect x="26" y="16" width="8" height="40" style="fill:var(--ribbon,#ffd23f)"/>
    <path d="M30,16 C22,4 10,8 16,14 C18,16 24,16 30,16 C36,16 42,16 44,14 C50,8 38,4 30,16 Z" style="fill:var(--ribbon,#ffd23f)"/>
    <rect x="8" y="28" width="44" height="28" rx="4" fill="#000" opacity=".12"/>
  </symbol>

  <!-- ===== Icons (24x24, stroked with currentColor) ===== -->
  <symbol id="i-santa-hat" viewBox="0 0 24 24"><path d="M4.5 17.5C4 10 8.5 5 14 5.5c3 .3 5 2.2 5.7 4.6.4 1.4-1 2-1.8.9-.7-1-1.6-1.4-2.4-1.1 1.4 1.4 2 3.6 1.8 7.6Z"/><rect x="3" y="16.5" width="15" height="4.5" rx="2.25"/><circle cx="20" cy="12.5" r="2.2"/></symbol>
  <symbol id="i-snowflake" viewBox="0 0 24 24"><path d="M12 2v20M4.2 6.5l15.6 11M4.2 17.5l15.6-11M9 3.5 12 6l3-2.5M9 20.5l3-2.5 3 2.5M3.3 10.3l3.9.9-1.2 3.7M20.7 13.7l-3.9-.9 1.2-3.7M3.3 13.7l3.9-.9-1.2-3.7M20.7 10.3l-3.9.9 1.2 3.7"/></symbol>
  <symbol id="i-gift" viewBox="0 0 24 24"><rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7M7.5 8a2.5 2.5 0 0 1 0-5C10 3 12 8 12 8s2-5 4.5-5a2.5 2.5 0 0 1 0 5"/></symbol>
  <symbol id="i-arrow-down" viewBox="0 0 24 24"><path d="M12 5v14M6 13l6 6 6-6"/></symbol>
  <symbol id="i-calendar" viewBox="0 0 24 24"><rect x="3" y="4.5" width="18" height="17" rx="2.5"/><path d="M8 2.5v4M16 2.5v4M3 10h18"/></symbol>
  <symbol id="i-lock" viewBox="0 0 24 24"><rect x="4" y="11" width="16" height="10" rx="2.5"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></symbol>
  <symbol id="i-logout" viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/></symbol>
  <symbol id="i-minus" viewBox="0 0 24 24"><path d="M5 12h14"/></symbol>
  <symbol id="i-plus" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></symbol>
  <symbol id="i-eye" viewBox="0 0 24 24"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></symbol>
  <symbol id="i-arrow" viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></symbol>
  <symbol id="i-arrow-up-right" viewBox="0 0 24 24"><path d="M7 17 17 7M8 7h9v9"/></symbol>
  <symbol id="i-arrow-up" viewBox="0 0 24 24"><path d="M12 19V5M6 11l6-6 6 6"/></symbol>
  <symbol id="i-chevron-left" viewBox="0 0 24 24"><path d="m15 18-6-6 6-6"/></symbol>
  <symbol id="i-chevron-right" viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"/></symbol>
  <symbol id="i-pin" viewBox="0 0 24 24"><path d="M20 10c0 5.5-8 12-8 12s-8-6.5-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></symbol>
  <symbol id="i-phone" viewBox="0 0 24 24"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2Z"/></symbol>
  <symbol id="i-mail" viewBox="0 0 24 24"><rect x="2.5" y="4.5" width="19" height="15" rx="2.5"/><path d="m3 7 8 5.6a1.8 1.8 0 0 0 2 0L21 7"/></symbol>
  <symbol id="i-clock" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.5"/><path d="M12 7v5l3.5 2"/></symbol>
  <symbol id="i-facebook" viewBox="0 0 24 24"><path d="M18 2.5h-3a5 5 0 0 0-5 5v3H7v4h3v7h4v-7h3l1-4h-4v-3a1 1 0 0 1 1-1h3Z"/></symbol>
  <symbol id="i-menu" viewBox="0 0 24 24"><path d="M4 8h16M4 16h16"/></symbol>
  <symbol id="i-close" viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12"/></symbol>
  <symbol id="i-directions" viewBox="0 0 24 24"><path d="M3 11 21 3l-8 18-2-8Z"/></symbol>
  <symbol id="i-sparkle" viewBox="0 0 24 24"><path d="M12 2.5c.6 4.6 2.6 7.3 7.5 9.5-4.9 2.2-6.9 4.9-7.5 9.5-.6-4.6-2.6-7.3-7.5-9.5 4.9-2.2 6.9-4.9 7.5-9.5Z"/></symbol>
  <symbol id="i-heart" viewBox="0 0 24 24"><path d="M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7Z"/></symbol>
  <symbol id="i-users" viewBox="0 0 24 24"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/></symbol>
  <symbol id="i-leaf" viewBox="0 0 24 24"><path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.5 19 2c1 2 2 4.2 2 8 0 5.5-4.8 10-10 10Z"/><path d="M2 21c0-3 1.9-5.4 5.1-6C9.5 14.5 12 13 13 12"/></symbol>
  <symbol id="i-cup" viewBox="0 0 24 24"><path d="M5 8h14l-1.6 12.2a2 2 0 0 1-2 1.8H8.6a2 2 0 0 1-2-1.8Z"/><path d="M4 8h16M12 8l3-6"/><path d="M8 8a4 4 0 0 1 8 0"/></symbol>
  <symbol id="i-zap" viewBox="0 0 24 24"><path d="M13 2 4 14h8l-1 8 9-12h-8Z"/></symbol>
  <symbol id="i-star" viewBox="0 0 24 24"><path d="m12 2.5 2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9Z"/></symbol>
  <symbol id="i-gamepad" viewBox="0 0 24 24"><rect x="2" y="6" width="20" height="12" rx="4"/><path d="M6 12h4M8 10v4M15 11h.01M18 13h.01"/></symbol>
  <symbol id="i-play" viewBox="0 0 24 24"><path d="M7 4.5v15l12-7.5Z"/></symbol>
  <symbol id="i-pause" viewBox="0 0 24 24"><path d="M8 5v14M16 5v14"/></symbol>
  <symbol id="i-refresh" viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></symbol>
  <symbol id="i-trophy" viewBox="0 0 24 24"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0Z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/></symbol>
  <symbol id="i-send" viewBox="0 0 24 24"><path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/></symbol>
  <symbol id="i-check" viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5"/></symbol>
  <symbol id="i-info" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.5"/><path d="M12 16v-4M12 8h.01"/></symbol>
  <symbol id="i-camera" viewBox="0 0 24 24"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3Z"/><circle cx="12" cy="13" r="3.5"/></symbol>
  <symbol id="i-alien" viewBox="0 0 24 24"><path fill-rule="evenodd" d="M12 2.5c5 0 8.5 3.4 8.5 7.8 0 4.6-4.6 8.9-8.5 11.2-3.9-2.3-8.5-6.6-8.5-11.2 0-4.4 3.5-7.8 8.5-7.8ZM7.2 10.6c.4 1.8 1.8 2.6 3.6 2.4-.4-1.7-1.8-2.6-3.6-2.4ZM16.8 10.6c-1.8-.2-3.2.7-3.6 2.4 1.8.2 3.2-.6 3.6-2.4Z"/></symbol>
</svg>

<header class="owner-bar">
  <a class="brand" href="../index.html">
    <img class="brand__logo" src="../assets/logo.jpg" width="40" height="40" alt="">
    <span class="brand__text"><span class="brand__name">Area <b>52</b></span> <span class="brand__tag">Owner dashboard</span></span>
  </a>
  <?php if ($a52_view !== 'login'): ?>
  <div class="owner-bar__actions">
    <a class="btn btn--ghost btn--sm" href="../santa.html" target="_blank" rel="noopener"><svg class="icon" aria-hidden="true"><use href="#i-eye"/></svg><span class="hide-sm">View Santa page</span></a>
    <form method="post">
      <input type="hidden" name="csrf" value="<?= a52_h($_SESSION['csrf']) ?>">
      <input type="hidden" name="action" value="logout">
      <button class="btn btn--ghost btn--sm" type="submit"><svg class="icon" aria-hidden="true"><use href="#i-logout"/></svg><span class="hide-sm">Log out</span></button>
    </form>
  </div>
  <?php endif; ?>
</header>

<main class="owner-main" id="main">

<?php if ($a52_errors): ?>
  <div class="flash flash--error" role="alert"><svg class="icon" aria-hidden="true"><use href="#i-info"/></svg><div><?php foreach ($a52_errors as $e): ?><p><?= a52_h($e) ?></p><?php endforeach; ?></div></div>
<?php endif; ?>
<?php
$a52_messages = [
    'saved' => 'Saved! The Santa tracker on your website now shows the new numbers.',
    'password' => 'Your new password is saved. Use it next time you log in.',
    'welcome' => 'Welcome back! Update the numbers below and press Save.',
    'bye' => 'You’re logged out. See you tomorrow!',
    'expired' => 'You were logged out after a long break. Please log in again.',
];
if (isset($a52_messages[$a52_flash]) && !$a52_errors): ?>
  <div class="flash flash--ok" role="status"><svg class="icon" aria-hidden="true"><use href="#i-check"/></svg><p><?= a52_h($a52_messages[$a52_flash]) ?></p></div>
<?php endif; ?>

<?php if ($a52_view === 'login'): ?>
  <section class="owner-card owner-login">
    <span class="owner-login__icon"><svg class="icon" aria-hidden="true"><use href="#i-lock"/></svg></span>
    <h1>Owner login</h1>
    <p class="owner-hint">Update the Save Santa tracker. This page is for the Area 52 crew only.</p>
    <form method="post" class="form" autocomplete="on">
      <input type="hidden" name="csrf" value="<?= a52_h($_SESSION['csrf']) ?>">
      <input type="hidden" name="action" value="login">
      <div class="field">
        <label for="password">Password</label>
        <div class="password-row">
          <input id="password" name="password" type="password" autocomplete="current-password" required autofocus>
          <button class="btn btn--ghost btn--sm" type="button" data-reveal-password="password" aria-pressed="false">Show</button>
        </div>
      </div>
      <button class="btn btn--primary btn--lg" type="submit">Log in<svg class="icon" aria-hidden="true"><use href="#i-arrow"/></svg></button>
    </form>
  </section>

<?php elseif ($a52_view === 'setup'): ?>
  <section class="owner-card owner-login">
    <span class="owner-login__icon"><svg class="icon icon--fill" aria-hidden="true"><use href="#i-santa-hat"/></svg></span>
    <h1>Choose your own password</h1>
    <p class="owner-hint">You logged in with the starter password. Please replace it with one only you know before you start updating the tracker.</p>
    <form method="post" class="form">
      <input type="hidden" name="csrf" value="<?= a52_h($_SESSION['csrf']) ?>">
      <input type="hidden" name="action" value="password">
      <div class="field"><label for="current">Starter password</label><input id="current" name="current" type="password" autocomplete="current-password" required></div>
      <div class="field"><label for="new">New password <span>(at least 10 characters)</span></label><input id="new" name="new" type="password" autocomplete="new-password" minlength="10" required></div>
      <div class="field"><label for="confirm">Type the new password again</label><input id="confirm" name="confirm" type="password" autocomplete="new-password" minlength="10" required></div>
      <button class="btn btn--primary btn--lg" type="submit">Save my password</button>
    </form>
  </section>

<?php else: ?>
  <div class="owner-intro">
    <h1>Save Santa tracker</h1>
    <?php if (empty($a52_saved['updatedAt'])): ?>
    <p class="owner-hint">Not saved yet. Enter the totals below and press <strong>Save</strong> to update the website.</p>
    <?php else: ?>
    <p class="owner-hint">Last saved <strong><?= a52_h(a52_when($a52_saved['updatedAt'])) ?></strong> with <?= (int) $a52_saved['nice'] ?> Nice and <?= (int) $a52_saved['naughty'] ?> Naughty shakes.</p>
    <?php endif; ?>
  </div>

  <form method="post" class="owner-form" data-owner-form novalidate>
    <input type="hidden" name="csrf" value="<?= a52_h($_SESSION['csrf']) ?>">
    <input type="hidden" name="action" value="save">

    <section class="owner-card">
      <h2><svg class="icon" aria-hidden="true"><use href="#i-heart"/></svg>Rescue numbers</h2>
      <p class="owner-hint">Enter the total number of Christmas shakes sold so far, from the start of the mission until now.</p>
      <div class="counters">
        <div class="counter counter--nice">
          <label for="nice">Nice shakes sold <small>Brings Santa down</small></label>
          <div class="stepper">
            <button type="button" data-step="-1" data-target="nice" aria-label="One less Nice shake"><svg class="icon" aria-hidden="true"><use href="#i-minus"/></svg></button>
            <input id="nice" name="nice" type="number" inputmode="numeric" min="0" max="1000000" step="1" value="<?= (int) $a52_data['nice'] ?>" required>
            <button type="button" data-step="1" data-target="nice" aria-label="One more Nice shake"><svg class="icon" aria-hidden="true"><use href="#i-plus"/></svg></button>
          </div>
        </div>
        <div class="counter counter--naughty">
          <label for="naughty">Naughty shakes sold <small>Sends Santa up</small></label>
          <div class="stepper">
            <button type="button" data-step="-1" data-target="naughty" aria-label="One less Naughty shake"><svg class="icon" aria-hidden="true"><use href="#i-minus"/></svg></button>
            <input id="naughty" name="naughty" type="number" inputmode="numeric" min="0" max="1000000" step="1" value="<?= (int) $a52_data['naughty'] ?>" required>
            <button type="button" data-step="1" data-target="naughty" aria-label="One more Naughty shake"><svg class="icon" aria-hidden="true"><use href="#i-plus"/></svg></button>
          </div>
        </div>
      </div>

      <div class="quick">
        <p><strong>Quick add today’s sales</strong><span>Type today’s sales and tap Add. They’re added to the totals above.</span></p>
        <div class="quick__row">
          <label>Nice today<input type="number" inputmode="numeric" min="0" data-quick="nice" placeholder="0"></label>
          <label>Naughty today<input type="number" inputmode="numeric" min="0" data-quick="naughty" placeholder="0"></label>
          <button class="btn btn--ghost" type="button" data-quick-add><svg class="icon" aria-hidden="true"><use href="#i-plus"/></svg>Add to totals</button>
        </div>
      </div>

      <div class="preview" aria-live="polite">
        <div class="preview__top"><span>What visitors will see</span><strong data-preview-text><?= max(0, $a52_net) ?> of <?= (int) $a52_data['goal'] ?> steps</strong></div>
        <div class="meter__track"><span class="meter__fill" data-preview-fill style="width:<?= a52_h(round(max(0, min(1, $a52_net / max(1, (int) $a52_data['goal']))) * 100, 1)) ?>%"></span></div>
        <p class="preview__note" data-preview-note></p>
      </div>
    </section>

    <section class="owner-card">
      <h2><svg class="icon" aria-hidden="true"><use href="#i-calendar"/></svg>Mission settings</h2>
      <div class="owner-grid3">
        <div class="field"><label for="goal">Steps to save Santa</label><input id="goal" name="goal" type="number" inputmode="numeric" min="1" max="100000" value="<?= (int) $a52_data['goal'] ?>" required></div>
        <div class="field"><label for="deadline_date">Mission ends on</label><input id="deadline_date" name="deadline_date" type="date" value="<?= a52_h($a52_deadline_date) ?>" required></div>
        <div class="field"><label for="deadline_time">At</label><input id="deadline_time" name="deadline_time" type="time" value="<?= a52_h($a52_deadline_time ?: '23:59') ?>" required></div>
      </div>
    </section>

    <section class="owner-card">
      <h2><svg class="icon" aria-hidden="true"><use href="#i-gift"/></svg>Christmas shakes</h2>
      <p class="owner-hint">These six shakes appear on the Save Santa page. Choose whether each one is on the Nice list or the Naughty list.</p>
      <?php if (!empty($a52_saved['sampleShakes'])): ?>
      <div class="flash flash--warn"><svg class="icon" aria-hidden="true"><use href="#i-info"/></svg><p>These are sample shakes we made up to get you started. Replace them with your real Christmas shakes, then press Save.</p></div>
      <?php endif; ?>
      <div class="shake-edits">
      <?php foreach ($a52_data['shakes'] as $i => $s):
          $theme = isset(A52_THEMES[$s['theme'] ?? '']) ? $s['theme'] : 'candycane';
          $t = A52_THEMES[$theme];
          $list = ($s['list'] ?? 'nice') === 'naughty' ? 'naughty' : 'nice'; ?>
        <fieldset class="shake-edit shake-edit--<?= $list ?>" data-shake-edit>
          <legend>Shake <?= $i + 1 ?></legend>
          <div class="shake-edit__art">
            <svg viewBox="0 0 200 280" data-theme-preview style="--shake:<?= a52_h($t['shake']) ?>;--drip:<?= a52_h($t['drip']) ?>;--straw:<?= a52_h($t['straw']) ?>" aria-hidden="true"><use href="#shake"/><use data-top href="#<?= a52_h($t['top']) ?>"/></svg>
          </div>
          <div class="shake-edit__fields">
            <div class="seg" role="radiogroup" aria-label="Shake <?= $i + 1 ?> list">
              <label class="seg__nice"><input type="radio" name="shake_list[<?= $i ?>]" value="nice"<?= $list === 'nice' ? ' checked' : '' ?>><span>Nice list</span></label>
              <label class="seg__naughty"><input type="radio" name="shake_list[<?= $i ?>]" value="naughty"<?= $list === 'naughty' ? ' checked' : '' ?>><span>Naughty list</span></label>
            </div>
            <div class="field"><label for="name-<?= $i ?>">Name</label><input id="name-<?= $i ?>" name="shake_name[<?= $i ?>]" maxlength="40" required value="<?= a52_h($s['name'] ?? '') ?>"></div>
            <div class="field"><label for="desc-<?= $i ?>">Description <span>(short and tasty)</span></label><textarea id="desc-<?= $i ?>" name="shake_desc[<?= $i ?>]" maxlength="140" rows="3"><?= a52_h($s['description'] ?? '') ?></textarea></div>
            <div class="owner-grid2">
              <div class="field"><label for="price-<?= $i ?>">Price <span>(optional)</span></label><input id="price-<?= $i ?>" name="shake_price[<?= $i ?>]" maxlength="12" placeholder="R75" value="<?= a52_h($s['price'] ?? '') ?>"></div>
              <div class="field"><label for="theme-<?= $i ?>">Look</label>
                <select id="theme-<?= $i ?>" name="shake_theme[<?= $i ?>]" data-theme-select>
                  <?php foreach (A52_THEMES as $key => $opt): ?><option value="<?= a52_h($key) ?>"<?= $key === $theme ? ' selected' : '' ?>><?= a52_h($opt['label']) ?></option><?php endforeach; ?>
                </select>
              </div>
            </div>
          </div>
        </fieldset>
      <?php endforeach; ?>
      </div>
    </section>

    <div class="savebar">
      <div class="savebar__inner">
        <span class="savebar__status" data-dirty>Everything is saved</span>
        <button class="btn btn--primary btn--lg" type="submit"><svg class="icon" aria-hidden="true"><use href="#i-check"/></svg>Save &amp; update website</button>
      </div>
    </div>
  </form>

  <?php $a52_history = array_reverse(a52_read_private(A52_STATE_DIR . '/history.php')); ?>
  <section class="owner-card">
    <h2><svg class="icon" aria-hidden="true"><use href="#i-clock"/></svg>Recent updates</h2>
    <?php if (!$a52_history): ?>
      <p class="owner-hint">Your saves will be listed here, so you can always check what you entered.</p>
    <?php else: ?>
      <div class="history" tabindex="0" role="region" aria-label="Recent updates table"><table>
        <thead><tr><th scope="col">Saved</th><th scope="col">Nice</th><th scope="col">Naughty</th><th scope="col">Steps</th></tr></thead>
        <tbody>
        <?php foreach (array_slice($a52_history, 0, 12) as $row): ?>
          <tr><td><?= a52_h(a52_when($row['at'] ?? null)) ?></td><td><?= (int) ($row['nice'] ?? 0) ?></td><td><?= (int) ($row['naughty'] ?? 0) ?></td><td><?= max(0, (int) ($row['nice'] ?? 0) - (int) ($row['naughty'] ?? 0)) ?> / <?= (int) ($row['goal'] ?? 200) ?></td></tr>
        <?php endforeach; ?>
        </tbody>
      </table></div>
    <?php endif; ?>
  </section>

  <section class="owner-card">
    <h2><svg class="icon" aria-hidden="true"><use href="#i-lock"/></svg>Change password</h2>
    <form method="post" class="form owner-grid3">
      <input type="hidden" name="csrf" value="<?= a52_h($_SESSION['csrf']) ?>">
      <input type="hidden" name="action" value="password">
      <div class="field"><label for="pw-current">Current password</label><input id="pw-current" name="current" type="password" autocomplete="current-password" required></div>
      <div class="field"><label for="pw-new">New password</label><input id="pw-new" name="new" type="password" autocomplete="new-password" minlength="10" required></div>
      <div class="field"><label for="pw-confirm">New password again</label><input id="pw-confirm" name="confirm" type="password" autocomplete="new-password" minlength="10" required></div>
      <div><button class="btn btn--ghost" type="submit">Change password</button></div>
    </form>
  </section>
<?php endif; ?>

</main>

<script type="application/json" id="themes-data"><?= json_encode(A52_THEMES, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT) ?></script>
<script nonce="<?= a52_h($a52_nonce) ?>">
(() => {
  'use strict';
  document.querySelectorAll('[data-reveal-password]').forEach(btn => {
    const input = document.getElementById(btn.dataset.revealPassword);
    btn.addEventListener('click', () => {
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.textContent = show ? 'Hide' : 'Show';
      btn.setAttribute('aria-pressed', String(show));
    });
  });

  const form = document.querySelector('[data-owner-form]');
  if (!form) return;
  const themes = JSON.parse(document.getElementById('themes-data').textContent);
  const field = name => form.querySelector('[name="' + name + '"]');
  const num = el => Math.max(0, Math.floor(Number(el && el.value) || 0));
  const nice = field('nice'), naughty = field('naughty'), goal = field('goal');
  const status = document.querySelector('[data-dirty]');
  let dirty = false;

  const markDirty = () => {
    if (dirty) return;
    dirty = true;
    status.textContent = 'You have unsaved changes';
    status.classList.add('is-dirty');
  };

  form.querySelectorAll('[data-step]').forEach(btn => btn.addEventListener('click', () => {
    const target = document.getElementById(btn.dataset.target);
    target.value = Math.max(0, num(target) + Number(btn.dataset.step));
    target.dispatchEvent(new Event('input', { bubbles: true }));
  }));

  const quickBtn = form.querySelector('[data-quick-add]');
  if (quickBtn) quickBtn.addEventListener('click', () => {
    const qn = form.querySelector('[data-quick="nice"]'), qq = form.querySelector('[data-quick="naughty"]');
    if (!num(qn) && !num(qq)) { qn.focus(); return; }
    nice.value = num(nice) + num(qn);
    naughty.value = num(naughty) + num(qq);
    qn.value = ''; qq.value = '';
    nice.dispatchEvent(new Event('input', { bubbles: true }));
    quickBtn.classList.add('is-done');
    quickBtn.lastChild.textContent = 'Added! Now press Save';
    setTimeout(() => { quickBtn.classList.remove('is-done'); quickBtn.lastChild.textContent = 'Add to totals'; }, 2600);
  });

  const fill = form.querySelector('[data-preview-fill]');
  const text = form.querySelector('[data-preview-text]');
  const note = form.querySelector('[data-preview-note]');
  const preview = () => {
    const g = Math.max(1, num(goal));
    const net = num(nice) - num(naughty);
    const p = Math.min(1, Math.max(0, net / g));
    fill.style.width = (p * 100).toFixed(1) + '%';
    text.textContent = Math.max(0, net) + ' of ' + g + ' steps';
    note.textContent = p >= 1 ? 'Santa will be shown as saved, with a celebration!'
      : net <= 0 ? 'Santa will be shown up on the mothership.'
      : 'Santa will be shown ' + Math.round(p * 100) + '% of the way down. ' + (g - net) + ' more Nice shakes to go.';
  };
  preview();

  form.querySelectorAll('[data-shake-edit]').forEach(card => {
    const select = card.querySelector('[data-theme-select]');
    const svg = card.querySelector('[data-theme-preview]');
    const top = svg.querySelector('[data-top]');
    select.addEventListener('change', () => {
      const t = themes[select.value];
      if (!t) return;
      svg.style.setProperty('--shake', t.shake);
      svg.style.setProperty('--drip', t.drip);
      svg.style.setProperty('--straw', t.straw);
      top.setAttribute('href', '#' + t.top);
    });
    card.querySelectorAll('input[type="radio"]').forEach(radio => radio.addEventListener('change', () => {
      card.classList.toggle('shake-edit--naughty', radio.value === 'naughty' && radio.checked);
      card.classList.toggle('shake-edit--nice', radio.value === 'nice' && radio.checked);
    }));
  });

  form.addEventListener('input', () => { markDirty(); preview(); });
  form.addEventListener('change', markDirty);
  form.addEventListener('submit', () => { dirty = false; });
  window.addEventListener('beforeunload', e => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
})();
</script>
</body>
</html>
