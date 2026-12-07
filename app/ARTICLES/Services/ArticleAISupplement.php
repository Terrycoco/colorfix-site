<?php
declare(strict_types=1);

namespace App\ARTICLES\Services;

use App\PHOTOS\Repos\PdoPhotoLibraryRepository;
use App\PHOTOS\Services\PhotoEditorialService;
use App\PLAYLISTS\Managers\PlaylistManager;
use DomainException;
use InvalidArgumentException;
use PDO;

/** Read-only playlist context and preservation rules for supplemental editorial work. */
final class ArticleAISupplement
{
    public const MODE = 'gaps_only';
    private const NUMBERS = ['zero','one','two','three','four','five','six','seven','eight','nine','ten',
        'eleven','twelve','thirteen','fourteen','fifteen','sixteen','seventeen','eighteen','nineteen','twenty'];

    public static function read(PDO $pdo, array $article): array
    {
        $playlists = new PlaylistManager($pdo);
        $id = $playlists->sourcePlaylistForArticle((int)$article['id']);
        $playlist = $id ? $playlists->getAdminPlaylist($id) : null;
        if (($playlist['playlist']['editorial_type'] ?? null) !== 'artwork') {
            throw new DomainException('Gaps Only requires a linked artwork playlist.');
        }
        $ids = array_map('intval', array_column($playlist['items'], 'photo_library_id'));
        foreach ($article['sections'] as $section) $ids[] = (int)($section['asset_id'] ?? 0);
        foreach (['hero_asset_id', 'hero_inset_asset_id', 'hero_mobile_asset_id'] as $key) $ids[] = (int)($article[$key] ?? 0);
        $ids = array_values(array_unique(array_filter($ids)));
        return self::context($article, $playlist, (new PdoPhotoLibraryRepository($pdo))->findManyByIds($ids),
            (new PhotoEditorialService($pdo))->getMany($ids));
    }

    public static function context(array $article, array $playlist, array $photos, array $editorial): array
    {
        $represented = array_map('intval', array_column($article['sections'], 'asset_id'));
        $roomIds = [];
        $slides = [];
        foreach ($playlist['items'] as $slide) {
            $photoId = (int)($slide['photo_library_id'] ?? 0);
            if ($photoId > 0 && !isset($photos[$photoId])) {
                throw new DomainException("The playlist references missing Photo Library image #{$photoId}.");
            }
            $excluded = in_array(strtolower((string)($slide['item_type'] ?? '')),
                ['intro', 'outro', 'cover-image', 'brand-bumper'], true)
                || strtolower((string)($slide['analyzer_role'] ?? '')) === 'ignore';
            if ($photoId && !$excluded && ($photos[$photoId]['source_type'] ?? null) !== 'art') {
                $roomIds[$photoId] = true;
            }
            $slides[] = array_intersect_key($slide, array_flip([
                'playlist_item_id', 'order_index', 'item_type', 'analyzer_role', 'title', 'subtitle',
                'subtitle_2', 'body', 'photo_library_id',
            ]));
        }
        $assetIds = array_keys($roomIds);
        $missing = array_values(array_diff($assetIds, $represented));
        $before = count(array_filter($represented, static fn(int $id): bool =>
            $id > 0 && isset($photos[$id]) && ($photos[$id]['source_type'] ?? null) !== 'art'));
        $after = $before + count($missing);
        $fields = [];
        foreach (['title', 'dek', 'kicker', 'meta_description'] as $field) {
            $fields[$field] = self::updateCount($article[$field] ?? null, $before, $after);
        }
        $sections = [];
        foreach ($article['sections'] as $section) {
            $sections[(int)$section['id']] = [
                'heading' => self::updateCount($section['heading'] ?? null, $before, $after),
                'body' => self::updateCount($section['body'] ?? null, $before, $after),
            ];
        }
        $snapshot = [
            'playlist_id' => (int)$playlist['playlist']['playlist_id'],
            'title' => $playlist['playlist']['title'],
            'slides' => $slides,
            'new_room_photo_ids' => $missing,
            'existing_room_count' => $before,
            'updated_room_count' => $after,
            'required_collection_copy' => ['article' => $fields, 'sections_by_id' => $sections],
        ];
        ksort($editorial);
        ksort($photos);
        $photoVersions = array_map(static fn(array $photo): array => array_intersect_key($photo, array_flip([
            'source_type', 'rel_path', 'updated_at',
        ])), $photos);
        $snapshot['source_revision'] = hash('sha256', json_encode([$snapshot, $editorial, $photoVersions], JSON_THROW_ON_ERROR));
        return ['playlist' => $snapshot, 'photos' => $photos, 'editorial' => $editorial];
    }

