<?php
declare(strict_types=1);

namespace App\PUB\Services;

use App\MARK\Services\MarkProductionSelection;
use App\PALETTES\Services\PaletteService;
use App\PHOTOS\Services\PhotoCropService;
use App\PHOTOS\Services\PhotoDeliveryService;
use App\PHOTOS\Services\PhotoMarketingSourceService;
use App\PHOTOS\Services\PhotoReplacementService;
use App\PLAYLISTS\Services\PlaylistMarketingSourceService;
use PDO;
use RuntimeException;

final class PubProductionChoices
{
    public function __construct(private PDO $pdo, private string $root) {}

    public function savedSwatches(int $playlistId, int $photoId, int $slideId = 0): array
    {
        $photo = (new PhotoMarketingSourceService($this->pdo))->get($photoId) ?? [];
        if (empty($photo['palette_id'])) {
            foreach ($this->slides($playlistId) as $slide) {
                if ((int)($slide['photo_library_id'] ?? 0) !== $photoId ||
                    ($slideId && (int)$slide['playlist_item_id'] !== $slideId)) continue;
                $paletteId = MarkProductionSelection::paletteId($photo, $slide);
                if ($paletteId) break;
            }
        } else {
            $paletteId = (int)$photo['palette_id'];
        }
        return ($paletteId ?? 0) > 0
            ? MarkProductionSelection::hexes(array_column((new PaletteService($this->pdo))->getSwatches($paletteId), 'hex'))
            : [];
    }

    public function thumbnailOptions(int $playlistId): array
    {
        $photos = [];
        foreach ($this->slides($playlistId) as $slide) {
            $id = (int)($slide['photo_library_id'] ?? 0);
            if ($id > 0 && !isset($photos[$id])) {
                $photos[$id] = ['photo_library_id' => $id, 'title' => trim((string)($slide['title'] ?? '')) ?: "Photo #{$id}"];
            }
        }
        return array_values($photos);
    }

    public function thumbnail(int $playlistId, mixed $selection, array $cover): array
    {
        $choice = MarkProductionSelection::thumbnail($selection, array_column($this->thumbnailOptions($playlistId), 'photo_library_id'));
        $photo = (new PhotoMarketingSourceService($this->pdo))->get($choice['photo_library_id']);
        $relative = (string)($photo['rel_path'] ?? '');
        $file = (new PhotoReplacementService($this->pdo, $this->root))->localPath($relative);
        if (!$file || !is_readable($file)) throw new RuntimeException('The selected thumbnail photograph is unavailable.');
        return $choice + ['title' => $choice['headline'], 'file_path' => $file, 'image_url' => '/' . ltrim($relative, '/'),
            ...array_intersect_key($cover, ['text_color' => true])];
    }

    /** Resolve saved playlist crops at render time, with the same delivery as the player. */
    public function videoSlidesWithPlaylistCrops(array $slides): array
    {
        $crops = PhotoCropService::fromPdo($this->pdo);
        foreach ($slides as &$slide) {
            $photo = $slide['photo'] ?? [];
            $id = (int)($photo['photo_library_id'] ?? 0);
            if ($id <= 0) continue;
            $size = @getimagesize($photo['file_path']);
            if (!$size || !$crops->getPlaylistCrop($id, $size[0], $size[1])) continue;
            $slide['photo']['image_url'] = PhotoDeliveryService::url($id, $photo['image_url'], 1920, 'playlist')
                ?? PhotoDeliveryService::thumbnailUrl($id, 1920, 'playlist') . '&fit=inside';
        }
        unset($slide);
        return $slides;
    }

    public static function paletteIngredients(array $hexes): array
    {
        return array_map(static fn(string $hex) => ['color_hex6' => $hex], $hexes);
    }

    private function slides(int $playlistId): array
    {
        return (new PlaylistMarketingSourceService($this->pdo))->get($playlistId)['slides'] ?? [];
    }
}
