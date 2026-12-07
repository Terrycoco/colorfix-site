UPDATED: 2026-12-03 11:40:01 PST

# PHOTOS — Department Contract

## Ownership and boundaries

PHOTOS owns canonical `photo_library` identity and metadata, source-image upload/replacement/lifecycle, direct `palette_id` and `inspiration_photo_id` associations, `photo_editorial`, non-destructive `photo_crops`, optimized derivatives, and image-delivery access. Use `photo_library_id`, not retired feature-specific photo IDs. Crop coordinates are fractions of original image dimensions; originals are not rewritten by cropping.

PALETTES owns palettes/members and PV presentation relationships; ARTWORK owns artwork metadata; PROJECTS owns project relationships; GALLERY owns gallery selection/composition; PUB owns production media and distribution. PHOTOS stores photo visibility/permission flags and enforces its delivery rules, not a replacement Gallery or publication workflow. `art`, `art_inspired`, and general-reference `inspiration` classifications do not themselves create metadata, palette links, or publication rights. Palette Sets and legacy mask/base/variant pipelines are not alternative interfaces.

## Public service window

Names below are relative to `App\PHOTOS`; service files are in `Services/`. Unless specified otherwise, construct services with `PDO $pdo`. Administrative/internal operations do not authenticate callers: supply the established SYSTEM authorization context. Do not expose internal photo/editorial snapshots as public responses.

### Search, editorial and relationships

| Interface | Inputs, result and obligations |
|---|---|
| `PhotoLibraryListService::list(array $queryParams, array $options = []): array` | Admin photo rows with IDs, metadata, paths, client/permission and palette fields. Query keys: `q`, `source_type`, `client_id`, `palette_id`, `include_inactive`, `inactive_only`, `missing_tags`, `sort`, comma-separated `photo_library_ids`, `limit`, `offset`. Limit defaults to 100, capped at 300. `q` searches titles/tags/paths/clients/IDs; exact numeric IDs have special lookup semantics. Internal options `exclude_art`, `active_only` support the ARTWORK picker. Empty results are `[]`. |
| `PhotoEditorialService::get(int $photoId): array` | Editorial row: photo ID, `design_notes`, `refined_commentary`, `photo_description`, timestamps. Existing photo without editorial returns null-valued fields. Invalid/missing photo throws `InvalidArgumentException`. |
| `PhotoEditorialService::getMany(array $photoIds): array` | Sparse ID-keyed editorial rows, missing rows omitted; read-only internal collection for article assembly/analysis. |
| `PhotoEditorialService::save(int $photoId, array $fields): array` | Requires all three editorial keys, each string or null; returns saved row. Missing/invalid fields or photo throw `InvalidArgumentException`. Does not generate writing. |
| `PhotoMarketingSourceService::get(int $photoLibraryId): ?array` | Photo metadata projection plus editorial `photo_description`; null for absent photo. MARK consumer; no public-eligibility filtering. |
| `PhotoInspirationService::setInspiration(int $photoId, int $artworkPhotoId): array` / `removeInspiration(int $photoId): array` | Returns `{photo_library_id,inspiration_photo_id}`. Design must exist and not be `art`; target must be a distinct existing `art` photo. Invalid input throws `InvalidArgumentException`. Reassignment/removal changes only the inspiration link; joins caller transaction if present. |
| `PhotoInspirationService::getInspiredDesigns(int $artworkPhotoId): array` | Admin reverse lookup; validates an existing art photo, otherwise `InvalidArgumentException`. Not a public visibility filter. |
| `PhotoInspirationService::searchDesigns(string $query, int $limit = 40): array` | Admin candidate search over active non-art photos through canonical Photo Library search; fewer than two trimmed characters gives `[]`, limit clamped 1–40. |
| `PhotoInspirationService::getPublicInspiration(int $photoId): ?array` | `{room,artwork_photo}` for an explicit `art_inspired` → `art` pair with local paths, both eligible under `PhotoDeliveryService::isPublic`; otherwise null. |
| `PhotoPaletteAssociationService::attach(int $photoId, int $paletteId, bool $replace = false, ?bool $gallery = null): array` | Returns attached photo. Enforces one Main photo per palette; `replace=true` detaches other Main associations, retaining images. Optional gallery flag updates this photo. Missing IDs throw `InvalidArgumentException`, conflicting Main photo `DomainException`. Requires no active transaction (`LogicException` otherwise). |

