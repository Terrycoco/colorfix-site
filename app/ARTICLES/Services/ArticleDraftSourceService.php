<?php
declare(strict_types=1);

namespace App\ARTICLES\Services;

use App\ARTWORK\Services\ArtworkService;
use App\PALETTES\Managers\SavedPaletteManager;
use App\PALETTES\Services\PaletteService;
use App\PHOTOS\Repos\PdoPhotoLibraryRepository;
use App\PHOTOS\Services\PhotoEditorialService;
use App\PLAYLISTS\Managers\PlaylistManager;
use DomainException;
use InvalidArgumentException;
use OutOfBoundsException;
use PDO;

/**
 * ARTICLES coordinator for a read-only, admin-only playlist draft snapshot.
 * Calls the documented departmental reader windows; no publication, persistence
 * or HTTP work happens here. Photo Library's supported bulk reader is used to
 * avoid one query per slide.
 */
final class ArticleDraftSourceService
{
    public function __construct(private PDO $pdo) {}

    /** @return array<string,mixed> */
    public function fromPlaylist(int $playlistId): array
    {
        if ($playlistId <= 0) {
            throw new InvalidArgumentException('A positive playlist_id is required.');
        }
        $source = (new PlaylistManager($this->pdo))->getAdminPlaylist($playlistId);
        if (!is_array($source)) {
            throw new OutOfBoundsException('Playlist not found.');
        }
        $playlist = $source['playlist'] ?? [];
        $items = $source['items'] ?? [];
        if (!is_array($playlist) || !is_array($items)) {
            throw new DomainException('The playlist has no usable source data.');
        }
        $title = trim((string)($playlist['title'] ?? ''));
        if ($title === '') {
            throw new DomainException('The playlist has no title.');
        }
        $editorialType = strtolower(trim((string)($playlist['editorial_type'] ?? '')));
        if ($editorialType === '') $editorialType = 'unclassified';

        // Only material intended for analysis is composed. Source rows retain
        // playlist order; the ArticleDraftService performs the final stable sort.
        $slides = [];
        $photoIds = [];
        foreach ($items as $item) {
            if (!is_array($item)) continue;
            if (strtolower(trim((string)($item['analyzer_role'] ?? ''))) === 'ignore') continue;
            if (strtolower(trim((string)($item['item_type'] ?? ''))) === 'brand-bumper') continue;
            $slides[] = $item;
            $photoId = (int)($item['photo_library_id'] ?? 0);
            if ($photoId > 0) $photoIds[] = $photoId;
        }
        $photoIds = array_values(array_unique($photoIds));
        $photoRepo = new PdoPhotoLibraryRepository($this->pdo);
        $photos = $photoRepo->findManyByIds($photoIds);
        $editorial = (new PhotoEditorialService($this->pdo))->getMany($photoIds);

        foreach ($slides as &$slide) {
            $photoId = (int)($slide['photo_library_id'] ?? 0);
            if ($photoId <= 0) continue;
            if (!isset($photos[$photoId])) {
                throw new DomainException('Playlist references a missing Photo Library photo: ' . $photoId);
            }
            $slide['photo'] = array_merge($photos[$photoId], $editorial[$photoId] ?? []);
        }
        unset($slide);

        $ingredients = [
            'playlist_id' => $playlistId,
            'playlist_title' => $title,
            'editorial_type' => $editorialType,
            'slides' => $slides,
        ];
        if ($editorialType === 'artwork') {
            $ingredients += $this->artworkIngredients($slides, $photos, $photoRepo);
        }
        return $ingredients;
    }

    /** @param array<int,array<string,mixed>> $slides @param array<int,array<string,mixed>> $photos */
    private function artworkIngredients(array $slides, array $photos, PdoPhotoLibraryRepository $photoRepo): array
    {
        // Read the explicit PHOTOS source_type and inspiration_photo_id links;
        // never guess a painting from the title, tags, or palette colors.
        $candidates = [];
        foreach ($slides as $slide) {
            $id = (int)($slide['photo_library_id'] ?? 0);
            if ($id < 1 || !isset($photos[$id])) continue;
            $photo = $photos[$id];
            $artPhotoId = strtolower((string)($photo['source_type'] ?? '')) === 'art'
                ? $id : (int)($photo['inspiration_photo_id'] ?? 0);
            if ($artPhotoId > 0) $candidates[$artPhotoId] = true;
        }
        if (count($candidates) !== 1) {
            throw new DomainException(count($candidates) === 0
                ? 'This artwork playlist has no explicitly linked inspiration painting.'
                : 'This playlist references more than one inspiration painting.');
        }
        $artPhotoId = (int)array_key_first($candidates);
        $art = (new ArtworkService($this->pdo))->findByPhotoId($artPhotoId);
        if (!$art) {
            throw new DomainException('The inspiration painting has no ARTWORK metadata.');
        }
        $artPhoto = $photos[$artPhotoId] ?? $photoRepo->findById($artPhotoId);
        if (!$artPhoto) {
            throw new DomainException('Inspiration photograph is missing.');
        }
        $paletteId = (int)($artPhoto['palette_id'] ?? 0);
        if ($paletteId <= 0) {
            throw new DomainException('The inspiration painting has no saved palette attached.');
        }
        $saved = (new SavedPaletteManager($this->pdo))->get($paletteId);
        if (!is_array($saved) || !is_array($saved['palette'] ?? null)) {
            throw new DomainException('The inspiration painting points to a missing saved palette.');
        }
        $swatches = (new PaletteService($this->pdo))->getSwatches($paletteId);
        if (!$swatches) {
            throw new DomainException('The inspiration palette has no displayable colors.');
        }
        $palette = $saved['palette'];
        $art['title'] = trim((string)($art['display_title'] ?? $art['official_title'] ?? $artPhoto['title'] ?? ''));
        $art['photo_library_id'] = $artPhotoId;
        return [
            'artwork' => $art,
            'palette' => [
                'palette_id' => $paletteId,
                'name' => (string)(($palette['display_title'] ?? '') ?: ($palette['nickname'] ?? '')),
                'notes' => $palette['notes'] ?? null,
                'members' => $swatches,
            ],
        ];
    }
}
