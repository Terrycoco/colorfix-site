<?php
declare(strict_types=1);

namespace App\MARK\Services;

use DomainException;
use InvalidArgumentException;

/** Applies a partial proposal to the exact saved MARK copy supplied for review. */
final class MarkGapsOnly
{
    public const MODE = 'gaps_only';

    public static function revision(?array $saved): string
    {
        return hash('sha256', json_encode($saved, JSON_THROW_ON_ERROR));
    }

    public static function prepareExport(array $prompt, array $source, ?array $saved): array
    {
        $existing = [];
        foreach ($saved['assets'] ?? [] as $index => $asset) {
            if (in_array($asset['destination'], $prompt['channels'], true)) {
                $existing[] = ['existing_asset_index' => $index, 'asset' => $asset];
            }
        }
        $source['mark_gaps'] = ['revision' => self::revision($saved), 'existing_assets' => $existing];
        $prompt['export_mode'] = self::MODE;
        $prompt['prompt'] .= <<<'MARK'

## Gaps Only assignment

Preserve the saved MARK copy in source.json under source.mark_gaps. This section limits the response contract above to additions only.
Return the same source identity, with top-level export_mode set to "gaps_only" and gaps_revision copied from source.mark_gaps.revision.
For an existing asset, return only its existing_asset_index and a copy object containing just the missing fields you filled. A field is missing if it is absent, null, a blank string, or an empty list. Omit all populated fields and all unchanged assets.
Use the normal asset format only for genuinely missing deliverables. Do not create duplicates or replacements for existing deliverables. If there are no gaps, return an empty assets array.
MARK;
        return [$prompt, $source];
    }

    public static function apply(?array $saved, array $proposal, array $activeRules): array
    {
        $revision = $proposal['gaps_revision'] ?? null;
        if (!is_string($revision) || !hash_equals(self::revision($saved), $revision)) {
            throw new DomainException('Saved MARK copy has changed or the Gaps Only revision is missing. Export a fresh Gaps Only package.');
        }
        $identity = array_intersect_key($proposal, array_flip(['source_mode', 'article_id', 'playlist_id']));
        $assets = $saved['assets'] ?? [];
        $existingCount = count($assets);
        $recipes = [];
        foreach ($activeRules as $rule) {
            $recipes[$rule['destination']][$rule['dest_type']] = $rule['fields'];
        }
        $seen = [];
        foreach ($proposal['assets'] as $asset) {
            if (!is_array($asset) || empty($asset['copy']) || !is_array($asset['copy']) || array_is_list($asset['copy'])) {
                throw new InvalidArgumentException('Each Gaps Only asset needs a copy object with the fields to fill.');
            }
            foreach ($asset['copy'] as $value) {
                if (self::missing($value)) throw new InvalidArgumentException('Omit empty values from Gaps Only proposals.');
            }
            if (array_key_exists('existing_asset_index', $asset)) {
                $index = $asset['existing_asset_index'];
                if (!is_int($index) || $index < 0 || $index >= $existingCount || isset($seen[$index]) || count($asset) !== 2) {
                    throw new InvalidArgumentException('Identify each saved asset once, using only existing_asset_index and copy.');
                }
                self::checkCopyFields($recipes, $assets[$index], $asset['copy']);
                foreach ($asset['copy'] as $field => $value) {
                    if (!self::missing($assets[$index]['copy'][$field] ?? null)) {
                        throw new InvalidArgumentException("Gaps Only cannot replace saved copy in asset #{$index} ({$field}).");
                    }
                    $assets[$index]['copy'][$field] = $value;
                }
                $seen[$index] = true;
            } else {
                self::checkCopyFields($recipes, $asset, $asset['copy']);
                self::requireNewAsset($assets, $asset);
                $assets[] = $asset;
            }
        }
        if (count($assets) > 300) throw new InvalidArgumentException('MARK supports at most 300 assets per analysis.');
        return array_replace($identity, $saved ?? [], ['assets' => $assets]);
    }

    private static function missing(mixed $value): bool
    {
        return $value === null || (is_string($value) && trim($value) === '') || $value === [];
    }

    private static function checkCopyFields(array $recipes, array $asset, array $copy): void
    {
        $channel = $asset['destination'] ?? null;
        $type = $asset['dest_type'] ?? null;
        if (!is_string($channel) || !is_string($type) || !isset($recipes[$channel][$type])) {
            throw new InvalidArgumentException('Gaps Only copy needs an active destination and recipe for the selected source.');
        }
        if (array_diff_key($copy, $recipes[$channel][$type])) {
            throw new InvalidArgumentException("Gaps Only copy contains fields that are unavailable for {$channel} {$type}.");
        }
    }

    private static function requireNewAsset(array $assets, array $candidate): void
    {
        $channel = $candidate['destination'];
        $type = $candidate['dest_type'];
        foreach ($assets as $asset) {
            if ($asset['destination'] !== $channel || $asset['dest_type'] !== $type) continue;
            if ($channel !== 'pinterest' || self::samePinTarget($asset, $candidate)) {
                throw new InvalidArgumentException('Gaps Only cannot add a replacement for an existing deliverable. Use its existing_asset_index.');
            }
        }
    }

    private static function samePinTarget(array $left, array $right): bool
    {
        foreach (['source_item_id', 'photo_library_id'] as $key) {
            if (!empty($left[$key]) && !empty($right[$key])) return (int)$left[$key] === (int)$right[$key];
        }
        if (!empty($left['source_id']) && !empty($right['source_id']) &&
            ($left['source_type'] ?? '') === ($right['source_type'] ?? '')) {
            return (int)$left['source_id'] === (int)$right['source_id'];
        }
        // Without comparable identifiers, another Pin could replace existing work.
        return true;
    }
}
