<?php
declare(strict_types=1);

require_once __DIR__ . '/../auth.php'; // SYSTEM admin validation

use App\ARTICLES\Repos\PdoArticleRepository;
use App\ARTICLES\Services\ArticleAIEditorialService;
use App\SYSTEM\Http\AdminHttp;

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    header('Allow: POST');
    AdminHttp::respond(['ok' => false, 'error' => 'POST required.'], 405);
}

try {
    $raw = file_get_contents('php://input', false, null, 0, 2 * 1024 * 1024 + 1);
    if ($raw === false || strlen($raw) > 2 * 1024 * 1024) {
        throw new InvalidArgumentException('The import is too large.');
    }
    $payload = json_decode($raw, true, 512, JSON_THROW_ON_ERROR);
    $id = filter_var($payload['article_id'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
    $document = $payload['document'] ?? null;
    if (!$id || !is_array($document)) {
        throw new InvalidArgumentException('An article ID and a complete article.json document are required.');
    }
    $service = new ArticleAIEditorialService(new PdoArticleRepository($pdo));
    $action = $payload['action'] ?? null;
    if ($action === 'preview') {
        AdminHttp::respond(['ok' => true, 'preview' => $service->preview($id, $document)]);
    }
    if ($action === 'save' && is_string($payload['revision'] ?? null)) {
        AdminHttp::respond(['ok' => true, 'article_id' => $service->save($id, $document, $payload['revision'])]);
    }
    throw new InvalidArgumentException('Preview the import before saving it.');
} catch (JsonException | InvalidArgumentException $error) {
    AdminHttp::respond(['ok' => false, 'error' => $error->getMessage()], 400);
} catch (DomainException $error) {
    AdminHttp::respond(['ok' => false, 'error' => $error->getMessage()], 409);
} catch (OutOfBoundsException $error) {
    AdminHttp::respond(['ok' => false, 'error' => $error->getMessage()], 404);
} catch (Throwable $error) {
    error_log('[ArticleAIImport] ' . $error->getMessage());
    AdminHttp::respond(['ok' => false, 'error' => 'The editorial import could not be completed.'], 500);
}
