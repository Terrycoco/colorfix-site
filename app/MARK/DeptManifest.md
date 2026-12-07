# MARK — Department Manifest

**Department:** `MARK`  
**Location:** `app/MARK/`  
**Namespace:** `App\MARK`  
**Status:** Implemented MARK analysis/export with proposed PUB handoff interface  
**Updated:** 2026-11-25 (public MARK-to-PUB service contract)

## 1. Mission

MARK prepares and manages **search-discovery and promotional recommendations for finished ColorFix content**. It interprets who might search for the content, what problem or curiosity brought them there, and how the same content should be described on different channels. MARK is the editorial/SEO advisor; it is **not** the original content author or the publisher.

Initial channels: **onsite search metadata, Pinterest, and YouTube**. Additional channels may be added without changing source-content ownership.

## 2. Ownership and boundaries

**MARK owns:**

- Its editable marketing-analysis prompt, including channel-specific guidance.
- Its `mark_beliefs` library of common homeowner beliefs, managed independently from the prompt records; only active beliefs are offered as optional human context in AI exports.
- Marketing export packages: source article text, ordered photographs with their PHOTO LIBRARY Photo Description, matched by Photo Library ID, and article section context, AI-ready prompt, and source identity.
- The current saved set of recommendations per source: titles, descriptions, search queries/intents, channel treatments, and any useful reasoning.
- A temporary working set for imported JSON and user edits, separate from the saved recommendations.
- The saved/approved marketing metadata that other departments may request. MARK does not retain replaced or rejected imports.

**MARK does not own:**

- Article body, title, sections, publication state, or article canonical slug (**ARTICLES**).
- Playlist structure, slide content, playback, or playlist identity (**PLAYLISTS**).
- Artwork metadata or painting interpretation (**ARTWORK**); photographs and photo editorial metadata, including Photo Description, Design Notes, and Refined Commentary (**PHOTO LIBRARY / owning photo department**); saved palettes (**PALETTES**).
- Permanent links, reservations, aliases, or redirects (**REX**).
- Creation, packaging, scheduling, dispatch, or revision of YouTube/Pinterest publication assets (**PUB**).
- Channel credentials, external publication IDs, or analytics unless later assigned by an approved architectural change.

MARK may **suggest** an article meta description or a revised title, but does not silently change authoritative article fields. The content owner must explicitly accept any change to its own content. MARK's separate distribution titles/descriptions do not automatically become the site's article title.

## 3. Core principles

1. **Finish before optimize.** MARK works from a finalized or deliberately approved content snapshot, not half-completed artwork studies or unsaved article drafts.
2. **Source stays authoritative.** MARK reads through owning-department contracts; no parallel content repository or copied master content.
3. **Channel-specific output.** Pinterest pin descriptions/titles and a YouTube playlist/video description are distinct deliverables, even if sourced from the same article and playlist.
4. **Search intent before keywords.** Recommendations identify distinct audiences and queries: problem solvers, visual inspiration browsers, and followers of the creator's approach.
5. **Human approval.** Imported AI text is a proposal; nothing is automatically written into published assets or content metadata.
6. **Portable AI workflow.** Export a ZIP containing the current editable prompt and structured source material; AI runs outside the application; import a validated structured JSON response. MARK does not directly call an AI writing service in this first design.
7. **Simple persistence.** Keep one saved set of recommendations for each source item. An imported JSON response is loaded locally for review and does not overwrite the saved set until the user explicitly saves.
8. **Link integrity.** Marketing output must use canonical URLs supplied by ARTICLES/REX, never create its own permanent links. External descriptions must not depend on temporary admin URLs.
9. **No false publication claims.** MARK supplies approved recommendations; PUB owns whether and when anything is actually published.
10. **No promotional voice contamination.** MARK should preserve ColorFix's conversational, explanatory style rather than replacing it with generic slogans or keyword stuffing.
11. **Common beliefs are optional context.** MARK owns the editable `mark_beliefs` list (belief, active flag); the admin provides a one-line-per-belief grid with New/Edit/Delete. The assembler retrieves active rows through `PdoMarkBeliefRepository` and appends them immediately after the active audience profiles, inside the `audience_analysis` insertion point. Beliefs are not design facts, mandatory hooks, or required coverage.
12. **Ordered prompt architecture.** `mark_prompts` rows are the editable AI instruction sections, assembled in `sort_order` order. The assembler inserts assignment-specific source interpretation notes after `source_interpretation`, active matrix rules after `available_outputs`, and active audience profiles after `audience_analysis`. `response_format` is included in full as the delivery contract; obsolete matrix `prompt_keys` do not determine which prompt rows are included.

## 4. Proposed workflow

### A. Analyze / export

