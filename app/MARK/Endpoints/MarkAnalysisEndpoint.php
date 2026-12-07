<?php
declare(strict_types=1);
namespace App\MARK\Endpoints;

use App\MARK\Repos\PdoMarkAnalysisRepository;
use App\MARK\Repos\PdoMarkMatrixRepository;
use App\MARK\Services\MarkArticleHandoffService;
use App\MARK\Services\MarkExportException;
use App\MARK\Services\MarkGapsOnly;
use App\MARK\Services\MarkProductionSelection;
use App\MARK\Services\MarkSourceProviderFactory;
use App\SYSTEM\Services\AdminAuthService;
use DomainException;
use InvalidArgumentException;
use PDO;
use Throwable;

/** Admin-only saved AI analysis, not a publishing/approval action. */
final class MarkAnalysisEndpoint
{
    public static function handle(PDO $pdo): void
    {
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: private, no-store');
        header('X-Content-Type-Options: nosniff');
        try {
            if (AdminAuthService::fromPdo($pdo)->currentUser(true) === null) {
                self::respond(401, ['ok' => false, 'error' => 'Admin sign-in required.']); return;
            }
            $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
            if (!in_array($method, ['GET', 'POST'], true)) {
                header('Allow: GET, POST'); self::respond(405, ['ok' => false, 'error' => 'GET or POST required.']); return;
            }
            if ($method === 'POST') {
                $origin = (string) ($_SERVER['HTTP_ORIGIN'] ?? '');
                $host = (string) ($_SERVER['HTTP_HOST'] ?? '');
                if ($origin === '' || parse_url($origin, PHP_URL_HOST) !== explode(':', $host)[0]
                    || parse_url($origin, PHP_URL_SCHEME) !== 'https') {
                    self::respond(403, ['ok' => false, 'error' => 'Same-origin HTTPS request required.']); return;
                }
                $input = json_decode(file_get_contents('php://input'), true, 512, JSON_THROW_ON_ERROR);
            } else {
                $input = $_GET;
                if (array_key_exists('article_handoff', $input)) {
                    $articleId = self::id($input['article_handoff']);
                    if (!$articleId) throw new InvalidArgumentException('Valid article ID required.');
                    self::respond(200, ['ok' => true, 'item' => (new MarkArticleHandoffService($pdo))->get($articleId)]);
                    return;
                }
            }
            if (!is_array($input)) throw new InvalidArgumentException('Expected JSON object.');
            $type = (string) ($input['analysis_type'] ?? '');
            $mode = (string) ($input['source_mode'] ?? '');
            if (!preg_match('/^[a-z][a-z0-9_]{0,99}$/D', $type)) throw new InvalidArgumentException('Invalid analysis type.');
            if (!in_array($mode, ['article', 'playlist', 'both'], true)) throw new InvalidArgumentException('Invalid source mode.');
            $article = self::id($input['article_id'] ?? null);
            $playlist = self::id($input['playlist_id'] ?? null);
            if (($mode !== 'playlist' && !$article) || ($mode !== 'article' && !$playlist)) {
                throw new InvalidArgumentException('Missing article or playlist identity.');
            }
            $article = $mode === 'playlist' ? 0 : $article;
            $playlist = $mode === 'article' ? 0 : $playlist;
            $repo = new PdoMarkAnalysisRepository($pdo);
            if ($method === 'GET') {
                self::respond(200, ['ok' => true, 'item' => $repo->find($type, $mode, $article, $playlist)]); return;
            }
            if (!is_array($input['assets'] ?? null) || !array_is_list($input['assets']) || count($input['assets']) > 300
                || ($input['source_mode'] ?? '') !== $mode
                || ($mode !== 'playlist' && (int)($input['article_id'] ?? 0) !== $article)
                || ($mode !== 'article' && (int)($input['playlist_id'] ?? 0) !== $playlist)) {
                throw new InvalidArgumentException('Analysis source identity is inconsistent.');
            }
            $analysis = $input;
            unset($analysis['analysis_type']);
            $exportMode = $input['export_mode'] ?? 'full';
            if (!in_array($exportMode, ['full', MarkGapsOnly::MODE], true)
                || ($exportMode !== MarkGapsOnly::MODE && (isset($input['gaps_revision']) || isset($input['action'])))) {
                throw new InvalidArgumentException('Invalid MARK import mode.');
            }
            $analysis = MarkProductionSelection::validateAnalysis($analysis, MarkSourceProviderFactory::create($pdo));
            if ($exportMode === MarkGapsOnly::MODE) {
                $action = $input['action'] ?? 'save';
                if (!in_array($action, ['preview', 'save'], true)) throw new InvalidArgumentException('Invalid Gaps Only action.');
                $rules = (new PdoMarkMatrixRepository($pdo))->listBySource($mode);
                if ($action === 'preview') {
                    $saved = $repo->find($type, $mode, $article, $playlist);
                    self::respond(200, ['ok' => true, 'item' => MarkGapsOnly::apply($saved, $analysis, $rules)]);
                    return;
                }
                $pdo->beginTransaction();
                try {
                    $saved = $repo->find($type, $mode, $article, $playlist, true);
                    $merged = MarkGapsOnly::apply($saved, $analysis, $rules);
                    if ($input['assets'] !== []) $repo->save($type, $mode, $article, $playlist, $merged, $saved === null);
                    $pdo->commit();
                } catch (Throwable $e) {
                    if ($pdo->inTransaction()) $pdo->rollBack();
                    if ($e instanceof \PDOException && (string)$e->getCode() === '23000') {
                        throw new DomainException('Saved MARK copy changed during import. Export a fresh Gaps Only package.', 0, $e);
                    }
                    throw $e;
                }
                self::respond(200, ['ok' => true, 'item' => $merged]);
                return;
            }
            unset($analysis['export_mode']);
            $repo->save($type, $mode, $article, $playlist, $analysis);
            self::respond(200, ['ok' => true]);
        } catch (InvalidArgumentException|\JsonException $e) {
            self::respond(400, ['ok' => false, 'error' => $e->getMessage()]);
        } catch (DomainException|MarkExportException $e) {
            self::respond(409, ['ok' => false, 'error' => $e->getMessage()]);
        } catch (Throwable $e) {
            error_log('[MARK Analysis] ' . $e);
            self::respond(500, ['ok' => false, 'error' => 'Could not access saved analysis. Check PHP error log.']);
        }
    }
    private static function id(mixed $value): int
    {
        $id = filter_var($value, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
        return $id === false ? 0 : (int) $id;
    }
    private static function respond(int $status, array $body): void
    {
        http_response_code($status);
        echo json_encode($body, JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
    }
}
