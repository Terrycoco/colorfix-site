<?php
declare(strict_types=1);
require_once __DIR__ . '/../autoload.php';
use App\ARTICLES\Repos\PdoArticleRepository;
use App\ARTICLES\Services\ArticleService;
use App\ARTICLES\Services\ArticlePublicationService;
use App\ARTICLES\Services\ArticleHtmlService;
use App\ARTICLES\Services\ArticleSeoService;
use App\ARTICLES\Services\ArticleLinkService;
use App\ARTICLES\Services\PublicArticleService;
use App\PUB\Services\ArticlePublicationManager;
use App\PUB\Dispatch\DispatchDestinationGuard;
use App\REX\Services\RexSitemapService;
use App\REX\Services\RexArticleAliases;
use App\REX\Repos\PdoRexReservationRepository;
use App\MARK\Services\MarkPublicLinkService;
use App\REX\Services\RexPublicUrlService;
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
$pdo = new PDO('sqlite::memory:', null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
$pdo->sqliteCreateFunction('NOW', fn() => gmdate('Y-m-d H:i:s'));
$pdo->exec("CREATE TABLE articles (id INTEGER PRIMARY KEY, type TEXT, status TEXT DEFAULT 'draft', title TEXT, seo_title TEXT, handle TEXT, kicker TEXT, dek TEXT, slug TEXT, meta_description TEXT, hero_asset_id INTEGER, hero_inset_asset_id INTEGER, hero_inset_positions TEXT, hero_mobile_asset_id INTEGER, cta_overrides TEXT, featured INTEGER, published_at TEXT, created_at TEXT, updated_at TEXT);
CREATE TABLE article_sections (id INTEGER, article_id INTEGER, sort_order INTEGER);
CREATE TABLE article_tags (id INTEGER, slug TEXT, name TEXT);
CREATE TABLE article_tag_map (article_id INTEGER, tag_id INTEGER);
CREATE TABLE playlists (playlist_id INTEGER, article_id INTEGER, editorial_type TEXT, is_active INTEGER DEFAULT 1, is_public INTEGER DEFAULT 1, indexable INTEGER DEFAULT 1);
CREATE TABLE pub_assets (pub_asset_id INTEGER, asset_type TEXT, source_type TEXT, source_id INTEGER, url TEXT, approved INTEGER, pipeline_stage TEXT);
CREATE TABLE ana_pages (path TEXT, include_in_sitemap INTEGER);
CREATE TABLE rex_reservations (id INTEGER PRIMARY KEY, token TEXT UNIQUE, label TEXT, admin_note TEXT, qr_key TEXT, resource_id INTEGER, resolver_key TEXT, resource_type TEXT, experience_key TEXT, context_json TEXT, status TEXT, revoked_at TEXT, created_at TEXT, updated_at TEXT);
CREATE TABLE rex_aliases (id INTEGER PRIMARY KEY, reservation_id INTEGER, alias TEXT UNIQUE, created_at TEXT, updated_at TEXT);
INSERT INTO ana_pages VALUES ('/',1),('/articles/1',1),('/articles/999?admin=1',1);");
$count = 0;
function check(bool $ok, string $message): void { global $count; if (!$ok) throw new RuntimeException($message); $count++; }
function rejects(callable $fn, string $message): void { try { $fn(); } catch (Throwable $e) { check(true, $message); return; } check(false, $message); }
$repo = new PdoArticleRepository($pdo);
$save = new ArticleService($repo);
$publication = new ArticlePublicationService($pdo);
$rex = new PdoRexReservationRepository($pdo);
$aliasReader = new RexArticleAliases($pdo);
$markLinks = new MarkPublicLinkService(new RexPublicUrlService($pdo));
$id = $save->saveArticle(['title'=>'Test <Artwork>', 'slug'=>'test', 'tags'=>null, 'status'=>'published', 'published_at'=>'2000-01-01']);
check(count($rex->findByResource('article', $id)) === 1, 'New draft Save registers one REX identity.');
check($aliasReader->publishedArticleId('test') === null, 'The registered alias does not expose a draft.');
check($repo->getArticleById($id)['status'] === 'draft', 'Ordinary creation must remain draft');
check($repo->getArticleById($id)['published_at'] === null, 'Client timestamp ignored');
check((new PublicArticleService($pdo))->get($id, false)['status'] === 403, 'Anonymous draft denied');
check((new PublicArticleService($pdo))->get($id, true)['status'] === 200, 'Authenticated preview allowed');
$first = $publication->publish($id);
check($first['status'] === 'published' && !empty($first['published_at']), 'First publication');
check($aliasReader->publishedArticleId('test') === $id, 'Publication enables the reserved alias.');
check($publication->publish($id) === $first, 'Repeat publication stable');
check((new PublicArticleService($pdo))->get($id, false)['status'] === 200, 'Anonymous published access');
$save->saveArticle(['id'=>$id,'title'=>'Edited', 'slug'=>'test', 'tags'=>null, 'status'=>'draft','published_at'=>'2099-01-01']);
check($repo->getArticleById($id)['status'] === 'published', 'Ordinary edit cannot unpublish');
check($repo->getArticleById($id)['published_at'] === $first['published_at'], 'Ordinary edit preserves first date');
$unpublished = $publication->unpublish($id);
check($unpublished['published_at'] === $first['published_at'], 'Unpublish preserves date');
check($publication->unpublish($id) === $unpublished, 'Repeated unpublish stable');
check($publication->publish($id) === $first, 'Republish preserves original date');
rejects(fn() => $publication->publish(999), 'Missing article rejected');
check(!$pdo->inTransaction(), 'Failed own transaction rolled back');
$pdo->beginTransaction(); $publication->unpublish($id);
check($pdo->inTransaction(), 'Does not commit coordinator transaction'); $pdo->rollBack();
check($repo->getArticleById($id)['status'] === 'published', 'Coordinator rollback restores state');
$pdo->exec("INSERT INTO playlists (playlist_id,article_id,editorial_type) VALUES (71,1,'teaching'); INSERT INTO pub_assets VALUES (42,'article','playlist',71,'/articles/1',0,'created')");
$pub = new ArticlePublicationManager($pdo);
rejects(fn() => $pub->release(42,'publish'), 'PUB rejects unapproved asset');
$pdo->exec('UPDATE pub_assets SET approved=1');
check($pub->release(42,'publish') === $first, 'PUB reuses same publication');
$pub->release(42,'unpublish');
check($publication->publish($id) === $first, 'Editor can republish after PUB unpublish');
$pdo->exec("UPDATE pub_assets SET url='/articles/999'");
rejects(fn() => $pub->release(42,'publish'), 'Stale receipt rejected');
$pdo->exec("UPDATE pub_assets SET url='/articles/1', pipeline_stage='creating'");
rejects(fn() => $pub->release(42,'publish'), 'Incomplete article rejected');
$links = new ArticleLinkService($pdo);
$ctas = [['action_key'=>'article_link','params'=>json_encode(['article_id'=>$id])], ['action_key'=>'navigate','params'=>'{}']];
check(count($links->hydrate($ctas)) === 2, 'Published article CTA visible');
$publication->unpublish($id);
check(count($links->hydrate($ctas)) === 1, 'Draft article CTA removed');
check($links->hydrate([['action_key'=>'article_link','params'=>'{"url":"/articles/1"}']]) === [], 'Explicit draft article URL removed');
check($repo->getFeaturedOrLatest() === null, 'Draft excluded from featured selection');
$sitemap = new RexSitemapService($pdo);
check($sitemap->urls() === [RexSitemapService::ORIGIN . '/'], 'Stale ANA article paths excluded');
$publication->publish($id);
check(in_array(RexSitemapService::ORIGIN . '/articles/test', $sitemap->urls(), true), 'Published article in sitemap');
check((int)$repo->getFeaturedOrLatest()['id'] === $id, 'Published available to featured selection');
$listing = new \App\ARTICLES\Services\ArticleListingService($pdo);
check(array_column($listing->list(), 'id') === [$id], 'Public listing includes published articles');
$publication->unpublish($id);
check($listing->list() === [], 'Public listing excludes unpublished articles immediately');
check(count($save->listArticles([])) === 1, 'Admin listing retains draft');
$publication->publish($id);
$item = ['article'=>$repo->getArticleById($id), 'hero'=>['optimized_urls'=>['1600'=>'/api/v2/image-thumb.php?id=12&w=1600']]];
$item['article']['title'] = 'Test <Artwork> & "Colors"';
$item['article']['meta_description'] = 'A description';
$shell = '<!doctype html><head><title>Generic</title><meta name="robots" content="index,follow"><meta property="og:title" content="Generic"><link rel="canonical" href="https://wrong.test"></head><body><div id="root"></div></body>';
$html = ArticleHtmlService::render($shell, $item);
check(str_contains($html, 'Test &lt;Artwork&gt; &amp; &quot;Colors&quot;'), 'Metadata escaped');
check(!str_contains($html, 'Generic') && !str_contains($html,'wrong.test'), 'Generic metadata replaced');
check(substr_count($html, '<title>') === 1 && substr_count($html, 'rel="canonical"') === 1, 'No duplicate title or canonical');
check(str_contains($html,'https://colorfix.terrymarr.com/articles/test'), 'Canonical uses existing public URL');
check(str_contains($html,'property="og:image"') && str_contains($html,'name="twitter:image"'), 'Social image metadata');
check(str_contains($html,'name="description" content="A description"'), 'Description metadata');
check(str_contains($html,'name="robots" content="index,follow"'), 'Public indexability');
$private = ArticleHtmlService::render($shell, null);
check(str_contains($private,'noindex,nofollow') && !str_contains($private,'Generic'), 'Anonymous unavailable HTML not generic/indexable');
check(!str_contains($private, 'rel="canonical"') && !str_contains($private, 'Test &lt;'), 'Unavailable HTML exposes no article metadata');
check(str_contains(ArticleHtmlService::render($shell,$item,true),'noindex,nofollow'), 'Authenticated preview not indexed');

$pdo->exec("INSERT INTO articles (id,type,status,title,slug,cta_overrides) VALUES (9,'colorfix','draft','Botticelli','botticelli','{}');
INSERT INTO playlists (playlist_id,article_id,editorial_type) VALUES (63,9,'artwork');
INSERT INTO pub_assets VALUES (63,'article','playlist',63,'/articles/9',1,'created');");
$legacy = ['id' => 9, 'title' => 'Botticelli', 'slug' => 'botticelli', 'tags' => null];
$save->saveArticle($legacy);
$reservation = $rex->findByResource('article', 9)[0];
$url = $markLinks->get(['article_id' => 9])['article_url'];
check($url === RexPublicUrlService::ORIGIN . '/articles/botticelli' && $repo->getArticleById(9)['published_at'] === null,
    'MARK reads the permanent link for the saved legacy draft.');
check($aliasReader->publishedArticleId('botticelli') === null && (new PublicArticleService($pdo))->get(9, false)['status'] === 403,
    'Anonymous visitors cannot use the URL before publication.');
$seo = new ArticleSeoService($pdo);
$destinationGuard = new DispatchDestinationGuard($pdo);
$botticelli = $repo->getArticleById(9);
check($seo->apply(9, 'A search title for Botticelli', 'Search description')['changed'], 'MARK can update a draft’s search metadata.');
$withSeo = $repo->getArticleById(9);
check($withSeo['title'] === $botticelli['title'] && $withSeo['status'] === 'draft' &&
    $withSeo['slug'] === $botticelli['slug'] && $withSeo['seo_title'] === 'A search title for Botticelli' &&
    str_contains(ArticleHtmlService::render($shell, ['article' => $withSeo]), '<title>A search title for Botticelli</title>'),
    'SEO is separate from the editorial title, alias and publication state.');
check(!$seo->apply(9, 'A search title for Botticelli', 'Search description')['changed'], 'Repeated SEO updates are stable.');
rejects(fn() => $destinationGuard->check(['link' => $url . '?src=pin']), 'External dispatch cannot use a draft article.');
$tokenResolver = new \App\REX\Services\RexResolver($rex, \App\REX\Resolvers\RexResolverRegistryFactory::build($pdo));
try {
    $tokenResolver->resolveToken($reservation->token);
    check(false, 'Anonymous token resolution must deny the draft.');
} catch (\App\REX\Exceptions\RexNotFoundException) {
    check(true, 'Anonymous token resolution also denies the draft.');
}
$save->saveArticle($legacy);
$save->saveArticle([...$legacy, 'slug' => 'annunciation']);
check(array_column($rex->findByResource('article', 9), 'token') === [$reservation->token]
    && count($rex->listAliases($reservation->id)) === 2 && $markLinks->get(['article_id' => 9])['article_url'] === $url,
    'Repeated saves and a renamed slug preserve the first URL and a single token.');
rejects(fn() => $save->saveArticle(['title' => 'Collision', 'slug' => 'botticelli', 'tags' => null]),
    'Another article cannot take the registered alias.');
check(count($save->listArticles([])) === 2, 'Alias conflicts roll back a new article save.');
$release = $pub->release(63, 'publish');
check(RexPublicUrlService::ORIGIN . $release['url'] === $url && $aliasReader->publishedArticleId('botticelli') === 9
    && $aliasReader->publishedArticleId('annunciation') === 9 && array_column($rex->findByResource('article', 9), 'token') === [$reservation->token],
    'PUB makes the same permanent REX identity and both aliases live.');
$destinationGuard->check(['link' => $url . '?src=pin']);
check(in_array(9, array_column($listing->list(), 'id'), true), 'The same destination is accessible and listed after publication.');
echo "PASS: $count publication, approval, privacy, metadata, discovery and transaction checks (SQLite only)\n";
