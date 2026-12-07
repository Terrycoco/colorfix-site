<?php
declare(strict_types=1);

use App\MARK\Services\MarkProductionSelection;
use App\MARK\Services\MarkSourceCollector;

if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require_once __DIR__ . '/../autoload.php';

$palette = ['members' => array_map(static fn($hex) => ['color_hex6' => $hex],
    ['111111', '222222', '333333', '444444', '555555', '666666'])];
$sources = new MarkSourceCollector(
    static fn($id) => ['id' => $id, 'sections' => [['asset_id' => 768]]],
    static fn($id) => ['playlist_id' => $id, 'slides' => [
        ['playlist_id' => $id, 'playlist_item_id' => 598, 'photo_library_id' => 768, 'saved_palette_id' => null],
    ]],
    static fn($id) => ['photo_library_id' => $id, 'photo_description' => 'A room', 'palette_id' => 167],
    static fn($id) => $palette
);
$analysis = ['source_mode' => 'both', 'playlist_id' => 63, 'article_id' => 9, 'assets' => [
    ['destination' => 'pinterest', 'dest_type' => 'idea_palette', 'source_type' => 'playlist_item',
        'source_item_id' => 598, 'photo_library_id' => 768, 'palette_hexes' => ['#666666', '444444', '111111'],
        'copy' => ['title' => 'Saved room title']],
    ['destination' => 'youtube', 'dest_type' => 'video', 'thumbnail' => ['photo_library_id' => 768, 'headline' => 'Bedroom Colors'],
        'copy' => ['title' => 'Saved video title']],
]];
$validated = MarkProductionSelection::validateAnalysis($analysis, $sources);
if ($validated['assets'][0]['palette_hexes'] !== ['666666', '444444', '111111']
    || $validated['assets'][1]['thumbnail'] !== $analysis['assets'][1]['thumbnail']
    || array_column($analysis['assets'], 'copy') !== array_column($validated['assets'], 'copy')
    || $palette['members'][0]['color_hex6'] !== '111111') {
    throw new RuntimeException('Production selections must keep their own order and preserve source palette and marketing copy.');
}
$reject = static function (array $input) use ($sources): void {
    try { MarkProductionSelection::validateAnalysis($input, $sources); } catch (InvalidArgumentException) { return; }
    throw new RuntimeException('Invalid production selection accepted.');
};
$bad = $analysis;
$bad['assets'][0]['palette_hexes'] = ['FF0000'];
$reject($bad);
$bad['assets'][0]['palette_hexes'] = ['666666', '#666666'];
$reject($bad);
$bad = $analysis;
$bad['assets'][1]['thumbnail']['photo_library_id'] = 999;
$reject($bad);
echo "PASS MARK production selection validation and preservation\n";
