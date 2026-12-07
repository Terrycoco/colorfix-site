<?php
declare(strict_types=1);

namespace App\SOC\Repos;

use App\SOC\Contracts\SOCContentRepositoryInterface;
use PDO;

final class PdoSOCContentRepository implements SOCContentRepositoryInterface
{
    public function __construct(private PDO $pdo) {}

    public function listByTopic(int $topicId): array
    {
        $stmt = $this->pdo->prepare('SELECT id, topic_id, content, sort_order, created_at, updated_at FROM soc_content WHERE topic_id = :topic_id ORDER BY sort_order, id');
        $stmt->execute(['topic_id' => $topicId]);
        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    }

    public function find(int $id): ?array
    {
        $stmt = $this->pdo->prepare('SELECT id, topic_id, content, sort_order, created_at, updated_at FROM soc_content WHERE id = :id');
        $stmt->execute(['id' => $id]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        return $row === false ? null : $row;
    }

    public function create(int $topicId, ?string $content, int $sortOrder = 0): int
    {
        $stmt = $this->pdo->prepare('INSERT INTO soc_content (topic_id, content, sort_order) VALUES (:topic_id, :content, :sort_order)');
        $stmt->execute(['topic_id' => $topicId, 'content' => $content, 'sort_order' => $sortOrder]);
        return (int)$this->pdo->lastInsertId();
    }

    public function update(int $id, ?string $content): void
    {
        $stmt = $this->pdo->prepare('UPDATE soc_content SET content = :content WHERE id = :id');
        $stmt->execute(['id' => $id, 'content' => $content]);
    }

    public function setSortOrder(int $id, int $sortOrder): void
    {
        $stmt = $this->pdo->prepare('UPDATE soc_content SET sort_order = :sort_order WHERE id = :id');
        $stmt->execute(['id' => $id, 'sort_order' => $sortOrder]);
    }

    public function delete(int $id): void
    {
        $stmt = $this->pdo->prepare('DELETE FROM soc_content WHERE id = :id');
        $stmt->execute(['id' => $id]);
    }
}
