<?php
declare(strict_types=1);

namespace App\MARK\Repos;

use InvalidArgumentException;
use JsonException;
use PDO;
use RuntimeException;

/**
 * Read-only access to MARK's source/channel/recipe assembly rules.
 *
 * The repository does not choose a recipe, assemble prompts, or publish copy.
 * JSON configuration columns are decoded into PHP arrays before being returned.
 */
final class PdoMarkMatrixRepository
{
    private const COLUMNS = 'id, source_mode, destination, dest_type, required_inputs, fields, prompt_keys, instructions, is_active, created_at, updated_at';

    public function __construct(private PDO $pdo)
    {
    }

    /** @return array<string, mixed>|null */
    public function getByCombination(string $sourceMode, string $destination, string $destType): ?array
    {
        $stmt = $this->pdo->prepare(
            'SELECT ' . self::COLUMNS . ' FROM mark_matrix
             WHERE source_mode = :source_mode AND destination = :destination AND dest_type = :dest_type
             LIMIT 1'
        );
        $stmt->execute([
            'source_mode' => self::requireValue($sourceMode, 'source mode'),
            'destination' => self::requireValue($destination, 'destination'),
            'dest_type' => self::requireValue($destType, 'destination type'),
        ]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        return $row === false ? null : self::normalize($row);
    }

    /**
     * All active rules for a selected source mode; includes all destinations/recipes.
     *
     * @return list<array<string, mixed>>
     */
    public function listBySource(string $sourceMode): array
    {
        $stmt = $this->pdo->prepare(
            'SELECT ' . self::COLUMNS . ' FROM mark_matrix
             WHERE source_mode = :source_mode AND is_active = 1
             ORDER BY destination ASC, dest_type ASC, id ASC'
        );
        $stmt->execute(['source_mode' => self::requireValue($sourceMode, 'source mode')]);
        return array_map([self::class, 'normalize'], $stmt->fetchAll(PDO::FETCH_ASSOC));
    }

    /** @return list<array<string, mixed>> */
    public function listActive(): array
    {
        $stmt = $this->pdo->query(
            'SELECT ' . self::COLUMNS . ' FROM mark_matrix
             WHERE is_active = 1
             ORDER BY source_mode ASC, destination ASC, dest_type ASC, id ASC'
        );
        return array_map([self::class, 'normalize'], $stmt->fetchAll(PDO::FETCH_ASSOC));
    }

    private static function requireValue(string $value, string $label): string
    {
        $value = trim($value);
        if ($value === '') {
            throw new InvalidArgumentException("MARK {$label} must not be empty.");
        }
        return $value;
    }

    /** @param array<string, mixed> $row
     *  @return array<string, mixed>
     */
    private static function normalize(array $row): array
    {
        foreach (['required_inputs', 'fields', 'prompt_keys'] as $column) {
            try {
                $decoded = json_decode((string) $row[$column], true, 512, JSON_THROW_ON_ERROR);
            } catch (JsonException $e) {
                throw new RuntimeException("Invalid JSON in mark_matrix.{$column} (row {$row['id']}).", 0, $e);
            }
            if (!is_array($decoded)) {
                throw new RuntimeException("Expected JSON array/object in mark_matrix.{$column} (row {$row['id']}).");
            }
            $row[$column] = $decoded;
        }
        $row['id'] = (int) $row['id'];
        $row['is_active'] = (bool) $row['is_active'];
        return $row;
    }
}
