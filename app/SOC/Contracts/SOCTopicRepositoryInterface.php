<?php
declare(strict_types=1);

namespace App\SOC\Contracts;

interface SOCTopicRepositoryInterface
{
    public function listAll(): array;
    public function find(int $id): ?array;
    public function create(string $title): int;
    public function rename(int $id, string $title): void;
    public function delete(int $id): void;
}