    private static function updateCount(?string $text, int $before, int $after): ?string
    {
        if ($text === null || $before === 0 || $before === $after) return $text;
        $word = self::NUMBERS[$before] ?? (string)$before;
        $nouns = '(?:rooms?|interiors?|spaces?|room studies|interior studies|interpretations?|settings?)';
        return preg_replace_callback('/\b(' . $before . '|' . $word . ')\b(?=[ -](?:(?:very |different |distinct |separate |new |real |inspired ){0,3})' . $nouns . '\b)/iu',
            static function (array $match) use ($after): string {
                if (ctype_digit($match[0])) return (string)$after;
                $next = self::NUMBERS[$after] ?? (string)$after;
                if ($match[0] === strtoupper($match[0])) return strtoupper($next);
                return ucfirst($match[0]) === $match[0] ? ucfirst($next) : $next;
            }, $text) ?? $text;
    }

    public static function validate(array $snapshot, array $document, string $revision): void
    {
        if (($document['editorial_revision'] ?? null) !== $revision ||
            ($document['source_revision'] ?? null) !== $snapshot['source_revision']) {
            throw new DomainException('The saved article or playlist changed, or the Gaps Only revision is missing. Export a fresh package.');
        }
    }

    public static function preserve(array $snapshot, array $existing, array $fields, array $sections): void
    {
        $expected = $snapshot['required_collection_copy'];
        foreach ($expected['article'] as $field => $copy) {
            if (($fields[$field] ?? '') !== ($copy ?? '')) {
                throw new InvalidArgumentException("Gaps Only must preserve {$field} apart from the exported room-count correction.");
            }
        }
        if (array_column($sections, 'id') !== array_keys($existing)) {
            throw new InvalidArgumentException('Gaps Only must retain every existing section in its original relative order.');
        }
        $added = [];
        foreach ($sections as $section) {
            $id = $section['id'] ?? null;
            if ($id === null) {
                $photoId = $section['asset_id'];
                if ($section['kind'] !== 'image_text' || isset($added[$photoId]) ||
                    !in_array($photoId, $snapshot['new_room_photo_ids'], true) ||
                    trim((string)$section['heading']) === '' || trim((string)$section['body']) === '') {
                    throw new InvalidArgumentException('Add one headed image-and-text section for each missing playlist room, using its exported Photo Library ID.');
                }
                $added[$photoId] = true;
                continue;
            }
            foreach (['kind', 'heading_level'] as $key) {
                if (($section[$key] ?? null) !== ($existing[$id][$key] ?? null)) {
                    throw new InvalidArgumentException("Gaps Only must preserve section #{$id}'s {$key}.");
                }
            }
            foreach ($expected['sections_by_id'][$id] as $key => $copy) {
                if (($section[$key] ?? '') !== ($copy ?? '')) {
                    throw new InvalidArgumentException("Gaps Only must preserve section #{$id}'s {$key} apart from the exported room-count correction.");
                }
            }
        }
        if (array_diff($snapshot['new_room_photo_ids'], array_keys($added))) {
            throw new InvalidArgumentException('The Gaps Only response is missing a new playlist room.');
        }
    }
}
