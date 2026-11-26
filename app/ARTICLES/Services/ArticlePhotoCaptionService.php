<?php
declare(strict_types=1);

namespace App\ARTICLES\Services;

use App\PHOTOS\Services\PhotoEditorialService;
use App\PHOTOS\Repos\PdoPhotoLibraryRepository;
use PDO;

/** Read current PHOTOS-owned captions for article sections; never persist duplicate caption text. */
final class ArticlePhotoCaptionService
{
    public function __construct(private PDO $pdo) {}

    public function hydrateSections(array $sections): array
    {
        $ids = [];
        foreach ($sections as $section) {
            if (is_array($section) && (int)($section['asset_id'] ?? 0) > 0) {
                $ids[] = (int)$section['asset_id'];
            }
        }
        $ids = array_values(array_unique($ids));
        if ($ids === []) return $sections;

        $editorial = (new PhotoEditorialService($this->pdo))->getMany($ids);
        $photos = (new PdoPhotoLibraryRepository($this->pdo))->findManyByIds($ids);
        $fallback = [];
        foreach ($photos as $key => $photo) {
            if (!is_array($photo)) continue;
            $id = (int)($photo['photo_library_id'] ?? (is_numeric($key) ? $key : 0));
            if ($id > 0) $fallback[$id] = (string)($photo['alt_text'] ?? '');
        }
        foreach ($sections as &$section) {
            if (!is_array($section)) continue;
            $id = (int)($section['asset_id'] ?? 0);
            if ($id <= 0) continue;
            $description = trim((string)($editorial[$id]['photo_description'] ?? ''));
            $section['caption'] = $description !== '' ? $description : ($fallback[$id] ?? '');
        }
        unset($section);
        return $sections;
    }
}