### Crops and delivery

Construct `PhotoCropService(Repos\PdoPhotoCropRepository $repository)`; that repository takes PDO.

- `presets(): array` returns the keyed preset registry; `preset(string $type): array` returns `{label,width,height,default}`. Types: `swatch`, `yt_landscape`, `yt_portrait`, `square`, `pinterest`; unknown type throws `InvalidArgumentException`.
- `getCrop(int $photoLibraryId, int $imageWidth, int $imageHeight, ?string $type = null): array` returns photo ID, crop type, `is_custom`, boolean `use_for_playlist`, and normalized `crop_x/crop_y/crop_width/crop_height`. With no saved row it returns centered geometry and an unchecked playlist flag. The default type is `yt_landscape`.
- `getPlaylistCrop(int $photoLibraryId, int $imageWidth, int $imageHeight): ?array` returns the selected saved crop with its existing preset and normalized geometry, or null when no crop is selected.
- `centerCrop(int $imageWidth, int $imageHeight, ?string $type = null): array` returns those four geometry fields without writing.
- `saveCrop(int $photoLibraryId, string $type, array $crop, int $imageWidth, int $imageHeight): array` validates bounds and pixel-space aspect ratio, stores an override, returns `getCrop()` shape. `resetCrop(int $photoLibraryId, string $type): void` removes it. Invalid geometry/IDs/types throw `InvalidArgumentException`. Caller supplies trusted original dimensions and edit permission. The HTTP crop endpoint also invalidates derivatives; direct callers needing invalidation use the operation below.

The **Use For Playlist** checkbox applies to the photo wherever it appears in a playlist. `photo_crops.use_for_playlist` stores `1` for the selected row and `NULL` for unchecked rows. The unique key `uq_photo_crops_playlist_selection` on `(photo_library_id, use_for_playlist)` enforces one selection per photo. Apply `2026_12_03_001_set_playlist_crop_on_photo_crops.sql` before deploying this feature.

The admin crop endpoint at `/api/v2/admin/photo-library/crop.php` accepts an optional boolean `use_for_playlist` on `action=save`. Sending `true` selects that crop and clears any previous selection. Sending `false` clears the selection if it belongs to the crop being saved. Omitting the field preserves the current choice. Reset deletes the crop row and clears its selection if it was checked. The **Original (full photo)** format previews the uncropped image and requires **Use For Playlist** to be checked before saving. The dialog sends `action=use_original` with `use_for_playlist=true`; this clears the playlist selection and keeps all saved crops. The endpoint locks the source photo row, commits the change, then invalidates derivatives.

`PdoPhotoCropRepository::findPlaylistCrop()` reads the selected row. `find()` and `findAllForPhoto()` expose the stored flag alongside crop geometry. `setPlaylistUse()` requires the caller's transaction, a lock on the source photo row, and an existing saved crop of the requested type.

`PhotoDeliveryService` has static methods:

- `thumbnailUrl(int $photoId, int $width = 320, string $crop = 'original'): string`: unsigned `/api/v2/image-thumb.php` URL; endpoint still checks access.
- `url(int $photoId, string $sourcePath, int $width = 1920, string $crop = 'original'): ?string`: signed, path-bound URL with `fit=inside`. Issue only from an already-authorized response. Returns null for invalid ID, empty path, or signing key shorter than 32 characters. Capability expires within 24 hours; path replacement invalidates it, but visibility revocation can wait for expiry.
- `isPublic(array $photo): bool`: Gallery flag set, no client, active/non-retired, permission neither requested nor declined. This is photo-delivery eligibility, not a universal Gallery query policy.
- `authorized(array $photo, array $query, bool $admin, ?int $now = null): bool`: accepts admin, public eligibility, or a valid capability; `$query` supplies `expires/signature`.

