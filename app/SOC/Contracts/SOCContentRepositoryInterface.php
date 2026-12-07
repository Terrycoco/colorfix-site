<?php
declare(strict_types=1);

namespace App\SOC\Contracts;

interface SOCContentRepositoryInterface
{
    public function listByTopic(int $topicId): array;
    public function find(int $id): ?array;
    public function create(int $topicId, ?string $content, int $sortOrder = 0): int;
    public function update(int $id, ?string $content): void;
    public function setSortOrder(int $id, int $sortOrder): void;
    public function delete(int $id): void;
}
