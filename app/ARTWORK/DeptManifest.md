UPDATED: 2026-11-26 10:59:24 PST

# ARTWORK — Department Contract

## Ownership and boundaries

ARTWORK owns artwork metadata in `photos_artwork` (one row per `photo_library_id`), art-study retrieval, contextual study destinations and artwork-only discovery records. Editable fields are `artist`, `artist_last`, `official_title`, `display_title`, `year`, `circa`, `medium`, `museum`, `source_url`, `historical_notes`, `color_analysis`. `artist_last` is explicitly entered, not inferred from `artist`. Returned metadata includes artwork/photo IDs and timestamps.

PHOTOS owns photo identity, classification, files, crops, visibility flags, editorial photo text and inspiration relationships. PALETTES owns paint palettes/membership; COLORS owns color data; PLAYLISTS owns playlist/article associations; ARTICLES owns article content/publication; REX owns destinations; GALLERY owns mixed discovery and presentation. Metadata edits/deletion do not change photos, crops or palettes. Creating metadata neither changes a photo to `art` nor grants public visibility. Full art-study images preserve the entire composition; gallery thumbnails may use PHOTOS crops.

## Public service window

Classes are in `App\ARTWORK\Services`, constructed with `PDO $pdo`. Metadata operations are administrative/internal and do not authenticate callers. Use SYSTEM authorization at the calling boundary. Returned text/URLs are metadata, not trusted HTML.

### ArtworkService

| Method | Contract |
|---|---|
| `findById(int $artworkId): array` | Metadata row; invalid positive-ID requirement throws `InvalidArgumentException`, missing artwork `OutOfBoundsException`. No public visibility filter. |
| `findByPhotoId(int $photoLibraryId): ?array` | Metadata or null when an existing photo has no artwork row. Invalid ID throws `InvalidArgumentException`; missing photo `OutOfBoundsException`. |
| `list(int $limit = 100, int $offset = 0): array` | Admin metadata rows, descending artwork ID; limit 1–500 and nonnegative offset required. Empty results `[]`; invalid pagination throws `InvalidArgumentException`. |
| `create(int $photoLibraryId, array $fields): array` | Existing photo plus at least one allowed metadata field; returns created row. Duplicate association throws `DomainException` (database uniqueness also guards races). |
| `update(int $photoLibraryId, array $fields): array` | Partial update by **photo ID**, returns metadata. Requires nonempty allowed fields and existing photo/artwork. |
| `delete(int $photoLibraryId): void` | Deletes metadata only, by **photo ID**; missing photo/artwork throws `OutOfBoundsException`. |
| static `studyUrl(int $artworkId): string` | `/inspired-by/{artwork_id}`; nonpositive ID throws `InvalidArgumentException`. Formatting only, not a visibility check. |
| `publicStudyUrlForPhotos(array $photoIds): ?string` | Resolves explicit art-photo or design-inspiration links to one public study. Missing metadata, multiple artwork candidates or unavailable destination gives null; no title/tag guessing or writes. Used by PLAYLISTS CTA composition. |

Create/update reject unknown fields or invalid values with `InvalidArgumentException`; text is string/null, year integer/null (0–65535), circa 0/1 and not null. Photo identity and timestamps are not editable fields. Operations use the supplied PDO without owning a transaction; database failures propagate.

### ArtworkPageService

- `get(?int $artworkId = null, ?int $photoLibraryId = null): array`: at least one positive ID; positive artwork ID takes precedence. Returns `{artwork,photo,paint_approximations,inspired_designs,playlists}`. Invalid input throws `InvalidArgumentException`; missing metadata or unavailable artwork `OutOfBoundsException`.
  - `photo` and each inspired design: `{photo_library_id,title,image_url,alt_text,palette_id}`. Image URLs are safe local original-file paths (empty if unsafe); optimized delivery/enlargement remains PHOTOS-owned.
  - `paint_approximations`: null without a palette association; otherwise `{palette_id,members}` with PALETTES display Swatch arrays, possibly empty.
  - `playlists`: `[{playlist_id,title,rex_url}]`, empty if no eligible unambiguous public playlist/active Public REX. Does not reserve tokens or alter associations.
- `listGallery(): array`: up to 500 newest artwork-only `art-swatch` rows: `{id,item_type,artwork_id,article_id,photo_library_id,display_title,official_title,title,artist,artist_last,photo_url,crop_x,crop_y,crop_width,crop_height}`. `id` is `art_{artwork_id}`; geometry is nullable normalized PHOTOS swatch geometry. `article_id` is set only for one distinct published article associated through qualifying PLAYLISTS records, otherwise null. Empty result is `[]`.

These are read-only composition services, not private-artwork preview APIs. Existing public art discovery/detail eligibility is art classification, Gallery flag, active and non-retired; gallery rows additionally require a nonempty source path. Inspired-design retrieval excludes client-associated rows. These filters are **not identical** to PHOTOS signed-image/public-delivery checks: artwork reads do not currently apply its client/permission gates, and inspired-design reads do not apply its permission gate.

### HTTP entry points

- `/api/v2/admin/artwork/index.php` → static `Endpoints\ArtworkEndpoint::handle(PDO $pdo): void`, protected by SYSTEM/admin doorbell. GET `action=list` takes limit/offset and returns `{ok:true,items}`; GET `action=get` takes artwork or photo ID and returns `{ok:true,artwork}` (nullable by photo). POST JSON create/update takes `photo_library_id,fields`; delete takes photo ID. Create returns 201, other successes 200. Invalid input 400, missing 404, duplicate 409, unexpected failure 500, unsupported HTTP method 405.
- `/api/v2/artwork/page.php` → static `Endpoints\ArtworkPageEndpoint::handle(PDO $pdo): void`, public GET. `action=list` returns `{ok:true,items}`; otherwise `artwork_id` or `photo_library_id` returns `{ok:true,data}` using the service payload above. Invalid input 400, unavailable 404, unexpected failure 503, non-GET 405.

## Dependencies and existing boundary exceptions

PALETTES `PaletteService::getSwatches()` supplies display colors. PHOTOS repository readers `findById`, `findPublicArtworkPhoto`, `listPublicInspiredDesigns` supply current photo records/filters. PLAYLISTS repository readers `findPublicForArtworkPhoto`, `findArtworkArticleCandidates` and `PdoPlayerExperienceRepository::getByExperienceKey('public')` supply associations and experience selection. ARTICLES `PdoArticleRepository::getPublishedArticle()` supplies publication eligibility; REX `findActiveByResourceIds()` supplies existing destinations. These are existing implementation dependencies, not additional ARTWORK interfaces or a transfer of ownership.

ARTWORK's bounded read-only joins with `photo_library`/`photo_crops` compose discovery/context records and remain permitted under SystemManifest. Consumers request the service outputs above rather than duplicating contextual resolution. Existing direct repository reads remain transitional coupling; the public-eligibility differences stated above are material to callers and are not silently unified by this contract. No new writer, gallery engine, palette store, alias mechanism or publication rule is supplied here.