`PhotoThumbnailService::get(int $photoId, int $width, int $quality, string $root, string $cropType = 'swatch', string $fit = 'width'): array` returns `{path,mime,is_custom,optimized}` and fallback `requires_crop`. Root is the local document root; supported fit modes are `width` and `inside`. Produces bounded WebP/PNG derivatives without upscaling; optimized dimensions cap at 1920px. Only saved crop overrides are rendered; absent overrides preserve composition. `original` bypasses crops. The delivery alias `playlist` uses the selected saved crop at its own aspect ratio, or the original framing when no crop is selected. Invalid arguments throw `InvalidArgumentException`, unavailable sources `OutOfBoundsException`; conversion/resource/color-management/lock failures can return original bytes with `optimized=false`. This service does not authorize access. Static `invalidate(int $id, string $root): void` removes derivatives, not originals.

`GET/HEAD /api/v2/image-thumb.php` delegates to `Endpoints\PhotoThumbnailEndpoint::handle(PDO $pdo, string $root): void`, checks access before cache access, and reports `X-PHOTOS-Optimized`. Original fallback can be HTTP 200; fallback requiring an unapplied custom crop is 503. Invalid input is 400, unavailable/unauthorized source 404. Conditional requests can return 304. Direct cache-directory web access must remain blocked. Full artwork display uses `original`/`inside`; saved gallery crops remain separate.

### Upload, replacement and lifecycle

- `PhotoLibraryUploadService::upload(array $post, array $uploads, string $root): array`: multipart `photos[]` plus `source_type`; returns `{ok:true,items,photos}` (same item list: photo/asset IDs, path, title, client/palette IDs). Supports saved-palette Main, progression, article, pin, client, art, art-inspired and inspiration uploads. Saved-palette upload needs an available valid palette and one image; client upload needs `client_email`. Creates files/library/asset records and queues alt text. Invalid upload/input throws `InvalidArgumentException`; filesystem failures may throw `RuntimeException`.
- `PhotoUploadService::fromPdo(PDO $pdo): self` (static), then `upload(array $file, array $metadata = []): Entities\PhotoEntity`: single multipart image with mandatory `tags`, optional title/alt metadata; creates an `extra_photo`, asset association and alt-text work. Entity `toArray(): array` returns `{photo_library_id,image_url,file_path,title}`. Invalid input throws `InvalidArgumentException`; storage failures `RuntimeException`.
- `PhotoReplacementService(PDO $pdo, string $root)::replace(int $id, string $source, array $metadata = []): array`: local JPG/PNG/WebP source, optional nonblank title/tags/alt_text. Returns refreshed photo plus `image_url,file_path,raw_rel_path,old_file_cleanup`. Preserves ID, updates asset/playlist references, invalidates derivatives and safely disposes the old file after commit. Requires no active transaction; invalid photo/image throws `InvalidArgumentException`, concurrency/storage failures `RuntimeException`. `localPath(string $relPath): ?string` resolves an existing local file inside root, otherwise null.
- `PhotoLibraryUsageService(Repos\PdoPhotoLibraryRepository $repo)::getUsageSummary(int $photoLibraryId): array`: usage rows `{usage_type,ref_id,ref_title,label,detail,admin_path}`; invalid ID/no usages gives `[]`.

`PhotoLifecycleService(PDO $pdo, ?string $root = null, ?\Closure $removeFile = null)` supplies:

| Method | Result / side effects |
|---|---|
| `delete(int $id): array` | `{ok:true,file_deleted,file_retained,...}` after guarded row deletion and post-commit disposal, or `{ok:false,status:404 or 409,error,usages?}`. Rejects active caller transaction. Shared/unsafe files are retained. |
| `deleteInactive(): array` | `{checked,deleted,skipped,items}`; applies guarded deletion per inactive photo. |
| `merge(int $fromId, int $toId, bool $apply = false, bool $retire = true): array` | Dry-run by default; returns source/target IDs, usage descriptions, `applied,retired_source_row,note`. Apply rewires references, optionally marks source inactive, never deletes files. Invalid/missing IDs throw `InvalidArgumentException`/`OutOfBoundsException`; conflicting associations, client/permission contexts or inactive keeper throw `DomainException`. Uses caller transaction/savepoint when present. |
| `assertNotLibraryFile(string $file): void` | Guard for consumers disposing their own outputs; `DomainException` if file belongs to Photo Library. |
| `disposeFile(string $rel): array` | Post-commit managed-file disposal; returns `file_deleted,file_retained,file_reason?`. Rejects active transaction; retains shared, unsafe or unverifiable files. |
| `cleanupDetachedPalettePhotos(array $photos): array` | Returns per-photo retention results; palette unlinking does not delete Library assets. |

