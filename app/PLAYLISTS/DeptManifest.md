UPDATED: 2026-11-26 11:44:37 PST

# PLAYLISTS — Department Manifest

## 1. Ownership and boundaries

`app/PLAYLISTS/`, namespace `App\PLAYLISTS`, owns playlist source content and its playback representations. This contract is verified against the repository on 2026-11-23; it does not certify deployed schema, production data, or access policy.

Owned records:

- `playlists`: title/type, nullable `editorial_type`, project/article references, active/public/retired state, slug, headline/page title/description, dek and landing copy, hero references, `indexable`, `published_at`, timestamps.
- `playlist_items`: authored slides, `order_index`, photo/palette/color-plan references, titles/subtitles/body, layout/transition/duration/title mode, active state, star/final/version/share-image/thumbnail flags, analyzer role, and audience/channel flags (`site`, `client`, `concept`, `showcase`, `yt`, `pin`). A channel flag is source metadata, not permission to publish to that channel.
- `playlist_sets`, `playlist_set_items`: curated sets, ordered playlist/nested-set membership, experience selection and presentation overrides.
- `player_experiences`: experience key, slide flag, palette-viewer key, parent REX experience, CTA page reference and active state.
- `playlist_slide_presets`: reusable editor insertion/presentation defaults.

`playlists.project_id` associates a playlist with a PROJECTS record. `playlists.article_id` associates a source playlist with an ARTICLES record; multiple playlists can reference the same article. There is no verified uniqueness guarantee. `projects.playlist_id` is a separate PROJECTS-owned primary-playlist reference and must not be confused with `playlists.project_id`.

`type`, `editorial_type`, and player experience keys have different meanings. The manager accepts editorial_type as string/null, preserves omission, and does not enforce an enum. Do not copy the old eight-value enum claim into application policy: current consumers also recognize `artwork`; live column constraints were not inspected.

PLAYLISTS does **not** own article content/publication, artwork metadata or interpretation, project records, Photo Library originals/crops/editorial text, saved palettes/PV content, CTA definitions, REX identities/aliases/publication locks, SYSTEM authentication, ANA events, or PUB analysis/approval/channel dispatch. Consumers should call the verified interfaces below instead of duplicating playlist queries or mutation rules. Missing capabilities belong in PLAYLISTS through an approved extension. Existing read-only composition joins are documented exceptions permitted by SystemManifest, not a second authoritative policy.

## 2. Architecture and data flow

There is no `Controllers/` layer in this department. Do not invent an ArticleController-style playlist controller.

| Location | Implemented responsibility |
|---|---|
| `Endpoints/` | HTTP parsing/status/response adapters for playlist metadata/items, sets/members, player experiences and presets. Admin doorbells integrate SYSTEM authentication. |
| `Managers/PlaylistManager.php` | Admin metadata validation and slug handling; item-save coordination with PHOTOS and REX; guarded playlist deletion; public-discovery toggle. |
| `Repos/PdoPlaylistRepository.php` | Playlist/item SQL, entity hydration, metadata/landing projections, association discovery and slide selection. PDO injected; raw reads are not authorization checks. |
| `Repos/PdoPlaylistSetRepository.php` | Set/member persistence and hydration. |
| `Repos/PdoPlayerExperienceRepository.php` | Experience configuration persistence/hydration and CTA-page validation. |
| `Repos/PdoSlidePresetRepository.php` | Preset persistence. |
| `Repos/PdoPlaylistItemPaletteRepository.php` | Item/project context and saved-palette assignment. |
| `Services/PlaylistExperienceService.php` | Experience-specific playback plan, photo delivery, PV navigation, CTA composition, share metadata and start-position resolution. |
| `Services/PlaylistLandingService.php` | Slug generation and legacy website landing view model. |
| `Services/PlaylistSetService.php` | Admin/public set composition, membership validation and next-playlist selection. |
| `Services/SlidePresetService.php` | Validated preset writes and editor-facing projection. |
| `Services/PlaylistPhotoLibrarySyncService.php` | Normalizes slide photo references through existing photo services; explicit maintenance backfill. |
| `Entities/` | `Playlist` contains ID/type/title, metadata and `PlaylistStep[]`; steps hold `PlaylistItem[]`. Item fields carry presentation/media references, including legacy-named fields retained for compatibility. `PlayerExperience`, `PlaylistSet`, `PlaylistSetItem` represent configuration/membership. |