1. Select a finished **article**, **playlist**, or related **artwork series**.
2. MARK requests finished article text, including any Refined Commentary already incorporated into the article, and ordered image references/section placement from ARTICLES. For each referenced Photo Library ID, MARK requests the **Photo Description** and image file from PHOTO LIBRARY (through its owning service). Pair each image with that description and its article section/room. **Do not duplicate Refined Commentary** as a second photo metadata field; it already travels in the article text. Design Notes are not required for the initial export. For playlist sources, use the equivalent owning-department image references and PHOTO LIBRARY descriptions. Avoid unrelated private/client information.
3. MARK assembles a portable ZIP with saved article text and sections, an ordered image manifest, the actual image files, permanent REX links, the editable MARK prompt, and the expected AI-response JSON structure. The Photo Library ID ties each image and its verbatim Photo Description to its article section or room. If a Photo Description is empty, mark it missing. The AI must inspect the photo, its Photo Description, and the relevant article commentary before recommending searches or metadata. MARK can use an unpublished article's reserved URL. An older draft without a reservation must first be saved in ARTICLES. Export reads the existing sources, and failures appear in the MARK workspace.
4. User supplies the package to an external AI and obtains structured recommendations.

The Article Editor's **To MARK** action uses its normal Save flow and opens AI Analysis. MARK resolves the saved playlist association and selects active destinations for the combined or article-only source. It uses a known playlist editorial type first, then artwork photo metadata and the article type. The selected ZIP downloads through the same export endpoint used by the manual workspace.

Full uses the existing prompts. Gaps Only adds instructions and the selected saved MARK assets to the package. Its response carries a revision and proposes only new assets or missing copy on an existing asset index. MARK previews the merge without saving, then rechecks the revision and applies the additions in a transaction when the editor clicks Save. Existing populated fields, assets and metadata are preserved. Source articles, playlists and REX records remain owned by their respective departments.

### B. Import / review

5. MARK validates the JSON against source identity and expected response shape, then loads it into **local working state**. Existing saved recommendations remain unchanged.
6. User reviews and edits working recommendations by channel, including intent, suggested title, description, and search phrases. A second AI response may be imported instead; no multi-bot comparison or historical storage is required.
7. Only when the user chooses **Save** does MARK replace the saved set for that article/playlist with the current working recommendations. The user can discard a working import and return to the saved set. Re-importing an older AI JSON file is always allowed.

### C. Handoff

8. On request, **PUB's sous-chef** obtains MARK's currently approved recommendations for the selected source and places them in PUB's **temporary ingredient JSON box** along with content from other owners.
9. PUB creates individual Pinterest pins from selected slides and YouTube video assets from playlists, using the appropriate channel metadata. PUB may support revision of the ingredient box until the publication is completed; afterwards the temporary box is discarded.
10. MARK's current saved recommendations remain available for future campaigns or refreshed publication packages. Published channel assets may legitimately represent an older snapshot; the permanent links must still resolve.

MARK may also offer recommended onsite search metadata to ARTICLES for explicit adoption, without directly publishing or overwriting the article.

## 5. Cross-department contracts

These are **responsibilities, not committed PHP method names or API routes**:

| Contract | Producer → Consumer | Purpose |
|---|---|---|
| `ContentSnapshot` | ARTICLES/PLAYLISTS/ARTWORK → MARK | Read-only finalized content, identities, provenance, relevant media references and links |
| `MarketingExport` | MARK → user/external AI | ZIP with article text, images paired to PHOTO LIBRARY Photo Descriptions by photo ID, current prompt and expected JSON schema |
| `MarketingImport` | external AI/user → MARK | Validated recommendations loaded into temporary working state |
| `MarketingApproval` | MARK admin → MARK | Edit, save current recommendations, or discard a working import |
| `ApprovedMarketingMetadata` | MARK → PUB | Current saved/approved channel metadata for an identified source |
| `SuggestedOnsiteMetadata` | MARK → ARTICLES | Proposed site-facing metadata requiring article-owner acceptance |

Authentication/authorization for administration must use existing SYSTEM facilities. Persistence, error handling and transaction patterns must follow existing departmental conventions when implemented.

### MARK front door: `App\MARK\Services\MarkPubService`

PUB may call this service. PUB **must not** read `mark_analysis_saved`, `mark_matrix`, or other MARK tables directly. The service is read-only, has no HTTP side effects, and does not publish or fetch ingredients. Cross-department callers construct it through `MarkPubService::fromPdo(PDO)`, which supplies its MARK-owned dependencies.

| Public method | Inputs | Returns |
|---|---|---|
| `listAvailableForPlaylist(playlistId)` | Positive playlist ID | List of saved analysis identities (`analysis_type`, `source_mode`, `article_id`, `playlist_id`); empty list means none |
| `getSavedRecommendations(analysisType, sourceMode, articleId, playlistId)` | Exact saved-analysis identity | `null`, or `{identity, assets}`; this is editorially saved copy, not evidence of publication |
| `prepareOrders(analysisType, sourceMode, articleId, playlistId, photoOrientations = [])` | Exact identity; optionally Photo Library ID → orientation supplied by PUB | `{orders, review}`; each order is an editorial production request, **not** Sous Chef ingredients |
| `selectArtworkPair(candidateIds, orientations)` | Ordered candidate IDs and Photo Library ID → orientation | Two selected photo IDs and `layout_mode`, or a review reason; public deterministic helper |

