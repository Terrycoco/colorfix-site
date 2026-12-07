<?php
declare(strict_types=1);
namespace App\MARK\Repos;

use InvalidArgumentException;
use PDO;

/** One reviewed AI recommendation set per selected content source, owned by MARK. */
final class PdoMarkAnalysisRepository
{
    public function __construct(private PDO $pdo) {}

    public function find(string $type, string $mode, int $articleId, int $playlistId, bool $lock = false): ?array
    {
        $forUpdate = $lock && $this->pdo->getAttribute(PDO::ATTR_DRIVER_NAME) === 'mysql' ? ' FOR UPDATE' : '';
        $stmt = $this->pdo->prepare('SELECT analysis_json FROM mark_analysis_saved WHERE analysis_type = ? AND source_mode = ? AND article_id = ? AND playlist_id = ? LIMIT 1' . $forUpdate);
        $stmt->execute([$type, $mode, $articleId, $playlistId]);
        $json = $stmt->fetchColumn();
        return $json === false ? null : json_decode($json, true, 512, JSON_THROW_ON_ERROR);
    }

    /**
     * Discover saved analyses containing a playlist without exposing MARK tables.
     * A playlist can be present in a playlist-only or combined article/playlist analysis.
     * Returns identities only; callers select one explicitly before retrieving assets.
     *
     * @return list<array{analysis_type:string,source_mode:string,article_id:int,playlist_id:int}>
     */
    public function listForPlaylist(int $playlistId): array
    {
        if ($playlistId <= 0) throw new InvalidArgumentException('Valid playlist ID required.');
        $stmt = $this->pdo->prepare(
            "SELECT analysis_type, source_mode, article_id, playlist_id
               FROM mark_analysis_saved
              WHERE playlist_id = ? AND source_mode IN ('playlist', 'both')
              ORDER BY updated_at DESC, analysis_type ASC, source_mode ASC"
        );
        $stmt->execute([$playlistId]);
        return array_map(static fn(array $row): array => [
            'analysis_type' => (string)$row['analysis_type'],
            'source_mode' => (string)$row['source_mode'],
            'article_id' => (int)$row['article_id'],
            'playlist_id' => (int)$row['playlist_id'],
        ], $stmt->fetchAll(PDO::FETCH_ASSOC));
    }

    public function save(string $type, string $mode, int $articleId, int $playlistId, array $analysis, bool $insertOnly = false): void
    {
        if (!isset($analysis['assets']) || !is_array($analysis['assets']) || count($analysis['assets']) > 300) {
            throw new InvalidArgumentException('Invalid assets array (maximum 300).');
        }
        foreach ($analysis['assets'] as $asset) {
            if (!is_array($asset) || !in_array($asset['destination'] ?? null, ['google', 'pinterest', 'youtube'], true)
                || !is_string($asset['dest_type'] ?? null) || !is_array($asset['copy'] ?? null)) {
                throw new InvalidArgumentException('Invalid marketing asset.');
            }
        }
        $upsert = $insertOnly ? '' : ' ON DUPLICATE KEY UPDATE analysis_json = VALUES(analysis_json), updated_at = CURRENT_TIMESTAMP';
        $stmt = $this->pdo->prepare('INSERT INTO mark_analysis_saved (analysis_type, source_mode, article_id, playlist_id, analysis_json)
            VALUES (?, ?, ?, ?, ?)' . $upsert);
        $stmt->execute([$type, $mode, $articleId, $playlistId, json_encode($analysis, JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE | JSON_THROW_ON_ERROR)]);
    }
}
