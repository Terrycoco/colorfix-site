<?php
declare(strict_types=1);

namespace App\MARK\Services;

use App\ARTICLES\Repos\PdoArticleRepository;
use App\ARTICLES\Services\ArticleService;
use App\PALETTES\Managers\SavedPaletteManager;
use App\PHOTOS\Services\PhotoMarketingSourceService;
use App\PLAYLISTS\Services\PlaylistMarketingSourceService;
use PDO;

/** Composition root: MARK calls owning-department interfaces only. */
final class MarkSourceProviderFactory
{
    public static function create(PDO $pdo): MarkSourceCollector
    {
        $articles = new ArticleService(new PdoArticleRepository($pdo));
        $playlists = new PlaylistMarketingSourceService($pdo);
        $photos = new PhotoMarketingSourceService($pdo);
        $palettes = new SavedPaletteManager($pdo);
        return new MarkSourceCollector(
            static fn(int $id): ?array => $articles->getArticle($id),
            static fn(int $id): ?array => $playlists->get($id),
            static fn(int $id): ?array => $photos->get($id),
            static fn(int $id): ?array => $palettes->get($id)
        );
    }
}
