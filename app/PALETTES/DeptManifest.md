UPDATED: 2026-11-26 11:02:02 PST

# PALETTES — Department Contract

## Ownership and boundaries

PALETTES owns `saved_palettes`, `saved_palette_members`, identity/metadata, membership/order/roles/sheen/notes, palette visibility, and Palette Viewer (PV) records and photo presentation relationships (`palette_viewers`, `palette_viewer_photos`). Palette membership is distinct from display-color availability. A PV presents a saved palette or selected project paint plans; it does not duplicate the color catalog.

COLORS owns color identity, measurements, Swatch DTOs and snapshot refresh. PHOTOS owns source images, direct photo-to-palette/inspiration associations, crops and guarded disposal. PROJECTS owns project paint-plan relationships. REX owns reservation identity, links and deletion protection; PUB owns channel publishing decisions. ARTWORK owns artwork metadata and study destinations. GALLERY owns gallery composition. Palette unlinking/PV deletion must retain Photo Library images. Retired Palette Sets are not a supported alternative model.

## Public service window

Names are relative to `App\PALETTES`; all classes below take `PDO $pdo` in their constructor. Services/managers do not authenticate callers. Internal/admin reads are not automatically safe public payloads; use SYSTEM authorization and the appropriate public entry point. Database failures propagate unless noted.

### Palette reads

| Interface | Contract |
|---|---|
| `Services\PaletteService::getSwatches(int $paletteId): array` | Ordered render-ready COLORS `Swatch::toArray()` payloads. Omits missing/inactive display colors without removing saved memberships. No member roles/notes or public-access checks. Invalid/nonexistent/empty palette gives `[]`. |
| `Managers\SavedPaletteManager::get(int $savedPaletteId): ?array` | `{palette,members}`; null for nonpositive/missing ID. Members include ordered color IDs, role, sheen, note and enriched `color_*` fields. Used by MARK and internal consumers; no visibility filter. |
| `Managers\SavedPaletteManager::list(array $filters = [], int $limit = 50, int $offset = 0): array` | Palette rows, empty `[]` when no match. Filters: `id,brand,terry_fav,is_public,palette_type,color_family,q`. Not the public catalog. |
| `Services\PublicSavedPaletteService::list(array $filters = [], int $limit = 200, int $offset = 0): array` | Same filters, forces public palettes and requires an active Public PV plus active public Viewer REX. Limit clamped 1–200, offset nonnegative. Returns rows with palette metadata, normalized members, `palette_viewer_id`, `viewer_url/rex_url`, `thumbnail_url/photo_url`, `photo_alt`. No qualifying results gives `[]`; post-filtered pages may be shorter than limit. |
| `Services\AdminPaletteListService::list(int $limit = 500, ?string $paletteId = null): array` | Admin inventory: ID/names/type/visibility/timestamps, members, thumbnail URL and PV ID, sorted by name. Limit clamped 1–1000. ID lookup includes private/inactive records; nonnumeric ID string throws `InvalidArgumentException`. |

Existing supported lower-level read: `Repos\PdoSavedPaletteRepository::getMembersForPalette(int $savedPaletteId): array` returns ordered membership rows with role/sheen/note and nullable `color_*` enrichment; missing/inactive COLORS rows do not remove members. Nonpositive/no matching ID returns `[]`. This repository entry remains available to existing consumers; `SavedPaletteManager::get()` supplies the composed palette/member contract.

### Palette editing

`Managers\SavedPaletteManager` also provides:

- `create(array $paletteData, array $members = []): array`
- `update(int $savedPaletteId, array $paletteData, ?array $members = null): array`
- `setFavorite(int $savedPaletteId, bool $favorite): array`

All return `{palette,members}`. Palette data uses `palette_hash,brand,nickname,display_title,notes,private_notes,terry_fav,is_public,kicker_id,palette_type`; member records carry `color_id,role,sheen,note,order_index`. Update's null members preserves membership; `[]` clears it. Create/update own their transactions and require no active caller transaction. Missing records/reload failures throw `RuntimeException`; database constraints remain applicable. These methods do not create PV/REX records. Unlike the editor coordinator, this lower-level manager skips member entries with nonpositive color IDs rather than rejecting them.

`Managers\PaletteManager` is the existing editor coordinator:

| Method | Contract |
|---|---|
| `getEditorItem(int $paletteId): array` | Flattened editor item: palette fields, ordered `members`, `palette_viewer_id,pv_title,pv_description,pv_kicker_text`. Invalid ID throws `InvalidArgumentException`, missing palette `RuntimeException`. |
| `checkInternalName(string $nickname): array` | `{nickname,available}` after trimming; blank name throws `InvalidArgumentException`. |
| `saveEditorItem(array $input): array` | Creates when `id` absent/nonpositive, otherwise updates. Requires unique nonblank `nickname`; accepts `palette_type,is_public,private_notes,members,pv_kicker_text,pv_title,pv_description`. Returns editor item. Replaces complete membership (omission means empty); member order follows array order. May create/update Public PV content. Defaults include exterior type and public visibility. |
| `saveAsNew(array $input): array` | Requires `source_palette_id,new_nickname`; accepts the editor member/PV fields and `copy_photos` (default true). Returns independent **private** palette editor item; supplied members are used, not implicitly copied. May clone/create PV and copy photo relationships, never source bytes or REX reservations. |
| `deletePaletteCombo(int $paletteId): array` | Deletes palette/members and all its PVs through PV deletion gates; returns `{palette_id,nickname,deleted_pv_ids,deleted_pv_count}`. Photo Library assets survive. Protected REX prevents deletion. |