Normal admin flow: SYSTEM guard → department endpoint → manager/service → repository. Item save normalizes photo references, persists the submitted item set, then calls `REX\Services\RexPlaylistExperienceSyncService::syncPlaylist()`. The manager owns a transaction only when none is already active; failures roll back its own transaction. Item persistence updates/inserts supplied rows, assigns sequential ordering, and deletes omitted rows: it is replacement semantics, not a partial patch.

Playback flow: existing REX/player adapter → `PlaylistExperienceService` → experience/playlist repositories → PHOTOS/PALETTES/REX/CTA collaborators → player-ready array. Entities alone are not public response contracts. Raw `getById()` selects a record without testing playlist active/public/indexable state. Discovery eligibility and reservation access must be applied by the appropriate public boundary.

## 3. Verified interfaces

Paths below are relative to `app/PLAYLISTS/`. Unless stated otherwise constructors take `PDO $pdo`; database errors propagate. Empty results mean no matching data, not proof that a caller has authorization.

### Admin orchestration — `Managers/PlaylistManager.php`

| Method | Contract |
|---|---|
| `listAdminPlaylists(): array` | Non-retired metadata rows; inactive/private playlists remain available to editors. |
| `listAdminPlaylistsByProjectId(int $projectId): array` | Non-retired metadata for the association; invalid ID → `[]`. |
| `getAdminPlaylist(int $playlistId): ?array` | `{playlist: row, items: rows}`; invalid/missing ID → null. Item reader currently selects active rows. |
| `saveAdminPlaylist(array $payload): array` | Returns `{playlist_id:int, project_id:?int, slug:string}`. Requires nonblank title/type. Positive playlist_id updates; otherwise inserts. Omitted project_id preserves an existing association; null/zero/blank detaches. Omitted editorial_type preserves it; explicit null clears it; non-string/non-null throws `InvalidArgumentException`. Generates a unique slug when needed. Other metadata fields use full-save defaults, not general PATCH semantics. |
| `saveAdminItems(int $playlistId, array $items): array` | Positive ID required; replaces items and synchronizes REX in the coordinated transaction. Returns `{rex_sync: array}`; errors propagate/roll back when owned. |
| `deletePlaylist(int $playlistId): bool` | Invalid ID throws; missing playlist → false. REX deletion gate runs before deleting items/playlist. Protected reservations reject deletion and roll back. Retains PV objects. Reservation lookup is currently limited to 500. |
| `setPublic(int $playlistId): ?array` | Sets is_public=1 and returns playlist_id/title/is_active/is_public; invalid/missing → null. Does not activate, index, publish an article, create a REX or stamp published_at. |

Playlist `published_at` is editable landing metadata, normalized by metadata save. It is **not** the immutable first-publication timestamp contract implemented by ARTICLES. Saving metadata does not dispatch PUB work.

### Source and association reads — `Repos/PdoPlaylistRepository.php`

| Method | Return and eligibility |
|---|---|
| `findArticleSources(int $articleId): array` | All `{playlist_id, editorial_type}` associations, ordered by playlist ID. Invalid ID/no match → `[]`. No public/active/retired filter; callers must detect ambiguity. |
| `findArtworkArticleCandidates(array $artworkPhotoIds): array` | Map `artwork photo ID => distinct candidate article IDs`. Positive unique input IDs only. Requires active/public/indexable/non-retired playlists and active site slides referencing the artwork directly or a design photo whose inspiration_photo_id matches. Does **not** decide article publication or select one article. |
| `findPublicForArtworkPhoto(int $artworkPhotoId, string $slideFlag): array` | Map keyed by playlist ID with `{playlist_id,title,photo_ids}`. Active/public/indexable/non-retired playlists containing a matching artwork/design slide. Returns all selected positive photo IDs for each candidate, in slide order, for consumer context verification. Invalid photo ID/no candidates → `[]`. `public`/`full_palette` alias `site`; unsupported flag throws `DomainException`. Does not supply/validate REX or resolve artwork ambiguity. |
| `getAdminRowById(int $playlistId): ?array` | Metadata including editorial_type and hero enrichment; missing → null. Not a public filter. |
| `listAdminRows(): array`; `listAdminRowsByProjectId(int $projectId): array` | Non-retired admin rows; project method returns `[]` for invalid ID. |
| `getAdminItemRows(int $playlistId): array` | Active item rows ordered by order_index; empty when none. |
| `getActivePublishingSlides(int $playlistId): array` | Active slide rows plus joined photo fields, ordered by order_index; no audience/channel filter and no parent-publication gate. Invalid ID/no slides → `[]`. Intended for authenticated neutral PUB preparation. |
| `getPublicActiveSlides(int $playlistId): array` | Active `site=1` slide rows plus photo fields, ordered by order_index. Invalid/no match → `[]`. Despite its name it does **not** validate the parent playlist's public/indexable state. |
| `getById(string $playlistId, string $venue='site'): ?Playlist` | Missing record → null; otherwise Playlist with one `all` step and selected active items, possibly empty. Venue chooses the slide selection flag. Not an access gate. |
| `getCoverTitle(int $playlistId): string` | First nonblank active cover-image title by order_index then item ID; independent of experience flags. No matching title → `''`. |

