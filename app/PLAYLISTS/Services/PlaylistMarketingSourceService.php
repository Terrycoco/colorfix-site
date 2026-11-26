<?php
declare(strict_types=1);

namespace App\PLAYLISTS\Services;

use App\PLAYLISTS\Managers\PlaylistManager;
use App\PLAYLISTS\Repos\PdoPlaylistItemPaletteRepository;
use PDO;
use RuntimeException;

/** Read-only, export-facing playlist contract for MARK. */
final class PlaylistMarketingSourceService
{
    public function __construct(private PDO $pdo) {}

    public function get(int $playlistId): ?array
    {
        $source = (new PlaylistManager($this->pdo))->getAdminPlaylist($playlistId);
        if ($source === null) return null;
        $paletteItems = new PdoPlaylistItemPaletteRepository($this->pdo);
        $slides = [];
        foreach ($source['items'] as $row) {
            $id = (int) ($row['playlist_item_id'] ?? 0);
            if ($id <= 0) throw new RuntimeException('PLAYLISTS returned an item without an ID.');
            $context = $paletteItems->getContext($id);
            if ($context === null || (int) $context['playlist_id'] !== $playlistId) {
                throw new RuntimeException("PLAYLISTS palette context mismatch for item {$id}.");
            }
            // saved_palette_id is a real palette; saved_palette_set_id is NOT.
            $row['saved_palette_id'] = $context['saved_palette_id'];
            $slides[] = $row;
        }
        return [
            'playlist_id' => $playlistId,
            'metadata' => $source['playlist'],
            'slides' => $slides,
        ];
    }
}
