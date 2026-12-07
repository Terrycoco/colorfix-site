<?php
declare(strict_types=1);

namespace App\MARK\Services;

use InvalidArgumentException;

/** Optional production selections carried alongside MARK copy. */
final class MarkProductionSelection
{
    public static function paletteId(array $photo, array $slide): int
    {
        return (int)(($photo['palette_id'] ?? 0) ?: ($slide['saved_palette_id'] ?? 0));
    }

    public static function hexes(array $values): array
    {
        return array_values(array_unique(array_filter(array_map(
            static fn($value) => is_string($value) ? strtoupper(ltrim(trim($value), '#')) : '',
            $values
        ), static fn(string $hex) => preg_match('/^[0-9A-F]{6}$/D', $hex))));
    }

    public static function swatches(mixed $selection, array $available): array
    {
        if (!is_array($selection) || !array_is_list($selection) || count($selection) < 1 || count($selection) > 4) {
            throw new InvalidArgumentException('Select one to four palette swatches in display order.');
        }
        $selected = self::hexes($selection);
        if (count($selected) !== count($selection) || array_diff($selected, $available)) {
            throw new InvalidArgumentException('Each swatch must be distinct and belong to the associated saved palette.');
        }
        return $selected;
    }

    public static function thumbnail(mixed $selection, array $photoIds): array
    {
        $photoId = filter_var($selection['photo_library_id'] ?? null, FILTER_VALIDATE_INT);
        $headline = $selection['headline'] ?? null;
        if (!$photoId || !in_array($photoId, $photoIds, true) || !is_string($headline)
            || trim($headline) === '' || mb_strlen(trim($headline)) > 120) {
            throw new InvalidArgumentException('Select a playlist photograph and a thumbnail headline of 1 to 120 characters.');
        }
        return ['photo_library_id' => $photoId, 'headline' => trim($headline)];
    }

    public static function validateAnalysis(array $analysis, MarkSourceCollector $sources): array
    {
        $source = null;
        foreach ($analysis['assets'] as $index => $asset) {
            if (!is_array($asset) || (!array_key_exists('palette_hexes', $asset) && !array_key_exists('thumbnail', $asset))) continue;
            $source ??= $sources->collect(
                match ($analysis['source_mode']) {
                    'both' => 'article_and_playlist', 'article' => 'article_only', default => 'playlist_only',
                },
                (int)($analysis['article_id'] ?? 0),
                (int)($analysis['playlist_id'] ?? 0)
            );
            $slides = array_column($source['playlist']['slides'] ?? [], null, 'playlist_item_id');
            if (array_key_exists('palette_hexes', $asset)) {
                $slide = $slides[$asset['source_item_id'] ?? 0] ?? [];
                $photoId = (int)($asset['photo_library_id'] ?? 0);
                $photo = array_column($source['photos'], null, 'photo_library_id')[$photoId] ?? [];
                $playlistPhoto = ($asset['source_type'] ?? '') === 'playlist_item';
                if (($asset['destination'] ?? '') !== 'pinterest' || ($asset['dest_type'] ?? '') !== 'idea_palette'
                    || !$photo || ($playlistPhoto && (int)($slide['photo_library_id'] ?? 0) !== $photoId)) {
                    throw new InvalidArgumentException('Palette swatches require a matching source photograph on a palette Pin.');
                }
                $saved = array_column($source['palettes'], 'data', 'palette_id')[self::paletteId($photo, $slide)] ?? [];
                $analysis['assets'][$index]['palette_hexes'] = self::swatches(
                    $asset['palette_hexes'], self::hexes(array_column($saved['members'] ?? [], 'color_hex6'))
                );
            }
            if (array_key_exists('thumbnail', $asset)) {
                if (($asset['destination'] ?? '') !== 'youtube' || ($asset['dest_type'] ?? '') !== 'video') {
                    throw new InvalidArgumentException('Thumbnail selections are supported on YouTube videos.');
                }
                $analysis['assets'][$index]['thumbnail'] = self::thumbnail(
                    $asset['thumbnail'], array_map('intval', array_column($slides, 'photo_library_id'))
                );
            }
        }
        return $analysis;
    }
}
