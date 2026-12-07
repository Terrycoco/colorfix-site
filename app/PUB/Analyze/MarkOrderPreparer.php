<?php
declare(strict_types=1);

namespace App\PUB\Analyze;

use App\ARTICLES\Services\ArticleSeoService;
use App\MARK\Services\MarkPubService;
use App\MARK\Services\MarkProductionSelection;
use App\PALETTES\Services\PaletteService;
use App\PHOTOS\Services\PhotoReplacementService;
use App\PLAYLISTS\Managers\PlaylistManager;
use App\PUB\Repos\PdoPubAssetRepository;
use App\PUB\Services\PubProductionChoices;
use App\REX\Services\RexPublicUrlService;
use PDO;
use RuntimeException;
use Throwable;

/** Turn approved MARK decisions into existing production boxes. */
final class MarkOrderPreparer
{
    public function __construct(private PDO $pdo, private string $root) {}

    public static function assetType(string $destination, string $recipe): ?string
    {
        return match ("{$destination}.{$recipe}") {
            'pinterest.single' => 'pin_idea',
            'pinterest.idea_palette' => 'pin_idea_palette',
            'youtube.video' => 'youtube_video',
            default => null,
        };
    }

    public function prepare(int $playlistId, array $identity, array $source, callable $video): array
    {
        $type = (string)($identity['analysis_type'] ?? '');
        $mode = (string)($identity['source_mode'] ?? '');
        $articleId = (int)($identity['article_id'] ?? 0);
        $mark = MarkPubService::fromPdo($this->pdo);
        $identity = ['analysis_type' => $type, 'source_mode' => $mode, 'article_id' => $articleId, 'playlist_id' => $playlistId];
        if (!in_array($identity, $mark->listAvailableForPlaylist($playlistId), true)) {
            throw new RuntimeException('Select a saved MARK analysis for this playlist.');
        }
        if ($articleId && (new PlaylistManager($this->pdo))->sourcePlaylistForArticle($articleId) !== $playlistId) {
            throw new RuntimeException('The article and playlist selected by MARK are no longer linked.');
        }
        $prepared = $mark->prepareOrders($type, $mode, $articleId, $playlistId);
        $items = array_column($source['items'], null, 'playlist_item_id');
        $repo = new PdoPubAssetRepository($this->pdo);
        $rex = new RexPublicUrlService($this->pdo);
        $photoFiles = new PhotoReplacementService($this->pdo, $this->root);
        $paletteService = new PaletteService($this->pdo);
        $choices = new PubProductionChoices($this->pdo, $this->root);
        $boxes = $results = $failed = $skipped = [];
        foreach ($prepared['review'] as $review) {
            $failed[] = ['error' => $review['reason'], 'mark_asset_index' => $review['asset_index']];
        }
        $seo = null;
        $seen = [];
        $videoProposal = null;
        foreach ($prepared['orders'] as $order) {
            $index = $order['mark_asset_index'];
            try {
                if ($order['destination'] === 'google' && $order['dest_type'] === 'article_seo') {
                    if ($seo !== null || $articleId <= 0 || $order['source_type'] !== 'article' || $order['source_id'] !== $articleId) {
                        throw new RuntimeException('The Google recommendation must target the linked article once.');
                    }
                    $seo = ['mark_asset_index' => $index, 'article_id' => $articleId,
                        'seo_title' => (string)($order['copy']['seo_title'] ?? ''),
                        'description' => (string)($order['copy']['meta_description'] ?? '')];
                    continue;
                }
                $assetType = self::assetType($order['destination'], $order['dest_type']);
                if (!$assetType) throw new RuntimeException('This MARK recipe has no registered PUB creator.');
                $isVideo = $assetType === 'youtube_video';
                if ($order['source_id'] !== $playlistId ||
                    $order['source_type'] !== ($isVideo ? 'playlist' : 'playlist_item')) {
                    throw new RuntimeException('The approved MARK source no longer matches this playlist.');
                }
                $photoId = $isVideo ? null : $order['photo_library_id'];
                $item = $isVideo ? [] : ($items[$order['source_item_id']] ?? []);
                $photo = $item['photo'] ?? [];
                $file = $isVideo ? null : $photoFiles->localPath((string)($photo['rel_path'] ?? ''));
                $key = MarkMediaIdentity::key($playlistId, $assetType, $photoId);
                if (isset($seen[$key])) throw new RuntimeException('This MARK set repeats the same media deliverable.');
                $seen[$key] = true;
                $existing = $repo->findMarkMedia($playlistId, $assetType, $photoId, $key, $file);
                $existingIngredients = json_decode((string)($existing['ingredients'] ?? ''), true);
                $existingOrder = $existingIngredients['mark_order'] ?? null;
                $otherAnalysis = $existingOrder && !MarkMediaIdentity::sameAnalysis($existingOrder, $identity);
                if ($existing && (!$repo::canReplaceMarkMedia($existing) || $otherAnalysis)) {
                    $reason = match (true) {
                        !empty($existing['ambiguous']) => 'Earlier shipped work has no retained photo identity. Review it before creating another version.',
                        (bool)$otherAnalysis => 'This asset belongs to another saved MARK analysis.',
                        default => 'This asset has shipped or is being dispatched and cannot be replaced.',
                    };
                    $skipped[] = ['mark_asset_index' => $index, 'reason' => $reason, 'pub_asset_id' => (int)$existing['pub_asset_id']];
                    $results[] = ['mark_asset_index' => $index, 'status' => 'existing', 'pub_asset_id' => (int)$existing['pub_asset_id']];
                    continue;
                }
                $target = $order['link_target'];
                $pingback = self::destination($rex, $target, $articleId, $playlistId);
                $title = (string)($order['copy']['title'] ?? '');
                $description = (string)($order['copy']['description'] ?? '');
                if (trim($title) === '' || trim($description) === '') {
                    throw new RuntimeException('MARK must supply a title and description.');
                }
                if ($isVideo) {
                    $videoProposal ??= $video();
                    $ingredients = $videoProposal['ingredients'] ?? [];
                    if (!$ingredients) throw new RuntimeException('The playlist did not pass YouTube technical analysis.');
                    if (!empty($existingIngredients['music'])) $ingredients['music'] = $existingIngredients['music'];
                    if (array_key_exists('thumbnail', $order)) {
                        $ingredients['thumbnail'] = $choices->thumbnail($playlistId, $order['thumbnail'], $ingredients['cover']);
                    }
                } else {
                    if (!$photoId || (int)($item['photo_library_id'] ?? 0) !== $photoId || !$file || !is_readable($file)) {
                        throw new RuntimeException('The MARK-selected slide or Photo Library image is unavailable.');
                    }
                    $ingredients = ['source' => ['photo_library_id' => $photoId, 'file_path' => $file], 'search_title' => $title];
                    if ($assetType === 'pin_idea_palette') {
                        $available = $choices->savedSwatches($playlistId, $photoId, $order['source_item_id'] ?? 0);
                        $colors = array_key_exists('palette_hexes', $order)
                            ? PubProductionChoices::paletteIngredients(MarkProductionSelection::swatches($order['palette_hexes'], $available))
                            : ($available ? PubProductionChoices::paletteIngredients(array_slice($available, 0, 4))
                                : $this->paletteColors($photoId, $photo, $source['linked_pvs'], $paletteService));
                        if (!$colors) throw new RuntimeException('No usable colors are available for the selected photo.');
                        $ingredients['palette_colors'] = $colors;
                    }
                }
                $ingredients['mark_order'] = $identity + [
                    'index' => $index, 'source_item_id' => $order['source_item_id'], 'revision' => $prepared['revision'],
                ];
                $replacementId = (int)($existing['pub_asset_id'] ?? 0);
                if ($replacementId > 0) $ingredients['mark_order']['replacement_asset_id'] = $replacementId;
                $boxes[] = [
                    'asset_type' => $assetType, 'channel' => $order['destination'],
                    'source_type' => 'playlist', 'source_id' => $playlistId, 'sort_order' => $index + 1,
                    'search_title' => $title, 'description' => $description, 'pingback' => $pingback,
                    'ingredients' => $ingredients,
                    ...($isVideo ? ['estimated_duration_ms' => $videoProposal['estimated_duration_ms'] ?? null] : []),
                ];
                $results[] = ['mark_asset_index' => $index, 'status' => $replacementId ? 'existing' : 'ready',
                    'asset_type' => $assetType, ...($replacementId ? ['pub_asset_id' => $replacementId] : [])];
            } catch (Throwable $e) {
                $failed[] = ['mark_asset_index' => $index, 'error' => $e->getMessage()];
            }
        }
        return compact('boxes', 'results', 'failed', 'skipped', 'seo');
    }

