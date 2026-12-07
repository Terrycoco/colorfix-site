<?php
declare(strict_types=1);

require_once __DIR__ . '/../auth.php';

use App\ARTICLES\Services\PublicArticleService;
use App\SYSTEM\Http\AdminHttp;

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    header('Allow: POST');
    AdminHttp::respond(['ok' => false, 'error' => 'POST required.'], 405);
}

try {
    $item = (new PublicArticleService($pdo))->preview(AdminHttp::input());
    AdminHttp::respond(['ok' => true, 'item' => $item]);
} catch (InvalidArgumentException $error) {
    AdminHttp::respond(['ok' => false, 'error' => $error->getMessage()], 400);
} catch (Throwable $error) {
    error_log('[ArticlePreview] ' . $error->getMessage());
    AdminHttp::respond(['ok' => false, 'error' => 'Unable to build the article preview.'], 500);
}
