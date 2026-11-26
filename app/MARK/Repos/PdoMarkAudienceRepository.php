<?php
declare(strict_types=1);

namespace App\MARK\Repos;

use InvalidArgumentException;
use PDO;
use RuntimeException;

/** MARK-owned audience definitions; independent of publication channels. */
final class PdoMarkAudienceRepository
{
    private const COLUMNS = 'id, name, profile, search_trigger, motivation, typical_searches, attention_hooks, next_need, colorfix_opportunity, is_active, created_at, updated_at';
    private const TEXT_FIELDS = [
        'profile', 'search_trigger', 'motivation', 'typical_searches',
        'attention_hooks', 'next_need', 'colorfix_opportunity',
    ];

    public function __construct(private PDO $pdo) {}

    /** @return list<array<string, mixed>> */
    public function listAll(): array
    {
        $rows = $this->pdo->query(
            'SELECT ' . self::COLUMNS . ' FROM mark_audiences ORDER BY name ASC, id ASC'
        )->fetchAll(PDO::FETCH_ASSOC);
        return array_map([self::class, 'normalize'], $rows);
    }

    /** @return array<string, mixed>|null */
    public function find(int $id): ?array
    {
        if ($id < 1) throw new InvalidArgumentException('Invalid audience id.');
        $stmt = $this->pdo->prepare(
            'SELECT ' . self::COLUMNS . ' FROM mark_audiences WHERE id = ? LIMIT 1'
        );
        $stmt->execute([$id]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        return $row === false ? null : self::normalize($row);
    }

    /**
     * Create an audience when id is omitted; otherwise update an existing record.
     * Returns the complete saved record for the AdminLayout detail drawer.
     *
     * @param array<string, mixed> $input
     * @return array<string, mixed>
     */
    public function save(array $input): array
    {
        $id = null;
        if (array_key_exists('id', $input) && $input['id'] !== null && $input['id'] !== '') {
            $id = filter_var($input['id'], FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
            if ($id === false) throw new InvalidArgumentException('Invalid audience id.');
            if ($this->find($id) === null) throw new InvalidArgumentException('Audience does not exist.');
        }

        $name = $input['name'] ?? null;
        if (!is_string($name)) throw new InvalidArgumentException('Audience name is required.');
        $name = trim($name);
        if ($name === '' || strlen($name) > 100) {
            throw new InvalidArgumentException('Audience name must contain 1 to 100 bytes.');
        }

        $data = ['name' => $name];
        foreach (self::TEXT_FIELDS as $field) {
            $value = $input[$field] ?? null;
            if ($value !== null && !is_string($value)) {
                throw new InvalidArgumentException("{$field} must be text.");
            }
            $data[$field] = $value === null ? null : trim($value);
        }
        if ($data['profile'] === null || $data['profile'] === '') {
            throw new InvalidArgumentException('Audience profile is required.');
        }

        $active = $input['is_active'] ?? 1;
        if (!in_array($active, [0, 1, '0', '1', true, false], true)) {
            throw new InvalidArgumentException('is_active must be 0 or 1.');
        }
        $data['is_active'] = (int) (bool) $active;

        if ($id === null) {
            $stmt = $this->pdo->prepare(
                'INSERT INTO mark_audiences
                 (name, profile, search_trigger, motivation, typical_searches, attention_hooks, next_need, colorfix_opportunity, is_active)
                 VALUES (:name, :profile, :search_trigger, :motivation, :typical_searches, :attention_hooks, :next_need, :colorfix_opportunity, :is_active)'
            );
            $stmt->execute($data);
            $id = (int) $this->pdo->lastInsertId();
        } else {
            $data['id'] = $id;
            $stmt = $this->pdo->prepare(
                'UPDATE mark_audiences SET
                    name = :name, profile = :profile, search_trigger = :search_trigger,
                    motivation = :motivation, typical_searches = :typical_searches,
                    attention_hooks = :attention_hooks, next_need = :next_need,
                    colorfix_opportunity = :colorfix_opportunity, is_active = :is_active
                 WHERE id = :id'
            );
            $stmt->execute($data);
        }
        return $this->find($id) ?? throw new RuntimeException('Could not load saved audience.');
    }

    /** Delete one audience; return false when no row matched. */
    public function delete(int $id): bool
    {
        if ($id < 1) throw new InvalidArgumentException('Invalid audience id.');
        $stmt = $this->pdo->prepare('DELETE FROM mark_audiences WHERE id = ?');
        $stmt->execute([$id]);
        return $stmt->rowCount() > 0;
    }

    /** @param array<string, mixed> $row */
    private static function normalize(array $row): array
    {
        $row['id'] = (int) $row['id'];
        $row['is_active'] = (bool) $row['is_active'];
        return $row;
    }
}
