<?php
declare(strict_types=1);

namespace App\ARTICLES\Services;

/** Composes the artwork palette spread without changing stored sections. */
final class ArticleArtworkPalette
{
    public const HEADING = 'The Palette';
    public const DISCLAIMER = "The palette isn't intended to match the painting exactly. I worked from a photograph, which can alter the colors, and artists often use many pigments to create what appears to be a single color. Instead, I've chosen paint swatches that capture the overall impression of each color and how they work together.";

    public static function compose(array $sections): array
    {
        $composed = [];
        foreach ($sections as $section) {
            if (($section['kind'] ?? '') !== 'palette_link' || empty($section['palette_id'])) {
                $composed[] = $section;
                continue;
            }

            $body = trim((string)($section['body'] ?? ''));
            $previous = end($composed);
            // Earlier artwork drafts placed these two parts in consecutive sections.
            if ($previous && ($previous['kind'] ?? '') === 'text'
                && empty($previous['asset_id']) && empty($previous['palette_id'])
                && preg_match('/^(?:the\s+)?palette$/iD', trim((string)($previous['heading'] ?? '')))) {
                array_pop($composed);
                $body = trim(trim((string)($previous['body'] ?? '')) . "\n\n" . $body);
                if (trim((string)($section['heading'] ?? '')) === '') {
                    $section['heading_level'] = $previous['heading_level'] ?? $section['heading_level'] ?? null;
                }
            }

            if (trim((string)($section['heading'] ?? '')) === '') {
                $section['heading'] = self::HEADING;
            }
            if (!str_contains($body, self::DISCLAIMER)) {
                $body = trim(self::DISCLAIMER . "\n\n" . $body);
            }
            $section['body'] = $body;
            $composed[] = $section;
        }
        return $composed;
    }
}
