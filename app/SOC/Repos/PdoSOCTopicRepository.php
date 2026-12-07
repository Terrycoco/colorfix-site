<?php
declare(strict_types=1);

namespace App\SOC\Repos;

use App\SOC\Contracts\SOCTopicRepositoryInterface;
use PDO;

final class PdoSOCTopicRepository implements SOCTopicRepositoryInterface
{
    public function __construct(private PDO $pdo) {}

    public function listAll(): array
    {
        return $this->pdo->query('SELECT id, title FROM soc_topics ORDER BY title, id')->fetchAll(PDO::FETCH_ASSOC);
    }

    public function find(int $id): ?array
    {
        $stmt = $this->pdo->prepare('SELECT id, title FROM soc_topics WHERE id = :id');
        $stmt->execute(['id' => $id]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        return $row === false ? null : $row;
    }

    public function create(string $title): int
    {
        $stmt = $this->pdo->prepare('INSERT INTO soc_topics (title) VALUES (:title)');
        $stmt->execute(['title' => $title]);
        return (int)$this->pdo->lastInsertId();
    }

    public function rename(int $id, string $title): void
    {
        $stmt = $this->pdo->prepare('UPDATE soc_topics SET title = :title WHERE id = :id');
        $stmt->execute(['id' => $id, 'title' => $title]);
    }

    public function delete(int $id): void
    {
        $stmt = $this->pdo->prepare('DELETE FROM soc_topics WHERE id = :id');
        $stmt->execute(['id' => $id]);
    }
}
