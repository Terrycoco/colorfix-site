<?php
declare(strict_types=1);

use App\PUB\Create\Video\Support\VideoLayerBuilder;

if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require_once __DIR__ . '/../autoload.php';

$result = (new VideoLayerBuilder())->translate([
    'canvas' => ['width' => 1920, 'height' => 1080, 'background_color' => '#000000'],
    'duration_ms' => 6000,
    'scenes' => [
        ['type' => 'photo', 'start_ms' => 0, 'duration_ms' => 4000,
            'photo' => ['src' => '/photos/landscape.jpg', 'fit' => 'contain']],
        ['type' => 'photo', 'start_ms' => 2000, 'duration_ms' => 4000,
            'photo' => ['src' => '/photos/portrait.jpg', 'fit' => 'contain'],
            'transition_in' => ['type' => 'dissolve', 'duration_ms' => 2000]],
    ],
], 30, 'h264');

$layers = array_column($result['render_plan']['layers'], null, 'id');
$outgoing = $layers['scene-1-photo'];
$incoming = $layers['scene-2-photo'];
$fade = $incoming['animations'][0] ?? [];
if (
    $incoming['fit'] !== 'contain' ||
    $incoming['style']['backgroundColor'] !== $layers['video-background']['style']['backgroundColor'] ||
    $incoming['style']['opacity'] !== 0 ||
    $fade['target'] !== 'style.opacity' || $fade['from'] !== 0 || $fade['to'] !== 1 ||
    $fade['start_frame'] !== $incoming['start_frame'] || $fade['end_frame'] !== $outgoing['end_frame'] ||
    $incoming['box']['z'] <= $outgoing['box']['z']
) {
    throw new RuntimeException('The incoming photo and its letterbox must fade in as one layer over the outgoing photo.');
}

echo "PASS mixed-aspect photo dissolve composites the letterbox with the incoming photo.\n";
