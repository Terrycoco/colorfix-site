<?php
declare(strict_types=1);

namespace App\PUB\Analyze;

/** Stable identity across Analyze runs, metadata edits and playlist reordering. */
final class MarkMediaIdentity
{
    public static function sameAnalysis(array $left, array $right): bool
    {
        return ($left['analysis_type'] ?? null) === $right['analysis_type']
            && ($left['source_mode'] ?? null) === $right['source_mode']
            && (int)($left['article_id'] ?? 0) === (int)$right['article_id']
            && (int)($left['playlist_id'] ?? 0) === (int)$right['playlist_id'];
    }

    public static function key(int $playlistId, string $assetType, ?int $photoId): string
    {
        return hash('sha256', "playlist:{$playlistId}:{$assetType}:" . ($photoId ?? 0));
    }
}
