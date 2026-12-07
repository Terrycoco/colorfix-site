<?php
declare(strict_types=1);

namespace App\MARK\Services;

use InvalidArgumentException;
use RuntimeException;

/**
 * Read-only coordinator for MARK source snapshots.
 *
 * Providers are adapters to the owning departments' public services, NOT
 * repositories or SQL queries. Each provider is injected by the composition
 * root once that department's export-facing interface has been confirmed.
 *
 * Article provider:   fn(int $articleId): ?array
 * Playlist provider:  fn(int $playlistId): ?array
 * Photo provider:     fn(int $photoLibraryId): ?array
 * Palette provider:   fn(int $paletteId): ?array
 *
 * Photo payloads must include the Photo Library's photo_description and a
 * usable image reference; actual image-byte export belongs to PackageBuilder.
 */
final class MarkSourceCollector
{
    private \Closure $articleProvider;
    private \Closure $playlistProvider;
    private \Closure $photoProvider;
    private \Closure $paletteProvider;

    public function __construct(
        callable $articleProvider,
        callable $playlistProvider,
        callable $photoProvider,
        callable $paletteProvider
    ) {
        $this->articleProvider = \Closure::fromCallable($articleProvider);
        $this->playlistProvider = \Closure::fromCallable($playlistProvider);
        $this->photoProvider = \Closure::fromCallable($photoProvider);
        $this->paletteProvider = \Closure::fromCallable($paletteProvider);
    }

    /**
     * Collect only the explicitly selected source(s). All playlist slides are
     * retained as context; no analyzer role is treated as an analysis filter.
     *
     * @return array<string,mixed>
     */
    public function collect(string $outputMode, ?int $articleId, ?int $playlistId): array
    {
        if (!in_array($outputMode, ['article_only', 'playlist_only', 'article_and_playlist'], true)) {
            throw new InvalidArgumentException('Invalid MARK output mode.');
        }
        $needArticle = $outputMode !== 'playlist_only';
        $needPlaylist = $outputMode !== 'article_only';
        if ($needArticle && ($articleId === null || $articleId <= 0)) {
            throw new InvalidArgumentException('Article ID is required for this mode.');
        }
        if ($needPlaylist && ($playlistId === null || $playlistId <= 0)) {
            throw new InvalidArgumentException('Playlist ID is required for this mode.');
        }

        $result = ['output_mode' => $outputMode];
        $photoIds = [];
        $paletteIds = [];

        if ($needArticle) {
            $article = ($this->articleProvider)($articleId);
            if (!is_array($article)) {
                throw new MarkExportException("Saved article #{$articleId} could not be found. Select an available article and retry.");
            }
            $articleRecord = isset($article['article']) && is_array($article['article'])
                ? $article['article'] : $article;
            if ((int) ($articleRecord['id'] ?? 0) !== $articleId) {
                throw new RuntimeException('ARTICLES returned an unexpected article ID.');
            }
            $result['article_id'] = $articleId;
            $result['article'] = $article;
            foreach (['hero_asset_id', 'hero_inset_asset_id', 'hero_mobile_asset_id'] as $field) {
                self::addId($photoIds, $articleRecord[$field] ?? null);
            }
            foreach (($article['sections'] ?? []) as $section) {
                if (!is_array($section)) continue;
                self::addId($photoIds, $section['asset_id'] ?? null);
                self::addId($paletteIds, $section['palette_id'] ?? null);
            }
        }

        if ($needPlaylist) {
            $playlist = ($this->playlistProvider)($playlistId);
            if (!is_array($playlist) || (int) ($playlist['playlist_id'] ?? 0) !== $playlistId) {
                throw new MarkExportException("Playlist #{$playlistId} could not be found. Select an available playlist and retry.");
            }
            if (!isset($playlist['slides']) || !is_array($playlist['slides'])) {
                throw new RuntimeException('PLAYLISTS did not supply ordered slides.');
            }
            $seenSlides = [];
            foreach ($playlist['slides'] as $slide) {
                if (!is_array($slide)) {
                    throw new RuntimeException('PLAYLISTS supplied an invalid slide.');
                }
                $slideId = (int) ($slide['playlist_item_id'] ?? 0);
                if ($slideId <= 0 || isset($seenSlides[$slideId])) {
                    throw new RuntimeException('PLAYLISTS supplied a missing or duplicate playlist_item_id.');
                }
                if ((int) ($slide['playlist_id'] ?? 0) !== $playlistId) {
                    throw new RuntimeException('Slide belongs to a different playlist.');
                }
                $seenSlides[$slideId] = true;
                self::addId($photoIds, $slide['photo_library_id'] ?? null);
                self::addId($paletteIds, $slide['saved_palette_id'] ?? null);
                // Publishing eligibility and analyzer_role remain unchanged.
            }
            $result['playlist_id'] = $playlistId;
            $result['playlist'] = $playlist;
        }

        $result['photos'] = [];
        foreach (array_keys($photoIds) as $id) {
            $photo = ($this->photoProvider)($id);
            if (!is_array($photo)) {
                throw new MarkExportException("Photo #{$id} could not be found. Check the photo references in the saved article or playlist.");
            }
            if ((int) ($photo['photo_library_id'] ?? $photo['id'] ?? 0) !== $id) {
                throw new RuntimeException('PHOTOS returned an unexpected photo ID.');
            }
            if (!array_key_exists('photo_description', $photo)) {
                throw new RuntimeException("PHOTOS did not supply photo_description for photo {$id}.");
            }
            $result['photos'][] = $photo;
            // The photo-owned palette is independent of playlist item palettes.
            self::addId($paletteIds, $photo['palette_id'] ?? null);
        }

        $result['palettes'] = [];
        foreach (array_keys($paletteIds) as $id) {
            $palette = ($this->paletteProvider)($id);
            if (!is_array($palette)) {
                throw new RuntimeException("PALETTES could not supply palette {$id}.");
            }
            $result['palettes'][] = ['palette_id' => $id, 'data' => $palette];
        }

        return $result;
    }

    /** @param array<int,true> $set */
    private static function addId(array &$set, mixed $value): void
    {
        if ($value === null || $value === '') return;
        $id = filter_var($value, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
        if ($id !== false) {
            $set[(int) $id] = true;
        }
    }
}