`PhotoDuplicateService::candidates(): array` returns `{group_count,items}` of exact/possible duplicates. `dedupeSavedPaletteRows(bool $apply = false): array` and `dedupeAllRelPathRows(bool $apply = false): array` report matching-path groups and optionally call guarded merge; counters/items include blocked merges. These maintenance operations retain files and default to dry run.

### Existing repository read contracts and HTTP adapters

`Repos\PdoPhotoLibraryRepository(PDO $pdo)` remains an existing cross-department read entry point:

- `findById(int $id): ?array`: selected photo metadata/association fields, null if absent; no public filter.
- `findManyByIds(array $photoIds): array`: complete row snapshots keyed by positive deduplicated IDs; missing IDs omitted, empty input gives `[]`. PUB/internal use only.
- `findPublicArtworkPhoto(int $photoId): ?array`: art-only, Gallery-listed, active/non-retired projection `{photo_library_id,source_type,rel_path,title,alt_text,palette_id}`. **Does not apply the delivery service's client/permission gates.**
- `listPublicInspiredDesigns(int $artworkPhotoId): array`: linked non-art, Gallery-listed, active/non-retired photos, `client_id IS NULL`, nonempty paths; returns ID/path/title/alt/palette rows. Does not filter permission status.

These readers preserve current ARTWORK/PUB capabilities; they are lower-level dependencies, not authorization to bypass PHOTOS writes or lifecycle checks.

Admin HTTP adapters under `Endpoints/` retain these static entry points: `PhotoCropEndpoint::handle(PDO $pdo, string $documentRoot): void` (presets/get/save/reset), `PhotoLibraryUploadEndpoint::handle(PDO $pdo): void`, `UploadEndpoint::handle(PDO $pdo): void`, `PhotoLifecycleEndpoint::handle(PDO $pdo, string $operation): void` (delete/delete-inactive/merge/duplicate-candidates), and `PhotoPaletteEndpoint::handle(PDO $pdo, string $action): void` (links/attach/detach). Palette detach clears the association and retains the asset. `PhotoLibraryListEndpoint::handle(PDO $pdo): void`, `PhotoInspirationEndpoint::handle(PDO $pdo): void` and `PhotoEditorialEndpoint::handle(PDO $pdo): void` expose list/search, inspiration list/search/set/remove and editorial GET/POST respectively; doorbells supply SYSTEM authentication.

## Dependencies and transitional boundaries

PHOTOS uses PDO, SYSTEM authentication, `App\Lib\EnvLoader`, local image/filesystem facilities, and existing shared asset/client/PhotoLibrary/alt-text services. Imagick/GD and appropriate color profiles determine whether safe optimization is available; callers must support original fallback. ARTICLES, ARTWORK, PALETTES, PLAYLISTS, MARK and PUB consume these capabilities.

Read-only cross-department joins for search and usage reporting remain permitted under SystemManifest. Existing replacement/merge code also updates external asset/playlist/reference records as part of its coordinated lifecycle operation; these are transitional implementation dependencies, not ownership of those domains or permission for new cross-department writes. Repository public-artwork filters differ from signed-delivery eligibility as stated above. Preserve that distinction rather than claiming one uniform public-photo policy. Transaction-owning deletion, replacement and Main-photo attachment cannot participate in an already-open coordinator transaction; inspiration and merge can.

`PhotoMarketingSourceService::get(photoLibraryId)` exposes Photo Editorial design notes alongside the description for MARK production selection. `PhotoCropService::fromPdo(PDO)` is the owner entry point for PUB to read the saved Pinterest crop at render time.