Editor members require positive `color_id`; optional role/sheen/note. Invalid fields throw `InvalidArgumentException`, duplicate names `DomainException`, missing records or failed deletion `RuntimeException`. Save/branch/delete own transactions: call with no active transaction. A save is a full editor-state operation, not a sparse patch.

### Viewers and project consumers

`PV\PVService`:

- `getPV(int $pvId): array`: `{meta,swatches}` with viewer identity/format/title/content, palette IDs and photo presentation in `meta`. Project Painter returns `{meta,swatches:[],plans,painterView}` using PROJECTS-selected paint plans. Nonpositive ID throws `InvalidArgumentException`; missing/inactive PV, missing palette/project or unusable Painter selection throws `RuntimeException`. REX, PLAYLISTS and PUB consume this internal composition; it does not independently authorize public access.
- `getLinkedPVs(int $playlistId): array`: linked viewer payloads enriched with `rex_url,rex_reservation_id,rex_sort_order`. Empty links gives `[]`; invalid ID throws `InvalidArgumentException`, linked-viewer errors propagate.
- `getLinkedPubData(int $playlistId): array`: linked active PV/REX projection `pv_id,saved_palette_id,kicker,intro,link_sort_order,link_id`; empty `[]`, invalid ID throws `InvalidArgumentException`. This is relationship data, not channel approval.

`Managers\PVManager`:

- `createPV(int $savedPaletteId, string $experience, string $title, int $projectId = 0, array $projectPaletteIds = []): array`: experience public/concept/client/showcase/painter, nonblank title. Normal viewers require an existing saved palette; Painter requires project ID and nonempty project-palette IDs belonging to it. Returns grid item with viewer/palette/project IDs, format/experience, title/handle, palette name, kicker/intro, photo count and active flag. Invalid selection throws `InvalidArgumentException`, missing palette/reload failure `RuntimeException`.
- `listPVsForProject(int $projectId, array $savedPaletteIds): array`: grid items in the same shape for the supplied project/palette context; empty `[]`.
- `deletePV(int $pvId): bool`: false when absent; otherwise removes PV/photo presentation rows and its REX reservations/links through REX's deletion gate. Preserves saved palette and Photo Library sources. Invalid ID throws `InvalidArgumentException`; protected reservation/deletion failure `RuntimeException`. Joins caller transaction; caller must roll back on failure when it owns the transaction.

`PV\PVThumbService::forParentToken(string $token): array` returns `{playlist_id,title,experience_key,total,thumbs}`; each thumb has viewer/palette IDs, title, image URL and REX URL. Resolves active parent playlist REX/experience, deduplicates palettes, returns empty thumbs if none. Missing active parent/experience throws `RuntimeException`.

### Viewer destinations and art-inspired presentation

`Services\PaletteViewerAccessService`:

- `openForPalette(int $paletteId): array`: admin operation returning `{palette_id,palette_viewer_id,reservation_id,token,public_url,reused}`. Creates a Public PV if needed and reserves/reuses REX. Invalid ID throws `InvalidArgumentException`; missing palette, ambiguous active reservations or failure throws `RuntimeException`. Not a public-visibility check or read-only lookup.
- `openForArtInspiredPhoto(int $photoId): array`: validates public PHOTOS pair and ARTWORK metadata, uses the artwork photo's existing palette, reserves/reuses photo-context REX without creating a PV or copying a palette. Returns `{public_url,reservation_id,token,photo_library_id,palette_id,reused}`. Unavailable context/palette throws `OutOfBoundsException`. Joins caller transaction when present.

`Services\ArtInspiredPhotoService::context(int $photoId): array` returns `{room,artwork_photo,artwork,palette_id}` or throws `OutOfBoundsException` for unavailable pair/metadata/association. `apply(array $viewer, int $photoId, int $paletteId): array` validates the same palette and returns the viewer with room image/delivery URL and `meta.art_inspiration={photo_library_id,url,alt_text,artwork_id,study_url}`; removes generic insets, preserves all swatches. Changed association throws `OutOfBoundsException`; no persistence side effects.

Public `GET /api/v2/palette-viewer-photo.php?photo_library_id=...` uses the existing static `Endpoints\ArtInspiredPhotoPVEndpoint::handle(PDO $pdo): void` to resolve then redirect (302/no-store); optional `src` attribution is forwarded. Invalid ID 400, unavailable relationship 404, unexpected failure 503. Resolution rechecks eligibility; it does not accept arbitrary reservation parameters.

## Dependencies and transitional boundaries

Read-only joins to COLORS display snapshots for fixed palettes and family filtering are permitted; COLORS controls DTO shape and refresh, PALETTES controls membership/order. Do not add redundant service calls solely to replace those joins. PALETTES relies on PHOTOS inspiration/delivery, ARTWORK metadata/study URLs, PROJECTS paint-plan reads, REX reservation/relationship operations and SYSTEM authorization.

Existing repository-level readers in REX/PUB and PALETTES' PROJECTS/REX repository dependencies are implementation coupling, not additional authority for consumers to mutate another department's tables. The member reader above remains an explicit supported exception. Existing transaction-owning palette-manager writes cannot join an outer transaction; PV deletion and photo-specific REX opening can. Preserve these caller constraints rather than assuming every operation is transaction-composable. Public catalog eligibility, internal PV assembly and admin Open PV are distinct capabilities, not interchangeable authorization gates.
