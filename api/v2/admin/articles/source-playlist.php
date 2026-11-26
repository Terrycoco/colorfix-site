<?php
declare(strict_types=1);

require_once __DIR__ . '/../auth.php'; // SYSTEM admin validation
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') { http_response_code(200); exit; }
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
require_once __DIR__ . '/../../../autoload.php';
require_once __DIR__ . '/../../../db.php';

use App\PLAYLISTS\Managers\PlaylistManager;
use App\ARTICLES\Repos\PdoArticleRepository;
use App\ARTICLES\Services\ArticleService;

function respond(array $body, int $code = 200): void {
    http_response_code($code);
    echo json_encode($body, JSON_UNESCAPED_SLASHES);
    exit;
}
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') respond(['ok'=>false,'error'=>'GET only'], 405);
$id = filter_var($_GET['article_id'] ?? null, FILTER_VALIDATE_INT, ['options'=>['min_range'=>1]]);
if (!$id) respond(['ok'=>false,'error'=>'Valid article_id required'], 400);
try {
    $article = (new ArticleService(new PdoArticleRepository($pdo)))->getArticle((int)$id);
    if (!$article) respond(['ok'=>false,'error'=>'Article not found'], 404);
    $playlistId = (new PlaylistManager($pdo))->sourcePlaylistForArticle((int)$id);
    respond(['ok'=>true,'article_id'=>(int)$id,'playlist_id'=>$playlistId]);
} catch (DomainException $e) {
    respond(['ok'=>false,'error'=>$e->getMessage()], 409);
} catch (Throwable $e) {
    error_log('Article source lookup failed: '.$e->getMessage());
    respond(['ok'=>false,'error'=>'Could not retrieve article source playlist'], 500);
}
