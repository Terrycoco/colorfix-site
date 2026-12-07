<?php
declare(strict_types=1);

require_once __DIR__ . '/auth.php';

use App\Repos\PdoFrontPageBuildContentRepository;
use App\SYSTEM\Http\AdminHttp;

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    header('Allow: POST');
    AdminHttp::respond(['ok' => false, 'error' => 'POST required.'], 405);
}

$order = AdminHttp::input()['order'] ?? null;
if (!is_array($order) || !array_is_list($order) || count($order) > 500) {
    AdminHttp::respond(['ok' => false, 'error' => 'Invalid homepage tile order.'], 400);
}
foreach ($order as $key) {
    if (!is_string($key) || !preg_match('/^(item|query):[1-9][0-9]{0,19}$/D', $key)) {
        AdminHttp::respond(['ok' => false, 'error' => 'Invalid homepage tile ID.'], 400);
    }
}
if (count(array_unique($order)) !== count($order)) {
    AdminHttp::respond(['ok' => false, 'error' => 'Duplicate homepage tile ID.'], 400);
}
try {
    (new PdoFrontPageBuildContentRepository($pdo))->saveTileOrder($order);
    AdminHttp::respond(['ok' => true]);
} catch (Throwable $error) {
    error_log('Homepage order save failed: ' . $error->getMessage());
    AdminHttp::respond(['ok' => false, 'error' => 'Unable to save the homepage order.'], 500);
}