Mutation primitives: `saveAdminRow(int $playlistId, array $row): int`, `setProjectId(int $playlistId, ?int $projectId): void`, `setPublic(int $playlistId, bool $isPublic): void`, `saveAdminItems(int $playlistId, array $items, callable $normalizeItem): void`, `deleteItemsByPlaylistId(int $playlistId): int`, `deleteById(int $playlistId): int`. Application mutations should use manager coordination rather than bypass photo/REX effects. No owner-provided article-assignment mutation exists yet.

Maintenance interfaces: `listItemRows(?int $playlistId=null): array`, `listSavedPaletteReferencesByPlaylist(?int $playlistId=null): array`, `updateItemImageReference(int $playlistItemId, string $imageUrl, ?int $photoLibraryId): void`. These are reference inspection/repair primitives, not public discovery APIs.

### Playback, website and configuration

- `Services/PlaylistExperienceService::buildPlaybackPlanFromPlaylistExperience(int $playlistId, string $experienceKey, ?string $sourceAttribution=null, ?int $start=null, ?array $startTarget=null, ?string $reservationToken=null): array`. Public/showcase use the playlist path; other experiences use project context when associated, otherwise the playlist path. Returns identity/title/type, items/total_items, start_index/start_target, CTAs, experience/PV configuration, share metadata, navigation and display flags. Showcase suppresses palette interactions. Missing playlist/project, invalid/inactive experience or invalid project attachment throws; an empty selected item collection can produce an empty plan. `getLastTiming(): array` exposes diagnostic timing.
- `buildPlaybackPlanFromProjectExperience(int $projectId, string $experienceKey, ?string $sourceAttribution=null, ?int $start=null, ?array $startTarget=null, ?string $reservationToken=null, ?int $playlistId=null): array`. Resolves project/attached playlist; requires an attached playlist and supported experience. PROJECTS supplies project context; PLAYLISTS builds the plan.
- `Repos/PdoPlayerExperienceRepository::listAll(): array`, `getById(int $id): ?PlayerExperience`, `getByExperienceKey(string $experienceKey): ?PlayerExperience`, `save(array $payload): int`. Key lookup trims/lowercases; blank/missing → null. Lookup may return an inactive entity; consumers must check isActive. Configuration validates its existing keys and CTA references.
- `Repos/PdoPlaylistRepository::findSeoLandingBySlug(string $slug): ?array`, `findSeoLandingByPlaylistId(int $playlistId): ?array`, `listSeoLandingPages(): array`, `listPublicPlayerPages(): array`: legacy landing/player projections require active/public/indexable playlists, with additional legacy instance/slug selection. Not equivalent to REX eligibility; do not assume the newer retirement filter is universal. `findWatchPlaylistInstanceIdBySlug(string $slug): ?int` is explicitly legacy.
- `Services/PlaylistLandingService(PdoPlaylistRepository $playlistRepo)::generateSlug(string $value, ?int $excludePlaylistId=null): string`, `buildLandingViewModel(array $row, string $origin): array`. View model derives headline/page-title/description, hero, canonical `/playlists/{slug}`, and legacy watch URL (empty without an eligible instance reference). `slugify(string): string` falls back to `playlist`; repository `slugExists(string, ?int=null): bool` / `generateUniqueSlug(string, ?int=null): string` handle uniqueness. `findIdBySlug(string $slug): ?int` is lookup, not public authorization.
- `Services/PlaylistSetService::listSets(bool $includeRetired=false): array`, `getSet(int $setId): ?array` (`{set,items}`), `getPublicSet(?int $setId=null, ?string $handle=null, bool $marketingOnly=false): ?array`. Missing/retired set → null; eligible set can have no members. Public membership requires active/public playlist and matching experience REX; marketingOnly additionally requires indexability, public/showcase experience and non-revoked REX. `saveSet(array $payload): PlaylistSet`, `replaceItems(int $setId,array $items): void` validate/persist; `nextPlaylist(int $setId,int $currentPlaylistId): ?array` returns next eligible member, null at end/empty, first member when current is absent.
- `Services/SlidePresetService::listPresets(bool $includeDisabled=true): array`, `listEditorPresets(): array`, `getEditorPreset(string $presetKey): array`, `savePreset(array $payload): array`. Missing named preset throws; editor list includes only enabled presets.
- `Repos/PdoPlaylistItemPaletteRepository::getContext(int $playlistItemId): ?array`, `setSavedPaletteId(int $playlistItemId, ?int $savedPaletteId): void`: item/project context (invalid/missing → null), palette reference assignment. Palette content remains PALETTES-owned.
- `Services/PlaylistPhotoLibrarySyncService::normalizeItemForSave(array $item): array` returns normalized photo_library_id/image_url. `backfill(?int $playlistId=null, bool $apply=false): array` returns a maintenance report; apply=true can update references/create photo records through existing photo collaborators. Never invoke it as a read-only discovery operation.

