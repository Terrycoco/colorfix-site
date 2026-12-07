<?php
declare(strict_types=1);

namespace App\MARK\Services;

use App\ARTICLES\Repos\PdoArticleRepository;
use App\ARTICLES\Services\ArticleService;
use App\MARK\Repos\PdoMarkMatrixRepository;
use App\PHOTOS\Services\PhotoMarketingSourceService;
use App\PLAYLISTS\Managers\PlaylistManager;
use PDO;

/** Resolve a saved article's default MARK assignment using owning-department services. */
final class MarkArticleHandoffService
{
    public function __construct(private PDO $pdo) {}

    public function get(int $articleId): array
    {
        $article = (new ArticleService(new PdoArticleRepository($this->pdo)))->getArticle($articleId);
        if (!$article) throw new MarkExportException("Saved article #{$articleId} was not found.");
        $playlists = new PlaylistManager($this->pdo);
        $playlistId = $playlists->sourcePlaylistForArticle($articleId);
        $playlist = $playlistId ? ($playlists->getAdminPlaylist($playlistId)['playlist'] ?? null) : null;
        if ($playlistId && !$playlist) throw new MarkExportException("The source playlist #{$playlistId} was not found.");

        $mode = $playlistId ? 'both' : 'article';
        $rules = (new PdoMarkMatrixRepository($this->pdo))->listBySource($mode);
        $applicable = $playlistId ? ['google', 'pinterest', 'youtube'] : ['google', 'pinterest'];
        $channels = array_values(array_intersect($applicable, array_column($rules, 'destination')));
        if (!$channels) throw new MarkExportException('MARK has no active destinations for this source.');
        return [
            'article_id' => $articleId,
            'article_title' => ($article['handle'] ?? '') ?: $article['title'],
            'playlist_id' => $playlistId,
            'playlist_title' => $playlist['title'] ?? null,
            'source_mode' => $mode,
            'analysis_type' => $this->analysisType($article, $playlist),
            'channels' => $channels,
        ];
    }

    private function analysisType(array $article, ?array $playlist): string
    {
        $type = strtolower(trim((string)($playlist['editorial_type'] ?? '')));
        if (in_array($type, ['artwork', 'makeover', 'teaching'], true)) return $type;
        if (str_contains($type, 'makeover')) return 'makeover';
        if (in_array($type, ['palette_ideas', 'mistakes_fixes'], true)) return 'teaching';

        $ids = [$article['hero_asset_id'] ?? null, $article['hero_inset_asset_id'] ?? null, $article['hero_mobile_asset_id'] ?? null,
            ...array_column($article['sections'], 'asset_id')];
        $photos = new PhotoMarketingSourceService($this->pdo);
        foreach (array_unique(array_filter($ids)) as $id) {
            $photo = $photos->get((int)$id);
            if (in_array($photo['source_type'] ?? null, ['art', 'art_inspired'], true)) return 'artwork';
        }
        return ($article['type'] ?? '') === 'colorfix' ? 'makeover' : 'teaching';
    }
}
