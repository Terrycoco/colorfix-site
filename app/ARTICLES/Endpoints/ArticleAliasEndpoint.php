<?php
declare(strict_types=1);
namespace App\ARTICLES\Endpoints;

use App\REX\Services\RexArticleAliases;
use PDO;

final class ArticleAliasEndpoint
{
    public static function handle(PDO $pdo): void
    {
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') { http_response_code(405); echo json_encode(['ok' => false]); return; }
        try {
            $id = (new RexArticleAliases($pdo))->publishedArticleId((string)($_GET['slug'] ?? ''));
            if (!$id) { http_response_code(404); echo json_encode(['ok' => false, 'error' => 'Not found']); return; }
            echo json_encode(['ok' => true, 'article_id' => $id]);
        } catch (\DomainException $e) {
            http_response_code(404); echo json_encode(['ok' => false, 'error' => 'Not found']);
        } catch (\Throwable $e) {
            error_log('Article alias resolution failed: ' . $e->getMessage());
            http_response_code(503); echo json_encode(['ok' => false, 'error' => 'Temporarily unavailable']);
        }
    }
}
