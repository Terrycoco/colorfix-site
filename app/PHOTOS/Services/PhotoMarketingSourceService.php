<?php
declare(strict_types=1);

namespace App\PHOTOS\Services;

use App\PHOTOS\Repos\PdoPhotoLibraryRepository;
use PDO;

/** Read-only photo metadata and its photo-owned editorial description. */
final class PhotoMarketingSourceService
{
    public function __construct(private PDO $pdo) {}

    public function get(int $photoLibraryId): ?array
    {
        $photo = (new PdoPhotoLibraryRepository($this->pdo))->findById($photoLibraryId);
        if ($photo === null) return null;
        $editorial = (new PhotoEditorialService($this->pdo))->get($photoLibraryId);
        return [
            ...$photo,
            'photo_description' => $editorial['photo_description'] ?? null,
            'design_notes' => $editorial['design_notes'] ?? null,
        ];
    }
}
