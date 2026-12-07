<?php
declare(strict_types=1);

namespace App\MARK\Services;

use App\MARK\Repos\PdoMarkAudienceRepository;
use App\MARK\Repos\PdoMarkBeliefRepository;
use App\MARK\Repos\PdoMarkMatrixRepository;
use App\MARK\Repos\PdoMarkPromptRepository;
use InvalidArgumentException;
use RuntimeException;

/**
 * MARK's AI brief composer. Matrix rows specify *available* formats, not output quotas.
 * The source departments supply content; MARK owns the marketing instructions.
 */
final class MarkPromptService
{
    private const MODES = [
        'article_only' => 'article',
        'playlist_only' => 'playlist',
        'article_and_playlist' => 'both',
        'article' => 'article',
        'playlist' => 'playlist',
        'both' => 'both',
    ];

    private const CHANNELS = ['google', 'pinterest', 'youtube'];

    public function __construct(
        private PdoMarkPromptRepository $prompts,
        private PdoMarkAudienceRepository $audiences,
        private PdoMarkMatrixRepository $matrix,
        private PdoMarkBeliefRepository $beliefs
    ) {}

    /**
     * @param list<string> $requestedChannels Empty = every valid channel for this source.
     * @return array<string,mixed>
     */
    public function assemble(string $analysisType, string $outputMode, array $requestedChannels = []): array
    {
        $analysisType = strtolower(trim($analysisType));
        if (!preg_match('/^[a-z][a-z0-9_]{0,99}$/D', $analysisType)) {
            throw new InvalidArgumentException('Invalid MARK analysis type.');
        }
        $sourceMode = self::MODES[strtolower(trim($outputMode))] ?? null;
        if ($sourceMode === null) throw new InvalidArgumentException('Invalid MARK source mode.');
        $legacyMode = match ($sourceMode) {
            'article' => 'article_only',
            'playlist' => 'playlist_only',
            default => 'article_and_playlist',
        };

        $rows = $this->matrix->listBySource($sourceMode);
        if ($rows === []) throw new RuntimeException("No active MARK matrix rules for {$sourceMode}.");
        $available = [];
        foreach ($rows as $row) $available[(string) $row['destination']] = true;
        if ($requestedChannels === []) {
            $channels = array_values(array_intersect(self::CHANNELS, array_keys($available)));
        } else {
            $channels = array_values(array_unique(array_map(
                static fn($v) => strtolower(trim((string) $v)), $requestedChannels
            )));
            foreach ($channels as $channel) {
                if (!in_array($channel, self::CHANNELS, true)) {
                    throw new InvalidArgumentException("Unsupported MARK channel: {$channel}.");
                }
                if (!isset($available[$channel])) {
                    throw new InvalidArgumentException("No active {$channel} matrix rule for {$sourceMode}.");
                }
            }
            $channels = array_values(array_intersect(self::CHANNELS, $channels));
        }
        if ($channels === []) throw new RuntimeException('No marketing channels selected.');

        $selectedRules = array_values(array_filter($rows,
            static fn(array $row): bool => in_array((string) $row['destination'], $channels, true)
        ));
        // Every stored prompt is an editable ordered component. Do not resolve legacy
        // matrix prompt_keys: those refer to the superseded prompt architecture.
        $promptRows = $this->prompts->listAll();
        if ($promptRows === []) {
            throw new RuntimeException('MARK has no prompt instructions.');
        }
        $byKey = [];
        foreach ($promptRows as $row) {
            $key = (string) $row['prompt_key'];
            if (isset($byKey[$key])) {
                throw new RuntimeException("Duplicate MARK prompt key: {$key}.");
            }
            if (trim((string) $row['prompt_text']) === '') {
                throw new RuntimeException("MARK prompt is empty: {$key}.");
            }
            $byKey[$key] = true;
        }
        foreach (['objective', 'source_interpretation', 'available_outputs',
                  'audience_analysis', 'response_format'] as $requiredKey) {
            if (!isset($byKey[$requiredKey])) {
                throw new RuntimeException("Required MARK prompt is missing: {$requiredKey}.");
            }
        }

        $audiences = array_values(array_filter($this->audiences->listAll(),
            static fn(array $a): bool => (bool) $a['is_active']
        ));
        if ($audiences === []) throw new RuntimeException('MARK has no active audience profiles.');

        $audienceLines = [
            'These are the actual eligible audience profiles; use only these audience IDs.',
            'Typical searches are examples, not verified search-volume measurements.',
        ];
        foreach ($audiences as $audience) {
            $audienceLines[] = "\n### {$audience['name']} (audience_id: {$audience['id']})";
            foreach ([
                'profile' => 'Profile',
                'search_trigger' => 'Search trigger',
                'motivation' => 'Motivation',
                'typical_searches' => 'Typical searches',
                'attention_hooks' => 'What attracts them',
                'next_need' => 'Next information need',
                'colorfix_opportunity' => 'ColorFix opportunity',
            ] as $field => $label) {
                if (trim((string) ($audience[$field] ?? '')) !== '') {
                    $audienceLines[] = "{$label}: {$audience[$field]}";
                }
            }
        }

        $rulesForAi = [];
        foreach ($selectedRules as $row) {
            if (!is_array($row['fields']) || !is_array($row['required_inputs'])) {
                throw new RuntimeException("Malformed matrix fields in row {$row['id']}.");
            }
            $rulesForAi[] = [
                'destination' => $row['destination'],
                'dest_type' => $row['dest_type'],
                'required_inputs' => $row['required_inputs'],
                'copy_fields' => $row['fields'],
                'instructions' => $row['instructions'] ?? '',
            ];
        }

        $sections = [];
        $components = [];
        foreach ($promptRows as $row) {
            $key = (string) $row['prompt_key'];
            $sections[] = '## ' . $row['title'] . "\n\n" . trim((string) $row['prompt_text']);
            $components[] = [
                'prompt_key' => $key,
                'title' => (string) $row['title'],
                'updated_at' => $row['updated_at'] ?? null,
            ];

            // Live, assignment-specific data belongs immediately after the instructions
            // that explain how to use it, not in a separate hardcoded prompt sequence.
            if ($key === 'source_interpretation') {
                $sections[] = "## Source package and interpretation conventions\n\n"
                    . 'Read source.json and the accompanying image-manifest.json and images. '
                    . 'The source.json contents are the factual source of truth for this assignment. '
                    . 'Source mode: ' . $sourceMode . ".\n"
                    . 'Study all playlist slides in their order, including cover and text slides. '
                    . 'An analyzer role of ignore means ineligible for an individual Pin, NOT excluded from analysis. '
                    . 'Before/after roles describe a linked transformation, not unrelated photos. '
                    . 'Article and playlist may share photos; do not create duplicate assets for the same idea. '
                    . 'Use only IDs found in source.json. Use source.public_links for permanent URLs. '
                    . 'If an URL is absent, do not invent or reconstruct it.';
            } elseif ($key === 'available_outputs') {
                $sections[] = "## Available output matrix for this assignment\n\n"
                    . 'Only the following active rules for the selected channels and source mode are available. '
                    . 'They are permissible formats, not quotas. The copy_fields map uses true for required, '
                    . 'false for optional. Recipe-specific instructions are authoritative.'
                    . "\n\n```json\n" . self::pretty($rulesForAi) . "\n```";
            } elseif ($key === 'audience_analysis') {
                $sections[] = "## Active audience profiles for this assignment\n\n"
                    . implode("\n", $audienceLines);

                // Human context is reference material, never an asset quota or headline rule.
                $beliefs = $this->beliefs->listActive();
                $beliefLines = [
                    'These are beliefs some homeowners may hold, NOT established design facts.',
                    'ColorFix does not automatically agree or disagree with them.',
                    'This is optional human context, not a marketing requirement, headline',
                    'template, or checklist. Most recommendations need not reference a belief.',
                    'Consider a belief only if it genuinely connects to the supplied source;',
                    'the source may support, question, or qualify it. Never force a belief hook',
                    'or favor it over a stronger marketing opportunity.',
                    'You may recognize other relevant human motivations not listed here.',
                ];
                if ($beliefs === []) {
                    $beliefLines[] = 'No active homeowner beliefs are currently recorded.';
                } else {
                    foreach ($beliefs as $belief) {
                        $beliefLines[] = '- ' . $belief['belief'];
                    }
                }
                $sections[] = "## Common homeowner beliefs (optional human context)\n\n"
                    . implode("\n", $beliefLines);
            }
        }

        // The editable response_format record is included IN FULL at its configured
        // position. Never slice it at a legacy heading or insert a second response contract.
        // The ZIP package builder continues to put the assembled brief in PROMPT.md.
        $sections[] = <<<'PROMPT'
## Photograph selection and final quality check

Inspect each actual photograph against the proposed search phrase. The image itself must visibly deliver what the searcher expects. A matching caption, adjacent image, or collection theme cannot compensate for a weak visual match. For artwork-inspired interiors, favor the strongest relevant room photographs. Use the original painting as context and recommend a Pin featuring it only when the intended search is specifically for that artwork and the image directly satisfies it.

For a Pinterest idea_palette asset, add palette_hexes to the asset as an ordered array of one to four distinct six-digit hex values. Use only colors from the photograph's associated saved palette in source.palettes (the photo's palette_id, or the slide's saved_palette_id if the photo has none). Select and order them for this specific room using the actual photograph and its design notes. If the room has no saved palette, choose another eligible recipe.

For a YouTube video asset, add thumbnail with photo_library_id and headline (1 to 120 characters). Choose a relevant playlist photograph and a short, legible headline for the thumbnail independently of the playlist cover and video title.

These production selections are top-level fields of each asset, outside copy.
PROMPT;

        return [
            'analysis_type' => $analysisType,
            'source_mode' => $sourceMode,
            'output_mode' => $legacyMode,
            'channels' => $channels,
            'components' => $components,
            'matrix_rules' => $rulesForAi,
            'active_audience_ids' => array_map(static fn(array $a): int => (int) $a['id'], $audiences),
            'prompt' => "# MARK AI MARKETING BRIEF\n"
                . 'analysis_type: ' . $analysisType . "\n"
                . 'source_mode: ' . $sourceMode . "\n"
                . 'channels: ' . implode(', ', $channels) . "\n\n"
                . implode("\n\n---\n\n", $sections) . "\n",
        ];
    }

    private static function pretty(array $data): string
    {
        return json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE
            | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
    }
}
