<?php
declare(strict_types=1);

namespace App\MARK\Repos;

use InvalidArgumentException;
use PDO;

/**
 * Persistence for MARK's editable prompt components.
 *
 * Owns only mark_prompts. Prompt selection and assembly rules belong to MARK's
 * service layer; this repository does not assume which analysis types exist.
 */
final class PdoMarkPromptRepository
{
    private const COLUMNS = 'id, prompt_key, title, prompt_text, sort_order, updated_at';

    public function __construct(private PDO $pdo)
    {
    }

    /** @return array<int, array<string, mixed>> */
    public function listAll(): array
    {
        $stmt = $this->pdo->query(
            'SELECT ' . self::COLUMNS . ' FROM mark_prompts ORDER BY sort_order ASC, id ASC'
        );
        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    }

    /** @return array<string, mixed>|null */
    public function findByKey(string $key): ?array
    {
        $stmt = $this->pdo->prepare(
            'SELECT ' . self::COLUMNS . ' FROM mark_prompts WHERE prompt_key = :prompt_key LIMIT 1'
        );
        $stmt->execute(['prompt_key' => $this->requireKey($key)]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        return $row === false ? null : $row;
    }

    /**
     * Get requested prompt components in the same order as $keys.
     * Missing components raise an error rather than silently producing an incomplete AI prompt.
     *
     * @param list<string> $keys
     * @return list<array<string, mixed>>
     */
    public function findRequiredByKeys(array $keys): array
    {
        if ($keys === []) {
            return [];
        }

        $keys = array_values(array_unique(array_map($this->requireKey(...), $keys)));
        $placeholders = implode(', ', array_fill(0, count($keys), '?'));
        $stmt = $this->pdo->prepare(
            'SELECT ' . self::COLUMNS . " FROM mark_prompts WHERE prompt_key IN ($placeholders)"
        );
        $stmt->execute($keys);

        $byKey = [];
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $byKey[$row['prompt_key']] = $row;
        }

        $ordered = [];
        foreach ($keys as $key) {
            if (!isset($byKey[$key])) {
                throw new \RuntimeException("MARK prompt component not found: {$key}");
            }
            $ordered[] = $byKey[$key];
        }
        return $ordered;
    }

    /**
     * Replace the editable instructions of an existing component.
     * Does not create prompts or change their identity/order.
     */
    public function updateText(string $key, string $text): void
    {
        $key = $this->requireKey($key);
        if (trim($text) === '') {
            throw new InvalidArgumentException('Prompt text must not be empty.');
        }
        $stmt = $this->pdo->prepare(
            'UPDATE mark_prompts SET prompt_text = :prompt_text WHERE prompt_key = :prompt_key'
        );
        $stmt->execute(['prompt_text' => $text, 'prompt_key' => $key]);

        // rowCount() is not reliable for existence when the supplied text is unchanged.
        if ($this->findByKey($key) === null) {
            throw new \RuntimeException("MARK prompt component not found: {$key}");
        }
    }

    private function requireKey(string $key): string
    {
        $key = trim($key);
        if ($key === '' || strlen($key) > 100) {
            throw new InvalidArgumentException('Prompt key must contain 1 to 100 characters.');
        }
        return $key;
    }
}