    public function applySeo(?array $seo): ?array
    {
        if ($seo === null) return null;
        return ['mark_asset_index' => $seo['mark_asset_index']] + (new ArticleSeoService($this->pdo))
            ->apply($seo['article_id'], $seo['seo_title'], $seo['description']);
    }

    public static function destination(RexPublicUrlService $rex, mixed $target, int $articleId, int $playlistId): string
    {
        $type = $target['type'] ?? '';
        $id = (int)($target['id'] ?? 0);
        if ($id <= 0 || !(($type === 'article' && $id === $articleId) || ($type === 'playlist' && $id === $playlistId))) {
            throw new RuntimeException('MARK must select the current article or playlist as the destination.');
        }
        return $rex->getPublicUrl($type, $id) ?? throw new RuntimeException('The approved destination has no permanent REX URL.');
    }

    private function paletteColors(int $photoId, array $photo, array $viewers, PaletteService $palettes): array
    {
        foreach ($viewers as $viewer) {
            foreach ($viewer['photo_palettes'] ?? [] as $candidate) {
                if ((int)$candidate['photo_library_id'] === $photoId && !empty($candidate['hex6s'])) {
                    $found = self::formatColors($candidate['hex6s']);
                    if ($found) return $found;
                }
            }
        }
        $id = (int)($photo['palette_id'] ?? 0);
        return $id > 0 ? self::formatColors(array_column($palettes->getSwatches($id), 'hex')) : [];
    }

    private static function formatColors(array $hexes): array
    {
        $colors = [];
        foreach ($hexes as $hex) {
            $value = strtoupper(ltrim(trim((string)$hex), '#'));
            if (preg_match('/^[0-9A-F]{6}$/D', $value)) $colors[] = ['color_hex6' => $value];
            if (count($colors) === 4) break;
        }
        return $colors;
    }
}
