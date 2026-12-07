<?php
declare(strict_types=1);

namespace App\Repos;

use PDO;

final class PdoFrontPageBuildContentRepository
{
    public function __construct(
        private PDO $pdo
    ) {}

    /**
     * @return array<string,string>
     */
    public function getActiveMap(string $buildKey): array
    {
        $stmt = $this->pdo->prepare(
            'SELECT content_key, content_value
               FROM front_page_build_content
              WHERE build_key = :build_key
                AND is_active = 1
              ORDER BY content_key'
        );
        $stmt->execute(['build_key' => $buildKey]);

        $map = [];
        while ($row = $stmt->fetch(PDO::FETCH_ASSOC)) {
            $key = trim((string)($row['content_key'] ?? ''));
            if ($key === '') {
                continue;
            }
            $map[$key] = (string)($row['content_value'] ?? '');
        }

        return $map;
    }

    /** @param list<string> $order */
    public function saveTileOrder(array $order): void
    {
        $stmt = $this->pdo->prepare(
            "INSERT INTO front_page_build_content (build_key, content_key, content_value, is_active)
             VALUES ('public_home', 'tile_order', :content_value, 1)
             ON DUPLICATE KEY UPDATE content_value = VALUES(content_value), is_active = 1"
        );
        $stmt->execute(['content_value' => json_encode($order, JSON_THROW_ON_ERROR)]);
    }
}