## 4. Consumer contracts and HTTP boundaries

| Consumer | Actual integration and responsibility |
|---|---|
| ARTWORK `Services/ArtworkPageService.php` | `findArtworkArticleCandidates()` supplies IDs; ARTICLES `getPublishedArticle()` checks publication; ARTWORK exposes an article only when exactly one published candidate remains. `findPublicForArtworkPhoto()` uses the public experience slide flag; ARTWORK verifies one coherent artwork context and an existing active, non-revoked public REX before exposing links. Neither lookup creates tokens. |
| ARTICLES `Services/PublicArticleService.php` | `findArticleSources()` supplies all source associations. Exactly one can provide an implicit slideshow destination; REX provides the active public URL. Explicit CTA destinations/overrides remain consumer-owned. ArticleAIExportEndpoint still uses its own source SQL (gap below). |
| PUB `Analyze/Sources/PlaylistSourcePreparer.php` | Calls getAdminRowById/getActivePublishingSlides; missing playlist rejects preparation. Adds PHOTOS full records/editorial data and PALETTES/REX linked-PV information. Returns neutral source_type/source_id/title/editorial_type/items/linked_pvs. PUB analyzers choose channel participation; PLAYLISTS does not filter this collection by pin/yt. |
| PROJECTS | Manager exposes project-scoped lists and repository exposes setProjectId, but current PdoProjectRepository separately queries playlist associations. Project primary reference and project data remain PROJECTS-owned. Project photo composition uses playlist/item references. |
| REX/player/POD | REX resolvers and sync services use repositories/experience service; `/api/v2/player-playlist.php` adapts player requests. POD consumes playlist entities and experience configuration. REX owns stable URLs, resolution and publication locks; player owns rendering/timing; PLAYLISTS owns source order and playback plan composition. |
| Website | `playlists/index.php` uses landing repository/service. Playlist sets power curated picker/marketing collections. REX sitemap/indexing owns URL composition and calls its existing eligibility logic. |

SYSTEM-authenticated doorbells under `/api/v2/admin/`: `playlists/{list,get,save,delete,set-public}.php`, `playlist-items/save.php`, `playlist-sets/{list,get,save}.php`, `playlist-set-items/{list,save}.php`, `player-experiences/{list,save}.php`, `playlist-slide-presets/{list,save}.php` delegate to corresponding department Endpoints. Metadata get exposes playlist/items; save returns ok/playlist_id/slug. Preserve these contracts.

Public `/api/v2/playlist-sets/get.php` and compatibility `/api/v2/playlist-instance-sets/get.php` both delegate to `PlaylistSetGetEndpoint`. The compatibility URL does not imply active instance-set ownership. `/api/v2/player-playlist.php` remains an older substantial orchestration adapter, not a thin department endpoint. Admin project-palette and photo-backfill adapters also contain orchestration. Authentication belongs to SYSTEM; a repository method does not authenticate its caller.

Dependencies include PHOTOS delivery/reference services, PALETTES PV services and legacy palette repositories, shared CTA repository, PROJECTS context, REX graph/resolution, and ARTICLES `ArticleLinkService::hydrate()` for publication-safe article CTAs. Legacy `App\Services\PhotoLibraryService`, playlist-instance/landing code and `YoutubeVideoExperienceService` remain compatibility dependencies, not instructions to rebuild retired systems.

## 5. Gaps and proposed improvements — not implemented

