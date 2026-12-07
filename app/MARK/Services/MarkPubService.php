<?php
declare(strict_types=1);

namespace App\MARK\Services;

use App\MARK\Repos\PdoMarkAnalysisRepository;
use App\MARK\Repos\PdoMarkMatrixRepository;
use InvalidArgumentException;

/**
 * MARK's public, read-only handoff to PUB.
 *
 * Exposes approved/saved recommendations, identifiers and marketing copy only.
 * No photo/PALETTE fetching, image paths, creation or publication happens here.
 * PUB owns the Morning Market, Sous Chef, CHEF and approval workflow.
 */
final class MarkPubService
{
    public static function fromPdo(\PDO $pdo): self
    {
        return new self(new PdoMarkAnalysisRepository($pdo), new PdoMarkMatrixRepository($pdo));
    }

    public function __construct(
        private PdoMarkAnalysisRepository $analyses,
        private PdoMarkMatrixRepository $matrix
    ) {}

    /**
     * Discover saved analyses for the requested playlist. Empty array means use legacy Analyze.
     * A playlist may have multiple saved analyses; caller must select an exact identity.
     * @return list<array{analysis_type:string,source_mode:string,article_id:int,playlist_id:int}>
     */
    public function listAvailableForPlaylist(int $playlistId): array
    {
        return $this->analyses->listForPlaylist($playlistId);
    }

    /**
     * Return saved MARK assets for an exact selection, or null if not found.
     * This does NOT mean the assets have been published or independently approved.
     * Explicit Save in MARK is the existing editorial acceptance point.
     *
     * @return array{identity:array<string,int|string>,assets:list<array<string,mixed>>,revision:string}|null
     */
    public function getSavedRecommendations(
        string $analysisType,
        string $sourceMode,
        int $articleId,
        int $playlistId,
        bool $lock = false
    ): ?array {
        [$analysisType, $sourceMode, $articleId, $playlistId] =
            self::identity($analysisType, $sourceMode, $articleId, $playlistId);
        $saved = $this->analyses->find($analysisType, $sourceMode, $articleId, $playlistId, $lock);
        if ($saved === null) return null;
        if (!isset($saved['assets']) || !is_array($saved['assets']) || !array_is_list($saved['assets'])) {
            throw new InvalidArgumentException('Saved MARK analysis has no valid assets list.');
        }
        return [
            'identity' => [
                'analysis_type' => $analysisType, 'source_mode' => $sourceMode,
                'article_id' => $articleId, 'playlist_id' => $playlistId,
            ],
            'assets' => $saved['assets'],
            'revision' => MarkGapsOnly::revision($saved),
        ];
    }

