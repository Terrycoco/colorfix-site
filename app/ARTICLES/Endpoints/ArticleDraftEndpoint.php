<?php
declare(strict_types=1);

namespace App\ARTICLES\Endpoints;

use App\ARTICLES\Services\ArticleDraftService;
use App\ARTICLES\Services\ArticleDraftSourceService;
use DomainException;
use InvalidArgumentException;
use OutOfBoundsException;
use PDO;
use Throwable;

/** Admin-only read-only draft preview; SYSTEM auth belongs in the doorbell. */
final class ArticleDraftEndpoint
{
    public static function handle(PDO $pdo): void
    {
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
        if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') return;
        if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
            header('Allow: POST');
            self::respond(405, ['ok' => false, 'error' => 'POST only']);
            return;
        }
        try {
            $body = json_decode((string)file_get_contents('php://input'), true, 512, JSON_THROW_ON_ERROR);
            if (!is_array($body) || !isset($body['playlist_id']) ||
                !filter_var($body['playlist_id'], FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]])) {
                throw new InvalidArgumentException('A valid playlist_id is required.');
            }
            $playlistId = (int)$body['playlist_id'];
            $playlist = (new \App\PLAYLISTS\Managers\PlaylistManager($pdo))->getAdminPlaylist($playlistId);
            if (!$playlist) throw new OutOfBoundsException('Playlist not found.');
            $articleId = (int)($playlist['playlist']['article_id'] ?? 0);
            $confirmed = ($body['overwrite_confirmed'] ?? false) === true;
            if ($articleId > 0) {
                $article = (new \App\ARTICLES\Services\ArticleService(
                    new \App\ARTICLES\Repos\PdoArticleRepository($pdo)
                ))->getArticle($articleId);
                if (!$article) throw new DomainException('Playlist references an article that cannot be loaded.');
                $existing = ['id' => $articleId, 'title' => $article['title'] ?? '', 'status' => $article['status'] ?? 'draft'];
                if (!$confirmed) {
                    self::respond(200, ['ok' => true, 'existing_article' => $existing]);
                    return;
                }
            } elseif ($confirmed) {
                throw new DomainException('Article association changed. Select the playlist again.');
            }
            $source = (new ArticleDraftSourceService($pdo))->fromPlaylist((int)$body['playlist_id']);

            $draft = (new ArticleDraftService())->buildFromPlaylist($source);
            self::respond(200, ['ok' => true, 'draft' => $draft, 'existing_article' => $existing ?? null]);
        } catch (InvalidArgumentException|\JsonException $e) {
            self::respond(400, ['ok' => false, 'error' => $e->getMessage()]);
        } catch (OutOfBoundsException $e) {
            self::respond(404, ['ok' => false, 'error' => $e->getMessage()]);
        } catch (DomainException $e) {
            self::respond(422, ['ok' => false, 'error' => $e->getMessage()]);
        } catch (Throwable $e) {
            error_log('Article draft assembly failed: ' . $e->getMessage());
            self::respond(500, ['ok' => false, 'error' => 'Article draft could not be assembled.']);
        }
    }

    private static function respond(int $status, array $body): void
    {
        http_response_code($status);
        echo json_encode($body, JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
    }
}
