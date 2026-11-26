<?php
declare(strict_types=1);

namespace App\MARK\Repos;

use InvalidArgumentException;
use PDO;
use RuntimeException;

/** MARK-owned, editable common homeowner beliefs (not design facts). */
final class PdoMarkBeliefRepository
{
    public function __construct(private PDO $pdo) {}

    /** @return list<array<string,mixed>> */
    public function listAll(): array
    {
        $rows = $this->pdo->query(
            'SELECT id, belief, is_active FROM mark_beliefs ORDER BY id ASC'
        )->fetchAll(PDO::FETCH_ASSOC);
        return array_map([self::class, 'normalize'], $rows);
    }

    /** @return list<array<string,mixed>> */
    public function listActive(): array
    {
        $rows = $this->pdo->query(
            'SELECT id, belief, is_active FROM mark_beliefs WHERE is_active = 1 ORDER BY id ASC'
        )->fetchAll(PDO::FETCH_ASSOC);
        return array_map([self::class, 'normalize'], $rows);
    }

    /** @return array<string,mixed>|null */
    public function find(int $id): ?array
    {
        if ($id < 1) throw new InvalidArgumentException('Invalid belief ID.');
        $stmt = $this->pdo->prepare('SELECT id, belief, is_active FROM mark_beliefs WHERE id = ? LIMIT 1');
        $stmt->execute([$id]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        return $row === false ? null : self::normalize($row);
    }

    /** @param array<string,mixed> $input
     *  @return array<string,mixed> */
    public function save(array $input): array
    {
        $id = null;
        if (isset($input['id']) && $input['id'] !== '') {
            $id = filter_var($input['id'], FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
            if ($id === false) throw new InvalidArgumentException('Invalid belief ID.');
            if ($this->find((int) $id) === null) throw new InvalidArgumentException('Belief not found.');
        }
        $belief = $input['belief'] ?? null;
        if (!is_string($belief)) throw new InvalidArgumentException('Belief text is required.');
        $belief = trim($belief);
        if ($belief === '' || ($count = preg_match_all('/./us', $belief)) === false || $count > 255) {
            throw new InvalidArgumentException('Belief must be between 1 and 255 characters.');
        }
        $active = $input['is_active'] ?? true;
        if (!in_array($active, [true, false, 0, 1, '0', '1'], true)) {
            throw new InvalidArgumentException('Active must be true or false.');
        }
        $active = (int) (bool) $active;
        if ($id === null) {
            $stmt = $this->pdo->prepare('INSERT INTO mark_beliefs (belief, is_active) VALUES (?, ?)');
            $stmt->execute([$belief, $active]);
            $id = (int) $this->pdo->lastInsertId();
        } else {
            $stmt = $this->pdo->prepare('UPDATE mark_beliefs SET belief = ?, is_active = ? WHERE id = ?');
            $stmt->execute([$belief, $active, (int) $id]);
        }
        return $this->find((int) $id) ?? throw new RuntimeException('Unable to reload saved belief.');
    }

    public function delete(int $id): bool
    {
        if ($id < 1) throw new InvalidArgumentException('Invalid belief ID.');
        $stmt = $this->pdo->prepare('DELETE FROM mark_beliefs WHERE id = ?');
        $stmt->execute([$id]);
        return $stmt->rowCount() > 0;
    }

    /** @param array<string,mixed> $row
     *  @return array<string,mixed> */
    private static function normalize(array $row): array
    {
        return [
            'id' => (int) $row['id'],
            'belief' => (string) $row['belief'],
            'is_active' => (bool) $row['is_active'],
        ];
    }
}