1. **Association writes cross ownership.** `PUB/Repos/PdoPubAssetRepository::markArticleCreated()` directly updates playlists.article_id; its article publication coordinator also locks/reads playlist linkage. ARTICLES' AI export duplicates the source query despite findArticleSources. Proposed: extend PLAYLISTS with a coordinated association mutation/validation contract, then migrate callers, preserving PUB receipts, uniqueness/ambiguity behavior and shared transactions. No such mutation is currently callable.
2. **Duplicate class location.** `app/PROJECTS/Repos/PdoPlaylistItemPaletteRepository.php` declares the PLAYLISTS namespace/class also present in the proper PLAYLISTS path. Verify all autoload/manual includes before retiring the stray copy; do not assume it is an independent PROJECTS service.
3. **Direct SQL and lifecycle writes.** PROJECTS repositories read playlist membership/usage; REX indexing/sitemap/linkers/sync read playlist tables; SAS PdoRexPlaylistRepository, PALETTES PV repositories, shared reporting/landing repositories and `api/v2/playlist-color-search.php` also join them. PHOTOS replacement/lifecycle paths rewrite playlist references; legacy RetireService manages retirement. Some are legitimate composition/lifecycle coordination, but their owner boundaries and transaction guarantees need explicit interfaces. Reuse current PLAYLISTS methods where sufficient; propose missing methods rather than copying SQL. Do not move foreign-owned content into PLAYLISTS.
4. **Eligibility differs by use case.** Raw entity/slide readers do not validate parent publication; artwork discovery checks retirement while older landing/set/player paths apply different predicates. Indexability is not access authorization; public discovery is not a blanket client/private access grant. Proposed owner-led review across PLAYLISTS/REX/SYSTEM should reconcile documented policies without breaking existing private links. Verify active/public/retired/indexable combinations and every experience.
5. **Legacy/HTTP concentration.** Large repository and experience service retain schema probes, legacy field names and cross-domain hydration; player-playlist and compatibility adapters retain business orchestration. Incrementally move proven orchestration behind owning endpoints, preserving URLs, response shape, timing/start/PV/CTA behavior. No broad rewrite or controller scaffold is authorized.
6. **Publication/date semantics and project relationships.** Playlist metadata saves can replace published_at and default omitted flags; they do not share ARTICLES' immutable date lifecycle. Dual project references and deletion's 500-reservation cap need targeted consistency/lifecycle review. Preserve existing behavior until an approved change defines the replacement contract.

## 6. Verification and history

2026-11-23: expanded the existing partial manifest into this source-verified contract. Only this document changed; no schema/data/code/deployment operations and no production inspection. Verified signatures, SQL predicates and consumers directly; no tests were executed for this documentation-only update.

Existing regression evidence to use for future changes: `api/tests/ArtworkPlaylistTest.php`, `ArtworkCtaTest.php`, `PlayerExperienceServiceTest.php`, `ShowcaseExperienceTest.php`, `PlaylistSetExperienceTest.php`, `PlaylistThumbsResolverTest.php`, `PlaylistCoverShareTitleTest.php`, `PlaylistViewerTargetsTest.php`, `ProjectPhotosPlaylistTest.php`, `SASPlaylistTest.php`; `scripts/test-playlist-editorial-type.php`, `test-pub-photo-collection.php`, and player/admin browser checks. These filenames identify available checks, not a claim that they certify current production. Future validation should cover ambiguity, publication eligibility, ordering/replacement, missing/inactive experiences, PHOTOS/PV references, protected deletion and transaction rollback.

Previously implemented behavior retained in this contract: optional editorial_type metadata support; artwork association discovery; manager-coordinated REX sync/deletion; publication-safe article CTA hydration. Proposed work above remains unimplemented by this audit.

## Article association service window

`Managers\PlaylistManager(PDO $pdo)::linkedArticleForUpdate(int $playlistId): ?int` requires an active caller transaction, locks the existing playlist row and returns its `article_id` or null; absent playlist raises `OutOfBoundsException`. `associateArticle(int $playlistId, int $articleId): void` requires the same transaction, links only when empty or already linked to that ID, and raises `DomainException` for conflicting associations. The caller owns commit/rollback. `getAdminPlaylist()` includes the existing `playlist.article_id` field. ARTICLES may use this window for coordinated saves; PLAYLISTS owns the association.

## Article source association (public service window)

`Managers\PlaylistManager(PDO $pdo)::sourcePlaylistForArticle(int $articleId): ?int` returns one linked playlist ID or null; throws `DomainException` on multiple links. `setArticleSource(int $articleId, ?int $playlistId): void` changes/clears an optional article source, requires an active caller-owned transaction, rejects a playlist associated with another article and multiple existing links. Uses `playlists.article_id`; does not alter editorial content. Other departments must use this manager for association writes.
