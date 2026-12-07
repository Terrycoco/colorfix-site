<?php
declare(strict_types=1);

require_once __DIR__ . '/../autoload.php';

use App\MARK\Services\MarkGapsOnly;
use App\MARK\Services\MarkPackageBuilder;

if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }

function expect(bool $test, string $label): void
{
    if (!$test) throw new RuntimeException($label);
}

$identity = ['source_mode' => 'both', 'article_id' => 9, 'playlist_id' => 63];
$existing = [
    'destination' => 'google', 'dest_type' => 'article_metadata',
    'copy' => ['seo_title' => 'Approved title', 'meta_description' => ' ', 'notes' => ['Keep this note']],
    'link_target' => ['type' => 'article', 'id' => 9],
];
$pin = [
    'destination' => 'pinterest', 'dest_type' => 'artwork', 'source_item_id' => 120,
    'copy' => ['title' => 'Approved Pin'],
];
$saved = $identity + ['assets' => [$existing, $pin]];
$rules = [
    ['destination' => 'google', 'dest_type' => 'article_metadata', 'fields' => ['seo_title' => true, 'meta_description' => true, 'notes' => false]],
    ['destination' => 'pinterest', 'dest_type' => 'artwork', 'fields' => ['title' => true]],
    ['destination' => 'youtube', 'dest_type' => 'video_metadata', 'fields' => ['title' => true]],
];
$video = ['destination' => 'youtube', 'dest_type' => 'video_metadata', 'copy' => ['title' => 'Suggested video title']];
$proposal = $identity + [
    'gaps_revision' => MarkGapsOnly::revision($saved),
    'assets' => [
        ['existing_asset_index' => 0, 'copy' => ['meta_description' => 'Fill the empty description']],
        $video,
    ],
];
$merged = MarkGapsOnly::apply($saved, $proposal, $rules);
expect($merged['assets'][0] === array_replace($existing, ['copy' => array_replace($existing['copy'], [
    'meta_description' => 'Fill the empty description',
])]), 'Fill missing copy while preserving existing data.');
expect($merged['assets'][1] === $pin && $merged['assets'][2] === $video, 'Keep omitted asset and append the new deliverable.');
expect($saved['assets'][0]['copy']['meta_description'] === ' ', 'Preview leaves its input untouched.');
expect(MarkGapsOnly::apply(null, [...$proposal, 'gaps_revision' => MarkGapsOnly::revision(null), 'assets' => [$video]], $rules)
    === ($identity + ['assets' => [$video]]), 'A missing analysis accepts new deliverables.');
expect(MarkGapsOnly::apply($saved, [...$proposal, 'assets' => []], $rules) === $saved, 'Empty import is a no-op.');

$bad = [
    ['existing_asset_index' => 0, 'copy' => ['seo_title' => 'Replacement']],
    ['existing_asset_index' => 0, 'copy' => ['notes' => ['Override']]],
    ['existing_asset_index' => 0, 'copy' => ['invalid_field' => 'Not defined']],
    ['existing_asset_index' => 0, 'copy' => ['meta_description' => 'Proposed'], 'link_target' => null],
    ['existing_asset_index' => 2, 'copy' => ['meta_description' => 'Unknown']],
    $existing,
    [...$pin, 'copy' => ['title' => 'Replacement Pin']],
    [...$video, 'dest_type' => 'invented_recipe'],
];
foreach ($bad as $asset) {
    try {
        MarkGapsOnly::apply($saved, [...$proposal, 'assets' => [$asset]], $rules);
        throw new RuntimeException('An invalid Gaps Only proposal was accepted.');
    } catch (InvalidArgumentException) {}
}
try {
    MarkGapsOnly::apply($merged, $proposal, $rules);
    throw new RuntimeException('A stale Gaps Only package was accepted.');
} catch (DomainException) {}

$basePrompt = [
    'prompt' => 'Existing instructions', 'analysis_type' => 'artwork', 'source_mode' => 'both',
    'channels' => ['google', 'youtube'], 'output_mode' => 'article_and_playlist',
];
$source = ['output_mode' => 'article_and_playlist', 'photos' => []];
[$gapsPrompt, $gapsSource] = MarkGapsOnly::prepareExport($basePrompt, $source, $saved);
expect($gapsSource['mark_gaps']['existing_assets'] === [['existing_asset_index' => 0, 'asset' => $existing]],
    'Gaps export includes the original copy only for selected channels.');
$builder = new MarkPackageBuilder();
foreach ([[$basePrompt, $source], [$gapsPrompt, $gapsSource]] as [$prompt, $payload]) {
    $file = $builder->build($prompt, $payload, static fn() => null);
    $zip = new ZipArchive();
    try {
        expect($zip->open($file, ZipArchive::CHECKCONS) === true, 'Export creates a valid ZIP.');
        $text = $zip->getFromName('PROMPT.md');
        $json = json_decode($zip->getFromName('source.json'), true, 512, JSON_THROW_ON_ERROR);
        if ($prompt === $basePrompt) {
            expect($text === "Existing instructions\n" && !isset($json['source']['mark_gaps']) && !isset($json['export_mode']),
                'Full leaves prompt and payload format unchanged.');
        } else {
            expect(str_starts_with($text, "Existing instructions\n") && str_contains($text, 'Gaps Only assignment')
                && $json['export_mode'] === 'gaps_only' && $json['source']['mark_gaps']['revision'] === $proposal['gaps_revision'],
                'Gaps Only keeps the original prompt and adds the protection instructions and revision.');
        }
    } finally {
        $zip->close();
        unlink($file);
    }
}
echo "PASS MARK Gaps Only merge, revision, duplicate and ZIP checks\n";
