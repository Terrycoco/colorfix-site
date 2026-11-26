<?php
declare(strict_types=1);

namespace App\ARTICLES\Services;

use App\ARTICLES\Repos\PdoArticleRepository;
use App\PLAYLISTS\Managers\PlaylistManager;
use InvalidArgumentException;
use PDO;
use Throwable;

/** Coordinate editorial save and optional source-playlist link in one transaction. */
final class ArticlePlaylistSaveService
{
    public function __construct(private PDO $pdo) {}

    public function save(array $payload): int
    {
        $explicitSource = array_key_exists('source_playlist_id', $payload);
        $target = $payload['source_playlist_id'] ?? null;
        if ($target !== null && $target !== '' && $target !== 0 && $target !== '0') {
            $target = filter_var($target, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
            if ($target === false) throw new InvalidArgumentException('Invalid source_playlist_id.');
            $target = (int)$target;
        } else {
            $target = null;
        }
        $owns = !$this->pdo->inTransaction();
        if ($owns) $this->pdo->beginTransaction();
        try {
            $playlists = new PlaylistManager($this->pdo);
            $articleId = (int)($payload['id'] ?? 0);
            // Other existing save callers may omit the optional field. Preserve their link.
            if (!$explicitSource && $articleId > 0) {
                $target = $playlists->sourcePlaylistForArticle($articleId);
            }
            // Validate link conflict before saving any article copy.
            if ($target !== null) {
                $linked = $playlists->linkedArticleForUpdate($target);
                if ($linked !== null && $linked !== $articleId) {
                    throw new \DomainException('This playlist is already linked to another article.');
                }
            }
            $service = new ArticleService(new PdoArticleRepository($this->pdo));
            $savedId = $service->saveArticle($payload);
            if ($explicitSource) $playlists->setArticleSource($savedId, $target);
            if ($owns) $this->pdo->commit();
            return $savedId;
        } catch (Throwable $e) {
            if ($owns && $this->pdo->inTransaction()) $this->pdo->rollBack();
            throw $e;
        }
    }
}
