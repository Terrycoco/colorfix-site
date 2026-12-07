<?php
declare(strict_types=1);

require_once __DIR__ . '/../autoload.php';

use App\ARTICLES\Repos\PdoArticleRepository;
use App\ARTICLES\Services\ArticleAIEditorialService;
use App\ARTICLES\Services\ArticleAISupplement;
use App\ARTICLES\Services\ArticleArtworkPalette;
use App\ARTICLES\Services\ArticleDraftService;

if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }

$pdo = new PDO('sqlite::memory:', null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
$pdo->sqliteCreateFunction('NOW', static fn() => '2026-12-03 19:00:00');
$pdo->exec("
    CREATE TABLE articles (
        id INTEGER PRIMARY KEY, status TEXT, title TEXT, slug TEXT, dek TEXT, meta_description TEXT,
        updated_at TEXT, published_at TEXT, hero_asset_id INTEGER, hero_inset_asset_id INTEGER, featured INTEGER
    );
    CREATE TABLE article_sections (
        id INTEGER PRIMARY KEY AUTOINCREMENT, article_id INTEGER, sort_order INTEGER, kind TEXT,
        heading TEXT, heading_level TEXT, body TEXT, caption TEXT, asset_id INTEGER, palette_id INTEGER,
        created_at TEXT, updated_at TEXT, UNIQUE (article_id, sort_order)
    );
    CREATE TABLE playlists (playlist_id INTEGER, article_id INTEGER);
    CREATE TABLE rex_reservations (
        id INTEGER PRIMARY KEY, token TEXT, label TEXT, admin_note TEXT, qr_key TEXT, resolver_key TEXT,
        resource_type TEXT, resource_id INTEGER, context_json TEXT, status TEXT, revoked_at TEXT,
        created_at TEXT, updated_at TEXT, experience_key TEXT
    );
    CREATE TABLE rex_aliases (id INTEGER PRIMARY KEY, reservation_id INTEGER, alias TEXT UNIQUE, created_at TEXT, updated_at TEXT);
    CREATE TABLE photo_library (photo_library_id INTEGER, source_type TEXT);
    CREATE TABLE palettes (id INTEGER);
    INSERT INTO articles VALUES (9,'draft','Starting draft','botticelli',NULL,NULL,NULL,NULL,766,764,1);
    INSERT INTO articles VALUES (10,'published','Existing publication','other',NULL,NULL,NULL,'2026-01-01',NULL,NULL,0);
    INSERT INTO playlists VALUES (63,9);
    INSERT INTO rex_reservations (id,token,label,resolver_key,resource_type,resource_id,status)
    VALUES (1,'permanent-9','Botticelli','article','article',9,'active');
    INSERT INTO rex_aliases (reservation_id,alias) VALUES (1,'articles/botticelli'), (1,'articles/botticelli-annunciation');
    INSERT INTO photo_library VALUES (764,'art'),(766,'art_inspired');
    INSERT INTO palettes VALUES (167);
    INSERT INTO article_sections (id,article_id,sort_order,kind,heading,heading_level,body,caption,asset_id,palette_id)
    VALUES
        (128,9,0,'image_text','Inspiration','h2','Original inspiration','Legacy caption',764,NULL),
        (129,9,1,'text','The palette','h2','Original notes',NULL,NULL,NULL),
        (130,9,2,'palette_link',NULL,'h2',NULL,NULL,NULL,167),
        (131,9,3,'text',NULL,'h2','Old introduction',NULL,NULL,NULL),
        (132,9,4,'image','Room','h2',NULL,NULL,766,NULL),
        (133,9,5,'embed',NULL,NULL,'<iframe src=\"https://example.test/video\"></iframe>',NULL,NULL,NULL),
        (200,10,0,'text','Unrelated','h2','Published copy',NULL,NULL,NULL);
");

$repo = new PdoArticleRepository($pdo);
$service = new ArticleAIEditorialService($repo);
$checks = 0;

function check(bool $result, string $label): void
{
    global $checks;
    if (!$result) throw new RuntimeException($label);
    $checks++;
}

function articleDocument(PdoArticleRepository $repo, int $id): array
{
    $article = $repo->getArticleById($id);
    $article['sections'] = $repo->listSections($id);
    return $article;
}

function expectRejected(callable $apply, callable $snapshot, string $reason): void
{
    $before = $snapshot();
    try {
        $apply();
        throw new LogicException('Expected validation failure.');
    } catch (InvalidArgumentException | DomainException | PDOException $error) {
        check(str_contains($error->getMessage(), $reason), $error->getMessage());
    }
    check($snapshot() === $before, 'Failed import changed saved data.');
}

$related = static function () use ($pdo): array {
    $tables = ['playlists','photo_library','palettes','rex_reservations','rex_aliases'];
    $rows = [];
    foreach ($tables as $table) $rows[$table] = $pdo->query("SELECT * FROM $table")->fetchAll(PDO::FETCH_ASSOC);
    return $rows;
};
$snapshot = static fn() => [articleDocument($repo, 9), articleDocument($repo, 10), $related()];
$before = $snapshot();
$original = $before[0];
$noChange = $service->preview(9, $original);
check(array_sum($noChange['changes']) === 0, 'Original export is accepted as an editorial no-op.');

$draft = (new ArticleDraftService())->buildFromPlaylist([
    'playlist_id' => 63, 'playlist_title' => 'Botticelli', 'editorial_type' => 'artwork', 'slides' => [],
    'artwork' => ['photo_library_id' => 764], 'palette' => ['palette_id' => 167, 'notes' => 'Draft color analysis.'],
]);
check(array_column($draft['sections'], 'kind') === ['image_text', 'palette_link'], 'The artwork recipe emits one complete palette section.');
check($draft['sections'][1]['body'] === ArticleArtworkPalette::DISCLAIMER . "\n\nDraft color analysis.",
    'The recipe keeps the disclaimer and palette notes together.');
$withPalette = $original;
$withPalette['sections'][2]['body'] = 'Commentary already on the palette link.';
$withPalette['sections'] = ArticleArtworkPalette::compose($withPalette['sections']);
$palette = $withPalette['sections'][1];
check($palette['id'] === 130 && $palette['palette_id'] === 167 && $palette['heading'] === 'The Palette',
    'Legacy composition keeps the palette section and its reference under a single heading.');
check($palette['body'] === ArticleArtworkPalette::DISCLAIMER . "\n\nOriginal notes\n\nCommentary already on the palette link.",
    'Both sources of commentary and the standard disclaimer appear together.');
check(ArticleArtworkPalette::compose($withPalette['sections']) === $withPalette['sections'], 'Already composed artwork sections are stable.');
$withPalette['editorial_revision'] = ArticleAIEditorialService::revision($original);
$palettePlan = $service->preview(9, $withPalette);
check($palettePlan['changes']['removed'] === 1 && $palettePlan['sections'][1]['body'] === $palette['body']
    && $palettePlan['sections'][1]['palette_id'] === 167 && $snapshot() === $before,
    'The consolidated export round-trips through import without changing saved records.');

$rewrite = $original;
$rewrite['title'] = 'Refined study';
$rewrite['slug'] = 'untrusted-new-slug';
$rewrite['status'] = 'published';
$rewrite['hero_asset_id'] = 1;
$rewrite['sections'] = [
    ['kind' => 'header', 'heading' => 'Opening', 'heading_level' => 'h3'],
    ['kind' => 'text', 'body' => 'A new transition.'],
    [...$original['sections'][4], 'kind' => 'image_text', 'body' => 'Room commentary.', 'heading_level' => 'h4'],
    $original['sections'][2],
    $original['sections'][0],
    $original['sections'][1],
    $original['sections'][5],
];
$preview = $service->preview(9, $rewrite);
check($preview['changes'] === ['fields' => 1, 'added' => 2, 'removed' => 1, 'edited' => 1, 'moved' => 4], 'Preview reports addition, removal, reordering and commentary.');
check(!isset($preview['sections'][0]['id']) && !isset($preview['sections'][1]['id']), 'New sections have no database ID in preview.');
check($snapshot() === $before, 'Preview leaves articles and linked records intact.');

$bad = $rewrite;
$bad['sections'][2]['asset_id'] = 99999;
expectRejected(fn() => $service->save(9, $bad, $preview['revision']), $snapshot, 'photo or palette');
$bad = $rewrite;
$bad['sections'][3]['palette_id'] = 9;
expectRejected(fn() => $service->save(9, $bad, $preview['revision']), $snapshot, 'photo or palette');
$bad = $rewrite;
$bad['sections'][2]['image_file'] = 'images/764.png';
expectRejected(fn() => $service->save(9, $bad, $preview['revision']), $snapshot, 'image filename');
$bad = $rewrite;
array_pop($bad['sections']);
expectRejected(fn() => $service->save(9, $bad, $preview['revision']), $snapshot, 'protected content');
$bad = $rewrite;
$bad['sections'][6]['body'] = '<iframe src="https://example.test/different"></iframe>';
expectRejected(fn() => $service->save(9, $bad, $preview['revision']), $snapshot, 'embed or call-to-action');
$bad = $rewrite;
$bad['sections'][0]['heading_level'] = 'h7';
expectRejected(fn() => $service->save(9, $bad, $preview['revision']), $snapshot, 'heading level');
$bad = $rewrite;
$bad['editorial_revision'] = str_repeat('0', 64);
expectRejected(fn() => $service->save(9, $bad, $preview['revision']), $snapshot, 'changed after export');
expectRejected(fn() => $service->save(9, $rewrite, str_repeat('0', 64)), $snapshot, 'saved draft changed');

$pdo->exec("CREATE TRIGGER fail_section BEFORE INSERT ON article_sections WHEN NEW.heading = 'Opening'
    BEGIN SELECT RAISE(ABORT, 'fixture insert failed'); END");
expectRejected(fn() => $service->save(9, $rewrite, $preview['revision']), $snapshot, 'fixture insert failed');
check(!$pdo->inTransaction(), 'Failed import closes its transaction.');
$pdo->exec('DROP TRIGGER fail_section');

check($service->save(9, $rewrite, $preview['revision']) === 9, 'Save returns the existing article ID.');
$after = articleDocument($repo, 9);
check($after['status'] === 'draft' && $after['published_at'] === null, 'Import never publishes.');
check($after['slug'] === $original['slug'] && $after['hero_asset_id'] === 766 && $after['hero_inset_asset_id'] === 764, 'Slug and heroes remain unchanged.');
check(array_column($after['sections'], 'sort_order') === range(0, 6), 'Array order sets consecutive sort orders.');
check($after['sections'][0]['id'] > 200 && $after['sections'][1]['id'] > 200, 'The database allocates new section IDs.');
check(array_slice(array_column($after['sections'], 'id'), 2) === [132,130,128,129,133], 'Media section IDs remain in the requested order.');
check($after['sections'][2]['heading_level'] === 'h4' && $after['sections'][4]['caption'] === 'Legacy caption', 'Heading levels persist and protected captions remain.');
check($related() === $before[2] && articleDocument($repo, 10) === $before[1], 'Playlist, REX aliases, photos, palettes and other articles remain unchanged.');

$proseOnly = $after;
$proseOnly['sections'][1]['body'] = 'Refined transition, same structure.';
$preview = $service->preview(9, $proseOnly);
check($preview['changes']['edited'] === 1 && array_sum($preview['changes']) === 1, 'Prose-only import remains supported.');
$service->save(9, $proseOnly, $preview['revision']);
$published = $before[1];
expectRejected(fn() => $service->save(10, $published, ArticleAIEditorialService::revision($published)), $snapshot, 'saved draft');

$pdo->exec("DELETE FROM rex_aliases WHERE reservation_id = 1; DELETE FROM rex_reservations WHERE id = 1;");
$legacy = articleDocument($repo, 9);
$service->save(9, $legacy, ArticleAIEditorialService::revision($legacy));
check($pdo->query("SELECT COUNT(*) FROM rex_reservations WHERE resource_type = 'article' AND resource_id = 9")->fetchColumn() === 1
    && $pdo->query("SELECT alias FROM rex_aliases")->fetchColumn() === 'articles/botticelli'
    && articleDocument($repo, 9) === $legacy, 'Saving an AI edit on a legacy draft registers the permanent URL even when the copy is unchanged.');

$study = [
    'id' => 9, 'status' => 'draft', 'title' => 'Botticelli', 'slug' => 'botticelli', 'kicker' => 'Color studies',
    'dek' => 'Four interiors explore the palette.', 'meta_description' => 'See 4 rooms inspired by Botticelli.',
    'sections' => [
        ['id' => 128, 'kind' => 'image_text', 'asset_id' => 764, 'heading' => 'The Inspiration'],
        ['id' => 130, 'kind' => 'palette_link', 'palette_id' => 167, 'body' => 'Four colors and two supporting paints.'],
        ...array_map(static fn($id) => ['id' => $id, 'kind' => 'image_text', 'asset_id' => $id + 600], [165, 166, 167, 168]),
        ['id' => 137, 'kind' => 'text', 'heading' => 'Final Thoughts', 'body' => 'The four distinct rooms share one palette.'],
    ],
];
$playlist = ['playlist' => ['playlist_id' => 63, 'title' => 'Botticelli'], 'items' => [
    ...array_map(static fn($id) => ['photo_library_id' => $id, 'item_type' => 'palette'], range(764, 769)),
    ['photo_library_id' => 770, 'item_type' => 'cover-image'],
]];
$studyPhotos = array_fill_keys(range(764, 770), ['source_type' => 'art_inspired']);
$studyPhotos[764]['source_type'] = 'art';
$notes = [769 => ['design_notes' => 'City Loft design note', 'photo_description' => 'City Loft caption']];
$supplement = ArticleAISupplement::context($study, $playlist, $studyPhotos, $notes)['playlist'];
check($supplement['new_room_photo_ids'] === [769] && $supplement['updated_room_count'] === 5,
    'Only the new City Loft room is eligible. Artwork and the cover are excluded.');
$gapDoc = array_replace($study, $supplement['required_collection_copy']['article'], [
    'export_mode' => 'gaps_only', 'editorial_revision' => ArticleAIEditorialService::revision($study),
    'source_revision' => $supplement['source_revision'],
]);
$conclusion = array_pop($gapDoc['sections']);
$gapDoc['sections'][] = ['kind' => 'image_text', 'heading' => 'City Loft', 'heading_level' => 'h2',
    'body' => 'A supplemental room study.', 'asset_id' => 769, 'image_file' => 'images/769.webp'];
$gapDoc['sections'][] = [...$conclusion, 'body' => 'The five distinct rooms share one palette.'];
$plan = $service->plan($study, $gapDoc, $supplement);
check($plan['changes'] === ['fields' => 2, 'added' => 1, 'removed' => 0, 'edited' => 1, 'moved' => 0],
    'The supplement adds one room and corrects count references in the dek, metadata and body.');
check($plan['sections'][1]['body'] === $study['sections'][1]['body'] && !isset($plan['sections'][6]['id'])
    && $plan['sections'][7]['id'] === 137, 'The palette copy and section order are preserved.');
check($plan['fields']['dek'] === 'Five interiors explore the palette.' && $plan['fields']['meta_description'] === 'See 5 rooms inspired by Botticelli.',
    'Count changes preserve digit and word styles.');
foreach (['asset', 'copy', 'order', 'removed', 'missing', 'stale', 'full'] as $scenario) {
    $bad = $gapDoc;
    switch ($scenario) {
        case 'asset': $bad['sections'][6]['asset_id'] = 770; break;
        case 'copy': $bad['sections'][1]['body'] = 'A rewritten palette.'; break;
        case 'order': [$bad['sections'][0], $bad['sections'][1]] = [$bad['sections'][1], $bad['sections'][0]]; break;
        case 'removed': array_pop($bad['sections']); break;
        case 'missing': array_splice($bad['sections'], 6, 1); break;
        case 'stale': $bad['source_revision'] = 'stale'; break;
        case 'full': unset($bad['export_mode'], $bad['source_revision']); break;
    }
    try {
        $service->plan($study, $bad, $supplement);
        throw new RuntimeException("Accepted a prohibited Gaps Only change: {$scenario}");
    } catch (InvalidArgumentException | DomainException) {
        check(true, "Reject {$scenario} proposal.");
    }
}

if (isset($argv[1])) {
    $document = json_decode(file_get_contents($argv[1]), true, 512, JSON_THROW_ON_ERROR);
    if (isset($argv[2])) {
        $baseline = json_decode(file_get_contents($argv[2]), true, 512, JSON_THROW_ON_ERROR);
    } else {
        // Reconstruct the live-verified identity and reference shape without copying its prose.
        $baseline = [
            'id' => 9,
            'title' => 'Botticelli draft',
            'slug' => $document['slug'],
            'sections' => array_values(array_filter($document['sections'], static fn($section) => isset($section['id']))),
        ];
    }
    $baseline['status'] = 'draft';
    $plan = $service->plan($baseline, $document);
    check($document['id'] === 9 && count($plan['sections']) === 10 && $plan['changes']['added'] === 3,
        'Attached Botticelli file accepts all three additional sections.');
    $composed = ArticleArtworkPalette::compose($plan['sections']);
    $commentary = $plan['sections'][2]['body'];
    check(count($composed) === 9 && $composed[2]['id'] === 130 && $composed[2]['palette_id'] === 167
        && $composed[2]['body'] === ArticleArtworkPalette::DISCLAIMER . "\n\n" . $commentary,
        'The attached Botticelli commentary and disclaimer render together under the existing palette reference.');
}
echo "PASS: {$checks} AI editorial import checks\n";