**Identity:** `source_mode` is `article`, `playlist`, or `both`. For a playlist-only saved analysis, `article_id = 0`; for article-only, `playlist_id = 0`. More than one analysis may reference a playlist; PUB must choose the specific saved identity rather than guessing. A save in MARK is the current editorial acceptance step; there is no separate per-asset approval flag in the present storage model.

**Exposed order fields:** `mark_asset_index`, `analysis_type`, `source_mode`, `article_id`, `playlist_id`, `destination`, `dest_type`, `source_type`, `source_id`, `source_item_id`, `photo_library_id`, `link_target`, `copy`. For supported `pinterest.artwork` requests also: `photo_library_ids` (two IDs in presentation order) and `layout_mode` (`stacked` or `side_by_side`). Null IDs are possible for collection-level assets. The shape of `copy` is channel/recipe-specific and constrained by active `mark_matrix` rules; PUB must not assume all channels expose the same text fields. No photo paths, palette objects, pixel dimensions, or resolved URLs are guaranteed in an order.

**Artwork photo-pair rule:** MARK's saved recommendation must nominate at least two candidate photo IDs (`photo_library_ids`, or legacy `candidate_photo_ids`). PUB may provide image orientations already available from its Morning Market/PHOTOS delivery. The service prefers two landscape or two portrait selections from those nominated IDs, maintaining nomination order. It never queries PHOTOS or substitutes unnamed images. If no matching pair can be verified, the asset is returned in `review` instead of an order. For matching landscape photos use `stacked`; for portrait photos use `side_by_side`. The recipe and MARK matrix entry must exist before an artwork request can pass validation.

**PUB routing:** PUB discovers saved choices through this interface. Use MARK Analysis translates the saved orders into production inputs. Create New Analysis runs regular PUB analysis independently. View MARK Analysis opens AI Analysis with the saved article, playlist, analysis type and source mode preselected and does not export a package. The handoff does not publish either source.

## 6. Minimal storage model (design only)

- **Prompt:** current editable instructions for AI analysis.
- **Saved recommendations:** one current record per source article or playlist, containing the reviewed channel-specific recommendations. Save overwrites the existing values.
- **Working import:** local UI state only; importing JSON does not update the database. Discarding it leaves saved data untouched.

No run history, source-version history, rejected-import archive, AI-provider tracking, or side-by-side bot comparison. Exact table names and runtime contracts remain undecided.

## 7. Initial output requirements

For an artwork series, expect three useful scopes. First analyze **actual search intent**, drawing on the specific photograph, its **PHOTO LIBRARY Photo Description**, and the article commentary, rather than inventing decorative phrases as if they were searched queries:

- **Article:** search-facing description and candidate phrasing for specific search intents; article title/slug remain owned by ARTICLES.
- **YouTube:** one title and description appropriate for the complete playlist/video, with relevant search language and its stable destination link.
- **Pinterest:** potentially different titles/descriptions per selected slide or image, because each pin may satisfy a different search intent.

Prefer plausible everyday searches (for example, room types and design problems) over invented decorative keyword phrases. Without search-volume evidence, label suggested searches as hypotheses rather than verified queries. Prefer useful, accurate descriptions of designs and color decisions over repetition of the painting's title or vague promotional copy. Never invent paint names, room contents, painting details, or published destinations.

## 8. Open architectural decisions

1. What precise finalized-content event or manual action makes an item eligible for MARK? (Article published vs. editor-approved final; playlist finished flag.)
2. Where should the read-only cross-department source aggregation live: MARK orchestration over owner services, or a shared export contract?
3. Which image size/format should the ZIP contain? Every included photo must be identifiable by file name and paired with its PHOTO LIBRARY Photo Description and article section using the Photo Library ID in the export manifest.
4. What is the smallest JSON output schema that allows useful AI recommendations and painless admin review?
5. Which saved recommendations should ARTICLES apply to its own SEO metadata, and only after what explicit user action?
6. Which existing PUB sous-chef interface will consume approved metadata, and how should each slide map to a proposed pin?
7. Which onsite SEO fields are advisory versus actionable through ARTICLES?

## 9. Implementation status

MARK currently implements prompt assembly, source packaging, admin endpoints, and persisted saved analyses. `MarkPubService` is the read-only handoff interface introduced in this delivery. PUB workflow integration, artwork recipe registration, and the new Sous Chef analyzer remain pending. Routine UI edits do not require manifest changes unless they alter departmental boundaries or public interfaces.

### Production selections

MARK asks the AI to verify that the nominated photograph visually satisfies the intended search. Artwork-inspired interior collections prioritize relevant room photographs. A palette Pin can carry `palette_hexes`, an ordered list of one to four distinct hex values from the associated saved palette. A YouTube video recommendation can carry `thumbnail: {photo_library_id, headline}` independently of the cover. These are asset-level fields outside `copy`. MARK validates membership through owning source interfaces and exposes the fields through `MarkPubService::prepareOrders()`. Existing analyses without selections remain usable. Gaps Only may include production selections on new deliverables and preserves those on saved assets.
