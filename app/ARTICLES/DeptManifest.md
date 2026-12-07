UPDATED: 2026-12-03 12:34:04 PST

# ARTICLES — Department Manifest

## Supplemental AI editorial refinement

The Article Editor's AI export mode is independent of MARK. Full exports the existing artwork brief. Gaps Only packages the saved article and its linked playlist in playlist order, including images, Photo Library captions and design notes. The editable supplemental instructions are in `AI/Instructions/ArtworkGapsOnly.md`.

The supplement identifies new room photos by Photo Library ID and supplies precise collection-count corrections. Import validates the article and playlist revisions, retains every existing section and media reference in its original relative order, and allows one new image-and-text section per missing room. The editor can preview the combined draft and refine the new commentary before Save. A successful Save preserves the article identity, aliases and publication status.

## Ownership and scope

`app/ARTICLES/`, namespace `App\ARTICLES`, owns article creation, editing, retrieval, deletion, publication state, section composition/order, article tags and tag assignments. This is the existing implementation relocated with namespaces/imports updated, not a new content system. The owner authorized this department migration on 2026-11-17.

Owned tables: `articles`, `article_sections`, `article_tags`, `article_tag_map`. Existing schema and data are unchanged. Historical definitions are in `database/archive/2026_10_10_baseline/2026_02_15_001_create_articles.sql` and subsequent article alterations; these are not proof of live schema state.

Does not own photos/files/crops, CTA library definitions, playlist playback, REX identities/aliases, SYSTEM authentication, ANA event records, or PUB production. No Article Analyzer, Creator, Package or Dispatch is implemented by this migration.

## Implementation and interfaces

- `Controllers/ArticleController.php`: `ArticleController(ArticleService $service)` delegates `list(array $filters, int $limit, int $offset): array`, `get(int $id): ?array`, `save(array $payload): int`, `listTags(): array`, and `delete(int $id): void`.
- `Services/ArticleService.php`: `ArticleService(PdoArticleRepository $repo)` exposes `listArticles(array $filters, int $limit=100, int $offset=0): array`, `getArticle(int $id): ?array`, `saveArticle(array $payload): int`, `listTags(): array`, and `deleteArticle(int $id): void`. Get adds `sections` and `tags` to the article row, or returns null. Save returns the article ID.
- `Repos/PdoArticleRepository.php`: `PdoArticleRepository(PDO $pdo)` owns existing SQL. Read methods: `getArticleById(int): ?array`, `getArticleBySlug(string): ?array`, `listArticles(array=[], int=100, int=0): array`, `getFeaturedOrLatest(?string=null): ?array`, `listSections(int): array`, `listTags(): array`, `getArticleTags(int): array`. Mutations: `createArticle(array): int`, `updateArticle(int,array): void`, `deleteArticle(int): void`, `setExclusiveFeatured(int): void`, `createSection(int,array): int`, `updateSection(int,array): void`, `deleteSection(int): void`, `moveSectionSortOrdersOutOfTheWay(int): void`, `upsertTag(string,string): int`, `setArticleTags(int,array): void`. Existing transaction helpers: `beginTransaction()`, `commit()`, `rollBack()` (void).