    /**
     * Translate saved MARK recommendations into neutral, non-publishing requests.
     * PUB passes actual photo orientations when known; MARK never queries PHOTOS.
     * Photo candidates are IDs, never complete photo packages.
     *
     * $photoOrientations: photo_library_id => 'landscape'|'portrait'|'square'|'unknown'.
     * Empty map is allowed for other recipes; artwork returns a review warning if
     * the selected pair cannot be validated without PHOTOS information.
     *
     * @param array<int,string> $photoOrientations
     * @return array{orders:list<array<string,mixed>>,review:list<array<string,mixed>>,revision:?string}
     */
    public function prepareOrders(
        string $analysisType,
        string $sourceMode,
        int $articleId,
        int $playlistId,
        array $photoOrientations = []
    ): array {
        $saved = $this->getSavedRecommendations($analysisType, $sourceMode, $articleId, $playlistId);
        if ($saved === null) return ['orders' => [], 'review' => [], 'revision' => null];
        $articleId = (int)$saved['identity']['article_id'];
        $playlistId = (int)$saved['identity']['playlist_id'];
        $orders = [];
        $review = [];
        foreach ($saved['assets'] as $index => $asset) {
            if (!is_array($asset)) {
                $review[] = ['asset_index' => $index, 'reason' => 'Invalid saved MARK asset.'];
                continue;
            }
            $destination = (string)($asset['destination'] ?? '');
            $destType = (string)($asset['dest_type'] ?? '');
            $rule = $this->matrix->getByCombination($sourceMode, $destination, $destType);
            if ($rule === null || !$rule['is_active']) {
                $review[] = ['asset_index' => $index,
                    'reason' => "Unsupported or inactive matrix entry: {$destination}.{$destType}."];
                continue;
            }
            if (!is_array($asset['copy'] ?? null)) {
                $review[] = ['asset_index' => $index, 'reason' => 'Missing saved copy.'];
                continue;
            }
            $order = [
                'mark_asset_index' => $index,
                'analysis_type' => $analysisType,
                'source_mode' => $sourceMode,
                'article_id' => $articleId,
                'playlist_id' => $playlistId,
                'destination' => $destination,
                'dest_type' => $destType,
                'source_type' => (string)($asset['source_type'] ?? ''),
                'source_id' => self::positiveId($asset['source_id'] ?? null),
                'source_item_id' => self::positiveId($asset['source_item_id'] ?? null),
                'photo_library_id' => self::positiveId($asset['photo_library_id'] ?? null),
                'link_target' => $asset['link_target'] ?? null,
                'copy' => $asset['copy'],
                ...array_intersect_key($asset, array_flip(['palette_hexes', 'thumbnail'])),
            ];
            if ($destination === 'pinterest' && $destType === 'artwork') {
                $candidates = $asset['photo_library_ids'] ?? $asset['candidate_photo_ids'] ?? null;
                if (!is_array($candidates)) {
                    $review[] = ['asset_index' => $index,
                        'reason' => 'Artwork requires ordered candidate photo IDs (at least two).'];
                    continue;
                }
                $pair = self::selectArtworkPair($candidates, $photoOrientations);
                if (isset($pair['reason'])) {
                    $review[] = ['asset_index' => $index, 'reason' => $pair['reason']];
                    continue;
                }
                $order['photo_library_ids'] = $pair['photo_library_ids'];
                $order['layout_mode'] = $pair['layout_mode'];
            }
            $orders[] = $order;
        }
        return ['orders' => $orders, 'review' => $review, 'revision' => $saved['revision']];
    }

    /**
     * Keep MARK's nominated order. Prefer two photos of matching orientation;
     * never substitute an unrelated photo. Returns review reason if impossible.
     * @param list<mixed> $candidateIds
     * @param array<int,string> $orientations
     * @return array{photo_library_ids:list<int>,layout_mode:string}|array{reason:string}
     */
    public static function selectArtworkPair(array $candidateIds, array $orientations): array
    {
        $ids = [];
        foreach ($candidateIds as $value) {
            $id = self::positiveId($value);
            if ($id !== null && !in_array($id, $ids, true)) $ids[] = $id;
        }
        if (count($ids) < 2) return ['reason' => 'Artwork requires two distinct photo IDs.'];
        foreach ($ids as $i => $first) {
            $orientation = $orientations[$first] ?? 'unknown';
            if (!in_array($orientation, ['landscape', 'portrait'], true)) continue;
            foreach (array_slice($ids, $i + 1) as $second) {
                if (($orientations[$second] ?? 'unknown') === $orientation) {
                    return [
                        'photo_library_ids' => [$first, $second],
                        'layout_mode' => $orientation === 'landscape' ? 'stacked' : 'side_by_side',
                    ];
                }
            }
        }
        return ['reason' => 'No orientation-matched artwork pair among nominated photos; review selection or photo dimensions.'];
    }

    /** @return array{string,string,int,int} */
    private static function identity(string $type, string $mode, int $article, int $playlist): array
    {
        if (!preg_match('/^[a-z][a-z0-9_]{0,99}$/D', $type)) {
            throw new InvalidArgumentException('Invalid analysis type.');
        }
        if (!in_array($mode, ['article', 'playlist', 'both'], true)) {
            throw new InvalidArgumentException('Invalid source mode.');
        }
        if ($mode !== 'playlist' && $article <= 0) throw new InvalidArgumentException('Article ID required.');
        if ($mode !== 'article' && $playlist <= 0) throw new InvalidArgumentException('Playlist ID required.');
        return [$type, $mode, $mode === 'playlist' ? 0 : $article, $mode === 'article' ? 0 : $playlist];
    }

    private static function positiveId(mixed $value): ?int
    {
        if (!is_int($value) && !is_string($value)) return null;
        $id = filter_var($value, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
        return $id === false ? null : (int)$id;
    }
}
