<?php
declare(strict_types=1);

use App\PUB\Analyze\MarkMediaIdentity;
use App\PUB\Repos\PdoPubAssetRepository;

if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require_once __DIR__ . '/../autoload.php';

$pdo = new PDO('sqlite::memory:', null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
$pdo->exec("CREATE TABLE pub_assets (pub_asset_id INTEGER PRIMARY KEY, pub_run_id INTEGER, source_type TEXT, source_id INTEGER, asset_type TEXT, pipeline_stage TEXT, mark_media_key TEXT UNIQUE, pingback TEXT, dispatched_at TEXT, shipping_receipt TEXT);
CREATE TABLE pub_asset_orders (pub_asset_id INTEGER PRIMARY KEY, ingredients TEXT);
INSERT INTO pub_assets (pub_asset_id,source_type,source_id,asset_type,pipeline_stage,mark_media_key) VALUES (1,'playlist',63,'pin_idea','created',NULL), (2,'playlist',63,'pin_idea_palette','shipped',NULL);
INSERT INTO pub_asset_orders VALUES (1,'{\"source\":{\"photo_library_id\":765}}');");
$assets = new PdoPubAssetRepository($pdo);
$check = static function (bool $ok, string $message): void {
    if (!$ok) throw new RuntimeException($message);
};
$key = MarkMediaIdentity::key(63, 'pin_idea', 765);
$shippedKey = MarkMediaIdentity::key(63, 'pin_idea_palette', 764);
$check((int)$assets->findMarkMedia(63, 'pin_idea', 765, $key)['pub_asset_id'] === 1, 'Find matching in-house legacy pin.');
$check($assets->findMarkMedia(63, 'pin_idea', 766, MarkMediaIdentity::key(63, 'pin_idea', 766)) === null, 'Keep a different photo eligible.');
$check($assets->findMarkMedia(63, 'pin_idea_palette', 764, $shippedKey)['ambiguous'] === true, 'Flag an earlier shipment with no retained subject.');
$pdo->prepare('UPDATE pub_assets SET mark_media_key = ? WHERE pub_asset_id = 2')->execute([$shippedKey]);
$check((int)$assets->findMarkMedia(63, 'pin_idea_palette', 764, $shippedKey)['pub_asset_id'] === 2, 'Find the exact shipment after its ingredients are gone.');
$check($assets->findMarkMedia(63, 'pin_idea_palette', 767, MarkMediaIdentity::key(63, 'pin_idea_palette', 767)) === null, 'A known shipment does not block a different photo.');
$check($assets::canReplaceMarkMedia($assets->findMarkMedia(63, 'pin_idea', 765, $key)), 'Unpublished matches are replaceable.');
$pdo->exec("UPDATE pub_assets SET pipeline_stage='error', shipping_receipt='{}' WHERE pub_asset_id=1");
$check(!$assets::canReplaceMarkMedia($assets->findMarkMedia(63, 'pin_idea', 765, $key)), 'A shipping receipt blocks replacement even in an error stage.');
$check(!$assets::canReplaceMarkMedia($assets->findMarkMedia(63, 'pin_idea_palette', 764, $shippedKey)), 'An exact shipped match stays blocked.');
echo "PASS MARK PUB duplicate lookup for in-house, shipped, and distinct photos\n";

$pdo->exec("ALTER TABLE pub_assets ADD COLUMN file_path TEXT;
ALTER TABLE pub_assets ADD COLUMN thumbnail_file_path TEXT;");
$scope = ['analysis_type' => 'artwork', 'source_mode' => 'both', 'article_id' => 9, 'playlist_id' => 63];
$insertAsset = $pdo->prepare("INSERT INTO pub_assets
    (pub_asset_id, pub_run_id, source_type, source_id, asset_type, pipeline_stage, shipping_receipt)
    VALUES (?, ?, 'playlist', 63, 'pin_idea', ?, ?)");
$insertOrder = $pdo->prepare('INSERT INTO pub_asset_orders VALUES (?, ?)');
foreach ([
    [330, 132, 764, 'queued', null, $scope],
    [331, 132, 767, 'packed', null, $scope],
    [332, 132, 765, 'shipping', null, $scope],
    [333, 132, 768, 'error', '{}', $scope],
    [334, 132, 766, 'created', null, ['analysis_type' => 'other'] + $scope],
    [335, 138, 769, 'created', null, $scope],
    [336, 132, 770, 'created', null, null],
    [337, 132, 771, 'created', null, $scope],
    [338, 137, 771, 'created', null, $scope],
] as [$id, $run, $photo, $stage, $receipt, $mark]) {
    $insertAsset->execute([$id, $run, $stage, $receipt]);
    $insertOrder->execute([$id, json_encode(['source' => ['photo_library_id' => $photo], 'mark_order' => $mark])]);
}
$pdo->beginTransaction();
$canonical = MarkMediaIdentity::key(63, 'pin_idea', 771);
$pdo->prepare('UPDATE pub_assets SET mark_media_key = ? WHERE pub_asset_id = 338')->execute([$canonical]);
$current = [MarkMediaIdentity::key(63, 'pin_idea', 767) => true, $canonical => true];
$check(array_map('intval', array_column($assets->removeSupersededMarkAssets($scope, $current, 137), 'pub_asset_id')) === [330, 337],
    'Remove obsolete assets and earlier duplicates of media created in this run.');
$check($assets->removeSupersededMarkAssets($scope, $current, 137) === [], 'Cleanup can be repeated.');
$pdo->commit();
$check(!$pdo->query('SELECT 1 FROM pub_asset_orders WHERE pub_asset_id = 330')->fetchColumn(), 'Remove the obsolete order.');
$check((int)$pdo->query('SELECT COUNT(*) FROM pub_assets WHERE pub_asset_id BETWEEN 331 AND 336')->fetchColumn() === 6,
    'Preserve current, shipping, shipped, newer, and unrelated assets.');
echo "PASS scoped MARK cleanup and retry\n";