Autoloading uses the existing `App\` root mapping in `api/autoload.php`. No new bootstrap or compatibility aliases are required. Legacy controller/service/repository files were removed, not retained as duplicate implementations.

## Existing behavior and lifecycle

- Save requires nonblank `title` and `slug`, throwing `InvalidArgumentException` otherwise. Positive `id` updates; otherwise creates. Default type is `colorfix`, default status is `draft`. Existing fields include `dek`, `meta_description`, hero IDs, `cta_overrides`, `featured`, and `published_at`.
- Publication state is changed only by ArticlePublicationService (see shared publication workflow below). Ordinary saves preserve it. Public get allows unpublished content only for a verified SYSTEM admin session. Raw repository/service getters are not authorization gates.
- Delete rejects missing or published articles with `InvalidArgumentException`. Repository deletion issues the existing article-row DELETE and relies on existing database relationships for dependent records; it does not delete photo files.
- Listing supports type/status, title-or-slug search, tag IDs/slugs, limit and offset. Tag matches use OR; order is published-at then created-at descending. Featured selection reads only published articles, optionally by type; it falls back to the latest published record. Setting featured clears the flag on other articles globally.
- Save accepts tag IDs or slug/name objects. It upserts supplied tag definitions and replaces article tag assignments. Section synchronization normalizes supplied numeric order to contiguous indexes, preserves input order for ties, updates/creates sections, and removes omitted existing sections. Article fields, REX registration, tags and sections save in one transaction, joining the source-playlist coordinator's transaction when present.
- Existing section kinds include text, image, image_text, header, list, embed, cta and palette_link. Heading level, body, photo reference and palette reference fields retain existing handling; photo captions are PHOTOS-owned read-time metadata, not article section fields. No new section validation or HTML policy is introduced.
- Duplication remains an admin-frontend operation using get and save; there is no clone API. Its existing payload semantics, including section IDs, are unchanged.

## HTTP boundaries (unchanged URLs/contracts)

Admin endpoints require `api/v2/admin/auth.php` (SYSTEM), then existing API autoload/database bootstrap.

| Endpoint | Contract |
|---|---|
| `/api/v2/admin/articles/list.php` | GET type/status/q/tags/tag_ids/limit/offset; `{ok:true,items:[...]}`. Tags/IDs accept comma or pipe separators. |
| `/api/v2/admin/articles/get.php` | GET positive id; `{ok:true,item:articleWithSectionsAndTags}`. Enriches section assets from PHOTOS. |
| `/api/v2/admin/articles/save.php` | POST JSON article payload; `{ok:true,article_id:id}`. |
| `/api/v2/admin/articles/delete.php` | POST JSON positive id; `{ok:true}`. |
| `/api/v2/admin/articles/tags.php` | GET; `{ok:true,items:[...]}`. |
| `/api/v2/articles/get.php` | GET positive id; `{ok:true,item:{article,tags,hero,sections,ctas}}`. Missing article 404; unpublished/non-admin 403. |
| `/api/v2/articles/featured.php` | GET optional type; `{ok:true,item:{article,hero,hero_mobile}}`; no published match 404. |

Existing method guards, OPTIONS handling, no-store JSON headers, error payloads and exception mapping remain unchanged. Invalid admin save/delete input is 400; database/unhandled errors are 500. Missing admin get is 404. SQL errors propagate through the repository/service to the existing endpoint handlers.

`/api/v2/admin/article-problems.php` is a SYSTEM-authenticated read-only diagnostic for photo references; it does not call these classes and remains unchanged.

Public `/articles/:id`, admin `/admin/articles` and `/admin/articles/:id`, and preview `/articles/{id}?admin=1` are unchanged. The preview query is not an authorization grant. There is no added slug routing. `getArticleBySlug()` remains available but has no located production caller. Article save does not create REX aliases; REX owns its existing alias infrastructure and no alias behavior changes here.

## Dependencies and callers

- The article editor selects reusable CTA Pages from `/api/v2/admin/cta-groups/list.php`, storing the chosen group ID as `_cta_group_id` in existing `cta_overrides` JSON. Positive IDs resolve live through `PdoCtaRepository::getByGroupId()`; zero means None. This selection takes precedence over legacy `_cta_ids`. Automatic removes both selection keys and retains existing article-default behavior. Untouched legacy selections and all per-CTA overrides remain intact; choosing a page replaces only the selection keys. No new database column or CTA table is required.
- Legacy article `playlist_link` assignments containing only `playlist_instance_id` (or `playlistInstanceId`) are resolved through existing `App\Repos\PdoPlaylistInstanceRepository::getById()` to the instance's `playlistId`, then through the same active public REX lookup. Explicit URL and explicit `playlist_id` retain precedence. Missing instances or missing public REX remain disabled; there is no fallback to a guessed source, legacy player URL, or instance experience. This is read-only compatibility for saved CTA configuration; instance records and CTA definitions are not migrated or changed.
- PHOTOS owns Photo Library rows and files. Despite legacy names, `hero_asset_id`, `hero_mobile_asset_id` and section `asset_id` are used as Photo Library IDs by current APIs/UI. Admin get and public get/featured perform existing read-only photo joins. PHOTOS lifecycle code also checks/rewires article photo references in its established coordinated operations.
- CTA configuration stays in article `cta_overrides` JSON (selected `_cta_ids` plus per-CTA overrides). `PublicArticleService::resolveCtas()` preserves explicit selections, including an empty selection. Otherwise, articles linked to a playlist with `editorial_type=artwork` use the existing `artwork-article` CTA group (production ID 12), resolved by key through `PdoCtaRepository`. PLAYLISTS supplies all source associations through `findArticleSources()`; only exactly one association can supply an implicit destination. For destination-free `playlist_link` actions, the active public REX becomes `data.reserved_playlist_url`. Explicit URLs win; explicit playlist IDs resolve independently and never fall back to a different article source. Missing/ambiguous sources or unavailable public REX disable the destination-free slideshow; other CTAs remain available. No definitions, associations, or REX records are written. The existing article page renders playlist CTAs in its hero and all available CTAs after Final Thoughts through shared CTA components/actions. Params retain their JSON-string response representation. CTA definitions and REX identities are not owned here.
- `app/PLAYLISTS/Services/PlaylistExperienceService.php` and `app/POD/Managers/PODManager.php` use the repository for article CTA metadata/links. Their public article CTA hydration now delegates to ArticleLinkService.
- `app/ANA/Services/ANAReportService.php`, `app/ANA/Endpoints/ReportEndpoint.php`, legacy `app/Analytics/Services/AnalyticsService.php`, and `api/v2/admin/analytics/counts.php` depend on the repository for article titles. All imports now use ARTICLES. ANA's manifest records the existing dormant ReportEndpoint/bootstrap issue; this migration does not activate or repair it.
- Frontend consumers remain `AdminArticlesPage`, `ArticlePage`, `FeaturedArticleItem`, `ArticleLinkCta`, shared CTA actions and playlist pickers. `api/tools/prebuild-front-page.php` consumes the public featured API. No frontend files changed.

## Transitional exceptions and future improvements (not authorized here)

1. API files still contain response assembly, read-only photo SQL, CTA merging and public-state checks. A later approved move into ARTICLES endpoint/service boundaries should preserve their exact contracts; this migration only moves the three requested classes and updates callers.
2. Whole-save atomicity, duplicate section-ID handling, section ownership validation and tag upsert ID behavior warrant focused compatibility review before any behavioral changes. No fixes are bundled here.
3. The mobile hero is persisted and returned by featured retrieval, but public detail currently only assembles/uses the primary hero. This remains unchanged.
4. Any future cleanup must inventory public/API/analytics/POD/PLAYLISTS/PHOTOS consumers first. Do not add alternate repositories or an article alias system.

## Verification and completed migration

2026-11-17: owner-approved relocation of the three classes and all located PHP imports. No schema/data, frontend, route, REX/alias logic or deployment changes. `scripts/test-articles-department.php` checks actual autoloading and API imports without connecting to application databases. Relevant existing PHOTOS usage/lifecycle tests cover article image dependencies. Validate syntax for every changed PHP file and compare pre/post source after normalizing namespace changes. Production HTTP authentication, live MySQL behavior and rendered UI require a running application and were not certified by this migration.

Validation: 16 migrated/consumer PHP files plus the smoke-test script pass syntax checks. Namespace-normalized pre/post comparison is byte-for-byte equal for all 16 implementation files. All seven article API import sets autoload successfully. The 26 existing PHOTOS replacement/usage/lifecycle tests pass using isolated fixtures. No live database was accessed.

## Public Articles index (2026-11-21)

ARTICLES owns the read-only public index API at `/api/v2/articles/list.php`, dispatched by `Endpoints/ArticleListEndpoint.php` to `Services/ArticleListingService.php`. It calls the existing `PdoArticleRepository::listArticles(['status'=>'published'], limit, offset)` (maximum 48 per request), then joins PHOTOS Photo Library metadata for hero thumbnails and requests signed 640px `swatch` crop delivery URLs through `PhotoDeliveryService`. Response: `{ok:true,items:[{id,title,kicker,dek,published_at,url,thumbnail_url}],featured?:{id,title,kicker,dek,published_at,url,images:[{src,alt}]}}` ordered newest first. `featured` is included only at `offset=0`, resolved through the same published featured-or-latest selection as the homepage, with at most four ordered image/image_text section photos (original artwork photos excluded from the dissolve) and the article hero as fallback; PHOTOS provides `yt_landscape` crops for desktop and `swatch` crops for mobile. The response uses PHOTOS repository lookups and signed delivery URLs. This is read-only; the featured preview is excluded from the visible grid by the frontend without changing paging offsets. It exposes no draft rows or unpublished metadata, and does not mutate articles, photos, or publishing state.

The public frontend `src/pages/ArticlesPage` owns the responsive featured editorial preview plus card listing, and imports the shared `@components/DissolvingImages` for its photo transitions. Its `/articles` route must be registered by the site's existing `Router.jsx` alongside `/articles/:id`, before or independently of that detail route. The main homepage Recent Articles tile is a separate integration and is not introduced here. Month/year is presentation-only; the full original publication timestamp remains in ARTICLES.

## Shared publication workflow (2026-11-21)

`Services/ArticlePublicationService(PDO)::publish(int)` and `unpublish(int)` are the sole article publication operations. Both return `{article_id,status,published_at,url}`. They lock the article row, use a transaction, and are repeat-safe. They participate in a coordinator's existing transaction without committing/rolling it back. New publication timestamps are UTC and assigned only when absent; unpublishing/republication never erase or replace them. Missing articles or missing title/slug reject publication. No schema change.

`ArticleService::saveArticle()` and repository ordinary create/update ignore caller-supplied status/publication timestamps. New records are drafts. Existing publication state survives edits. Direct editor Publish is the authenticated editor's explicit release approval; it publishes the saved version, leaving unsaved form edits intact. PUB requires its own existing approval and delegates through its publication manager. Approval is not a new article status.

`Endpoints/ArticlePublicationEndpoint` handles authenticated POST `/api/v2/admin/articles/publication.php` with `{article_id,action:publish|unpublish}`. SYSTEM remains the authentication owner. `article.php` delegates `/articles/{id}` HTML to `Endpoints/ArticlePageEndpoint`: anonymous missing/unpublished pages return 404 with noindex; SYSTEM-authenticated previews may return 200 but are noindex. All responses are private/no-store. `Services/ArticleHtmlService::metadata()` and `render()` supply escaped title, description, canonical, OG/Twitter and indexing metadata using the existing React shell and PHOTOS authorized hero URL. PublicArticleService also supplies the same metadata for client-side route changes. Article rendering/layout and CTA action semantics are unchanged.

`PdoArticleRepository::publishedIds()` supplies current sitemap candidates; `getPublishedArticle()` supplies discovery eligibility. `Services/ArticleLinkService::hydrate(array)` is the shared article-link metadata filter used by ARTICLES, PLAYLISTS and POD. It removes unpublished local article destinations before filling title/dek/URL, preserving other actions and valid explicit overrides. Featured API responses are no-store; React revalidates instead of trusting prebuilt article payloads. Static homepage generation omits frozen featured article cards; React renders the current published selection. Deployment must rebuild the homepage/public payload to remove previously generated cards.

The reusable `ArticleByline` displays the original stored publication date beneath ArticleHero. ANA tracking occurs only after a successful published response, excluding preview mode; existing ANA internal-device/admin filtering remains authoritative.

Validation: isolated SQLite publication/approval/rollback/privacy/discovery tests, localhost HTTP tests with real SYSTEM sessions, mocked-API browser tests for desktop/tablet/phone, existing CTA/sitemap/ANA regressions, and frontend build. No production writes/deployment. MySQL concurrency and Apache rewrites still need staging verification. Historical erased first-publication dates cannot be reconstructed automatically. POD currently has no DeptManifest.md; its existing CTA consumer delegates to ARTICLES without transferring ownership.

Public-list review: `/api/v2/articles/list.php` is a bootstrap-only public doorbell to ArticleListEndpoint/ArticleListingService. The admin `/api/v2/admin/articles/list.php` remains SYSTEM-authenticated and delegates to AdminArticleListEndpoint/ArticleService, preserving draft search and filters. Listing photo lookup uses PHOTOS `findManyByIds()` rather than inline cross-department SQL. The public index route is registered and its cards use no-store requests; published-only results are validated in SQLite, HTTP and responsive browser tests.

## Permanent public article URLs via REX (2026-11-23)

ARTICLES owns article IDs, content, preferred slug, and publication state. REX owns the permanent `articles/{slug}` alias namespace, unique registration, and alias-to-reservation resolution. Ordinary Save and explicit AI editorial Save ensure the REX reservation and current alias even for drafts. Saving a new slug preserves the existing token and aliases. Duplicate aliases abort the save transaction. MARK can look up the first registered alias before publication. Publication reuses the same permanent URL and makes the draft accessible. The current `articles.slug` still determines the public page's canonical URL.

`ArticlePageEndpoint` serves both `/articles/{id}` (legacy compatibility) and REX-resolved `/articles/{slug}` using `PublicArticleService` and the existing React renderer; it never resolves aliases through ARTICLES-owned slug SQL. `/api/v2/articles/alias.php` is a read-only public bridge for client-side React transitions: `GET slug` → `{ok:true,article_id}` only for published articles. `ArticlePage` resolves aliases through that endpoint before calling the existing ID-based get API. `ArticleHtmlService` supplies the preferred readable canonical and OG URL. REX's sitemap uses readable URLs for registered published articles; unregistered legacy articles retain numeric sitemap URLs until migrated. Existing published articles require the one-time `register_existing_article_aliases.sql` backfill. Numeric URLs, previews, and direct get API remain functional. Unpublished article aliases do not disclose drafts. No new RX/Article renderer.

REX owns alias conflicts and permanent-identity protection. Removing, revoking, deleting or reassigning a registered article reservation via generic REX operations is prohibited. The department's existing manifest describes other reservations separately. Live MySQL and Apache integration remain to be verified before declaring production-ready.

## Photo caption ownership (2026-11-24)

PHOTOS owns photo descriptions (`photo_editorial.photo_description`) and their alt-text presentation. Article photo references remain `asset_id` / hero IDs. `ArticleService::getArticle()` hydrates image-section `caption` from PHOTOS through `ArticlePhotoCaptionService`, and `PublicArticleService::get()` retrieves the same current description for section `caption`, photo `caption` and image `alt_text` (with `photo_library.alt_text` only as a legacy fallback when there is no photo description). `article_sections.caption` has been removed from the ARTICLES persistence contract and must be dropped from the database after deploying the updated repository. Saving an article does not update PHOTOS captions; those must be edited in Photo Library. Text-only/non-photo section data is unchanged.

## Article Editor optional playlist draft (2026-11-26)

`Endpoints/ArticleDraftEndpoint.php` is the ARTICLES-owned admin-only POST adapter for `/api/v2/admin/articles/draft-from-playlist.php`. Request `{playlist_id: positive integer}`; success `{ok:true,draft:{title,type,dek,sections}}`; 400 invalid request, 404 missing playlist, 405 non-POST, 422 missing artwork-specific integration, 500 unexpected failure. Requires SYSTEM admin authentication at the API doorbell; this class deliberately does not authenticate itself. The endpoint never saves an article, allocates a slug/REX alias, publishes or calls MARK/PUB.

The endpoint uses `PLAYLISTS\Managers\PlaylistManager::getAdminPlaylist()` as PLAYLISTS' public admin service, and passes an ordered ingredient snapshot to `Services/ArticleDraftService::buildFromPlaylist()`. That deterministic service creates ARTICLES-format sections, without accessing other departments, saving, or invoking AI. Current playlist-only integration passes photo library IDs but does not enrich PHOTOS-owned notes/captions. Artwork editorial type returns 422 until ARTWORK, PALETTES and PHOTOS public reader interfaces are confirmed and wired. No interfaces or manifests in those departments were changed. The Article Editor already POSTs to the route and hydrates returned sections; Go does not auto-save.

The route doorbell must follow the actual installed article admin route bootstrap and SYSTEM guard. `api/v2/admin/articles/draft-from-playlist.php.example` is a **template only**; inspect a working sibling route before installing it.

## Playlist-based article save

`Services\ArticlePlaylistSaveService(PDO $pdo)::save(array $payload): int` requires a positive `source_playlist_id`, coordinates ARTICLES save and PLAYLISTS association in one transaction and rejects conflicting article IDs (`DomainException`). It preserves the existing ID when the UI confirms overwrite; it does not create a separate article. Admin `api/v2/admin/articles/save.php` delegates requests with `source_playlist_id` to this coordinator. `Endpoints\ArticleDraftEndpoint::handle(PDO $pdo)` reports `existing_article` before assembly unless `overwrite_confirmed=true`; draft preview itself remains read-only.

## Optional source playlist in Article Editor

Admin GET `/api/v2/admin/articles/source-playlist.php?article_id=...` returns `{ok:true,article_id,playlist_id}` with nullable playlist ID; 404 missing article, 409 conflicting multiple links. Admin POST `save.php` accepts optional `source_playlist_id` (positive playlist ID or explicit null). If absent, the current association remains unchanged. The ARTICLES coordinator `Services\ArticlePlaylistSaveService` saves article editorial fields and requests the PLAYLISTS owner to assign/change/clear the association in one transaction. A missing/null link is valid and does not delete the article. Conflict with another article is HTTP 409. Changing a link does not regenerate copy, and draft regeneration remains a separately confirmed operation.

## AI editorial import for artwork drafts (2026-12-03)

The SYSTEM-guarded artwork ZIP export supplies `article.json`, source materials and the ARTICLES prompt in `AI/Instructions/Artwork.md`. New exports include an `editorial_revision` fingerprint. Older exports keep working without that field. The sections array is authoritative for reading order. A revised document may retain, reorder, rewrite or remove text, heading or list sections and add new ones without IDs. The service validates heading levels and editorial field lengths, normalizes consecutive sort orders, and uses the existing section insert to allocate new IDs.

`POST /api/v2/admin/articles/ai-import.php` accepts `{action,article_id,document,revision?}`. `preview` validates the complete document against the current saved draft and returns the proposed fields, sections, revision and change counts, with no write. The editor loads that proposal for review. `save` requires the preview revision, locks the article, checks the current draft again, and commits editorial fields and section changes in one transaction. Concurrent changes invalidate the revision. Publication requires its own explicit action after saving.

Every existing photo, palette, embed or CTA section keeps its database ID and references. Embed and CTA bodies stay intact. Media sections can move without changing the underlying records. The import writes title, dek, meta description and article sections only. Article ID, slug, heroes, tags, playlist association, REX identity and aliases remain intact. Photo captions still come from PHOTOS. The artwork preview renders the saved order, including introductory, transitional and concluding copy, with the saved heading levels.

## Working article preview (2026-12-03)

The Article Editor opens **Preview** over its current working form. The editor stays mounted and retains its editable state when the preview closes. It submits ordered sections, including new sections without database IDs, along with the working hero, article details, CTA configuration and source playlist choice to the SYSTEM-guarded `POST /api/v2/admin/articles/preview.php`. An unsaved caption edit can appear in the working preview while the public renderer continues using PHOTOS captions.

`PublicArticleService::preview()` uses the same read-only photo, swatch and CTA assembly as the saved article API. The preview and public route share `ArticleContent` for layout, section order and heading levels. Working previews leave article rows, section IDs, associations and publication state untouched. Returning to the editor, editing or importing another revision, and opening Preview again builds a fresh preview from the working form.


### MARK search metadata

`Services/ArticleSeoService::apply(articleId, seoTitle, description)` is the ARTICLES entry point used by PUB for approved MARK Google recommendations. The caller supplies the existing article ID and nonempty metadata. ARTICLES locks the article, updates `seo_title` and `meta_description` together, and returns the article ID, current status and whether values changed. It preserves the editorial title, article sections, playlist association, REX registration, aliases and publication state. The public HTML head prefers `seo_title` and falls back to the editorial title. Apply migration `2026_12_05_001_mark_pub_handoff.sql` for the SEO and PUB identity columns.
