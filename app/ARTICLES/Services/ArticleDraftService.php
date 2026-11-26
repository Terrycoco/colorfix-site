<?php
declare(strict_types=1);

namespace App\ARTICLES\Services;

use InvalidArgumentException;

/**
 * ARTICLES-owned deterministic composition of a working article from an already
 * prepared PLAYLISTS/PHOTOS/ARTWORK/PALETTES ingredient snapshot.
 *
 * No cross-department repository access, AI, article saves, REX, MARK or PUB.
 * The Article Editor opts into this operation, reviews the returned payload and
 * saves it explicitly through ArticleService::saveArticle().
 */
final class ArticleDraftService
{
    private const PALETTE_EXPLANATION = "The palette isn't intended to match the painting exactly. I worked from a photograph, which can alter the colors, and artists often use many pigments to create what appears to be a single color. Instead, I've chosen paint swatches that capture the overall impression of each color and how they work together.";

    /**
     * @param array<string,mixed> $ingredients Snapshot using the legacy ArticleAnalyzer
     *     ingredient names. No live lookup is performed here.
     * @return array<string,mixed> Actual ARTICLES editor/save payload shape.
     */
    public function buildFromPlaylist(array $ingredients): array
    {
        $playlistId = (int)($ingredients['playlist_id'] ?? 0);
        $title = trim((string)($ingredients['playlist_title'] ?? ''));
        $editorialType = strtolower(trim((string)($ingredients['editorial_type'] ?? '')));
        $slides = $ingredients['slides'] ?? null;
        if ($playlistId < 1 || $title === '' || $editorialType === '' || !is_array($slides)) {
            throw new InvalidArgumentException('Playlist ID, title, editorial type and prepared slides are required.');
        }

        $sections = [];
        $artwork = $ingredients['artwork'] ?? null;
        $palette = $ingredients['palette'] ?? null;
        if ($editorialType === 'artwork') {
            if (!is_array($artwork) || !is_array($palette)) {
                throw new InvalidArgumentException('Artwork drafts require prepared artwork and palette ingredients.');
            }
            $work = trim((string)($artwork['title'] ?? $artwork['display_title'] ?? $artwork['official_title'] ?? ''));
            $artist = trim((string)($artwork['artist'] ?? ''));
            $intro = 'This study begins with ' . ($work !== '' ? $work : 'a painting');
            if ($artist !== '') $intro .= ' by ' . $artist;
            $intro .= '. The following rooms explore the relationships among its colors.';
            $sections[] = $this->section('The inspiration', $intro, (int)($artwork['photo_library_id'] ?? 0));
            $paletteBody = self::PALETTE_EXPLANATION;
            $notes = trim((string)($palette['notes'] ?? ''));
            if ($notes !== '') $paletteBody .= "\n\n" . $notes;
            $sections[] = $this->section('The palette', $paletteBody);
            $paletteId = (int)($palette['palette_id'] ?? 0);
            if ($paletteId > 0) {
                $sections[] = $this->section(null, null, null, $paletteId);
            }
        }

        // Stable order for ties; source slides already contain prepared photo metadata.
        $ordered = [];
        foreach ($slides as $i => $slide) {
            if (!is_array($slide)) continue;
            if (strtolower(trim((string)($slide['analyzer_role'] ?? ''))) === 'ignore') continue;
            if (strtolower(trim((string)($slide['item_type'] ?? ''))) === 'brand-bumper') continue;
            if ($editorialType === 'artwork' && (int)($slide['photo_library_id'] ?? 0) === (int)($artwork['photo_library_id'] ?? 0)) continue;
            $ordered[] = ['i' => $i, 'slide' => $slide];
        }
        usort($ordered, static fn(array $a, array $b): int =>
            ((int)($a['slide']['order_index'] ?? 0) <=> (int)($b['slide']['order_index'] ?? 0))
            ?: ($a['i'] <=> $b['i']));

        foreach ($ordered as $i => $entry) {
            $slide = $entry['slide'];
            $heading = trim((string)($slide['title'] ?? ''));
            if ($heading === '') $heading = 'Study ' . ($i + 1);
            $parts = [];
            foreach (['subtitle', 'subtitle_2', 'body'] as $field) {
                $value = trim((string)($slide[$field] ?? ''));
                if ($value !== '') $parts[] = $value;
            }
            $photo = is_array($slide['photo'] ?? null) ? $slide['photo'] : [];
            // PHOTOS owns editorial writing; keep it as provisional article prose.
            foreach (['refined_commentary', 'design_notes'] as $field) {
                $value = trim((string)($photo[$field] ?? ''));
                if ($value !== '' && !in_array($value, $parts, true)) $parts[] = $value;
            }
            // Notes are working copy inputs, not final published captions.
            foreach (['notes_to_reader', 'notes_to_client'] as $field) {
                $value = trim((string)($photo[$field] ?? ''));
                if ($value !== '' && !in_array($value, $parts, true)) $parts[] = $value;
            }
            if (!$parts) {
                $description = trim((string)($photo['photo_description'] ?? ''));
                if ($description !== '') $parts[] = $description;
            }
            $photoId = (int)($photo['photo_library_id'] ?? 0);
            $sections[] = $this->section($heading, implode("\n\n", $parts), $photoId > 0 ? $photoId : null);
        }

        if (!$sections) throw new InvalidArgumentException('No usable playlist article material.');
        foreach ($sections as $i => &$section) $section['sort_order'] = $i;
        unset($section);

        // No ID, slug, publication status or REX changes are invented. The editor
        // keeps its existing ID/slug and merges this suggestion only on approval.
        return [
            'hero_asset_id' => $editorialType === 'artwork'
                ? (int)($artwork['photo_library_id'] ?? 0)
                : (int)($slides[0]['photo_library_id'] ?? 0),
            'title' => $title,
            'type' => 'colorfix',
            'dek' => '',
            'sections' => $sections,
        ];
    }

    /** @return array<string,mixed> */
    private function section(?string $heading, ?string $body, ?int $photoId = null, ?int $paletteId = null): array
    {
        $kind = $paletteId !== null ? 'palette_link'
            : ($photoId !== null ? 'image_text' : 'text');
        return [
            'kind' => $kind,
            'heading' => $heading,
            'heading_level' => $heading !== null ? 'h2' : null,
            'body' => $body,
            'asset_id' => $photoId,
            'palette_id' => $paletteId,
        ];
    }
}
