<?php
declare(strict_types=1);

namespace App\ARTICLES\Services;

use App\ARTICLES\Repos\PdoArticleRepository;
use App\REX\Services\RexArticleAliases;
use DomainException;
use InvalidArgumentException;
use OutOfBoundsException;

/** Validates an AI editorial document without granting it ownership of media or article identity. */
final class ArticleAIEditorialService
{
    private const TEXT_KINDS = ['text', 'header', 'list'];
    private const PHOTO_KINDS = ['image', 'image_text'];
    private const PROTECTED_BODY_KINDS = ['embed', 'cta'];
    private const ARTICLE_FIELDS = ['title' => 255, 'dek' => 255, 'meta_description' => 320];

    public function __construct(private PdoArticleRepository $repo) {}

    public function preview(int $id, array $document): array
    {
        $article = $this->repo->getArticleById($id);
        if (!$article) throw new OutOfBoundsException('Article not found.');
        $article['sections'] = $this->repo->listSections($id);
        return $this->plan($article, $document);
    }

    public function save(int $id, array $document, string $revision): int
    {
        $this->repo->beginTransaction();
        try {
            $article = $this->repo->lockArticle($id);
            if (!$article) throw new OutOfBoundsException('Article not found.');
            $article['sections'] = $this->repo->listSections($id);
            if (!hash_equals(self::revision($article), $revision)) {
                throw new DomainException('The saved draft changed. Reload it before importing again.');
            }
            $plan = $this->plan($article, $document);
            (new RexArticleAliases($this->repo->connection()))->ensure($id, (string)$article['slug'], $plan['fields']['title']);
            if (array_sum($plan['changes']) > 0) {
                $this->repo->updateArticle($id, $plan['fields']);
                (new ArticleService($this->repo))->syncSections($id, $plan['sections']);
            }
            $this->repo->commit();
            return $id;
        } catch (\Throwable $error) {
            $this->repo->rollBack();
            throw $error;
        }
    }

    public static function revision(array $article): string
    {
        $fields = array_intersect_key($article, self::ARTICLE_FIELDS + ['id' => true, 'slug' => true, 'status' => true]);
        ksort($fields);
        $sections = array_map(static function (array $section): array {
            unset($section['caption']);
            ksort($section);
            return $section;
        }, $article['sections']);
        return hash('sha256', json_encode([$fields, $sections], JSON_THROW_ON_ERROR));
    }

    public function plan(array $article, array $document, ?array $supplement = null): array
    {
        if (($article['status'] ?? null) !== 'draft') {
            throw new DomainException('AI import is available only for a saved draft.');
        }
        if (self::id($document['id'] ?? null, 'article ID') !== (int) $article['id']) {
            throw new InvalidArgumentException('This document belongs to a different article.');
        }
        $revision = self::revision($article);
        $mode = $document['export_mode'] ?? 'full';
        if (!in_array($mode, ['full', ArticleAISupplement::MODE], true) ||
            ($mode === 'full' && array_key_exists('source_revision', $document))) {
            throw new InvalidArgumentException('Invalid ARTICLES editorial export mode.');
        }
        $gaps = $mode === ArticleAISupplement::MODE;
        if (array_key_exists('editorial_revision', $document) &&
            (!is_string($document['editorial_revision']) || !hash_equals($revision, $document['editorial_revision']))) {
            throw new DomainException('The saved draft changed after export. Refresh the export before importing.');
        }
        if ($gaps) {
            $supplement ??= ArticleAISupplement::read($this->repo->connection(), $article)['playlist'];
            ArticleAISupplement::validate($supplement, $document, $revision);
        }
        $incoming = $document['sections'] ?? null;
        if (!is_array($incoming) || !array_is_list($incoming)) {
            throw new InvalidArgumentException('The import must contain the full sections array.');
        }

        $fields = [];
        $fieldsChanged = 0;
        $editableFields = $gaps ? self::ARTICLE_FIELDS + ['kicker' => 255] : self::ARTICLE_FIELDS;
        foreach ($editableFields as $name => $limit) {
            $fields[$name] = self::text($document[$name] ?? null, $name, $limit);
            if (($article[$name] ?? '') !== ($fields[$name] ?? '')) $fieldsChanged++;
        }
        $fields['title'] = trim($fields['title'] ?? '');
        if ($fields['title'] === '') throw new InvalidArgumentException('Import title cannot be empty.');

        $existing = [];
        foreach ($article['sections'] as $section) {
            $sectionId = (int) $section['id'];
            $existing[$sectionId] = $section;
        }

        $seen = [];
        $sections = [];
        $added = $edited = $removed = 0;
        foreach ($incoming as $position => $row) {
            if (!is_array($row)) throw new InvalidArgumentException('Every imported section must be an object.');
            $id = self::id($row['id'] ?? null, 'section ID');
            $label = $id === null ? 'Section ' . ($position + 1) : 'Section #' . $id;
            if ($id !== null && (isset($seen[$id]) || !isset($existing[$id]))) {
                throw new InvalidArgumentException("$label has an unexpected or duplicate ID. Omit IDs on new sections.");
            }

            $original = $id === null ? null : $existing[$id];
            $kind = $row['kind'] ?? null;
            $asset = self::id($row['asset_id'] ?? null, "$label photo ID");
            $palette = self::id($row['palette_id'] ?? null, "$label palette ID");
            $newRoom = $gaps && $id === null && $kind === 'image_text' &&
                in_array($asset, $supplement['new_room_photo_ids'], true);
            if ((!$newRoom && $asset !== self::id($original['asset_id'] ?? null, "$label original photo ID")) ||
                $palette !== self::id($original['palette_id'] ?? null, "$label original palette ID")) {
                throw new InvalidArgumentException("$label changed or introduced a photo or palette reference.");
            }
            $file = $row['image_file'] ?? null;
            if ($file !== null && ($asset === null || !is_string($file) ||
                !preg_match("~^images/{$asset}\\.(?:jpg|png|webp)$~D", $file))) {
                throw new InvalidArgumentException("$label has an invalid exported image filename.");
            }
            $sameKind = $original !== null && $kind === $original['kind'];
            $isText = in_array($kind, self::TEXT_KINDS, true);
            $photoVariant = $asset !== null && in_array($original['kind'] ?? null, self::PHOTO_KINDS, true)
                && in_array($kind, self::PHOTO_KINDS, true);
            if (!$sameKind && !$photoVariant && !$newRoom && !($isText && ($original === null || self::textOnly($original)))) {
                throw new InvalidArgumentException("$label has an unsupported kind change. Only text sections may be added.");
            }

            $level = array_key_exists('heading_level', $row) ? $row['heading_level'] : ($original['heading_level'] ?? null);
            if ($level !== null && (!is_string($level) || !preg_match('/^h[1-6]$/D', $level))) {
                throw new InvalidArgumentException("$label heading level must be h1 through h6.");
            }
            $body = self::text($row['body'] ?? null, "$label body");
            if (in_array($kind, self::PROTECTED_BODY_KINDS, true)) {
                if (array_key_exists('body', $row) && ($body ?? '') !== ($original['body'] ?? '')) {
                    throw new InvalidArgumentException("$label changed an embed or call-to-action body.");
                }
                $body = $original['body'] ?? null;
            }
            $section = [
                'sort_order' => $position,
                'kind' => $kind,
                'heading' => self::text($row['heading'] ?? null, "$label heading", 255),
                'heading_level' => $level,
                'body' => $body,
                'caption' => $original['caption'] ?? null,
                'asset_id' => $asset,
                'palette_id' => $palette,
            ];
            if ($id === null) {
                $added++;
            } else {
                $seen[$id] = true;
                $section['id'] = $id;
                foreach (['kind', 'heading', 'heading_level', 'body'] as $field) {
                    if (($section[$field] ?? '') !== ($original[$field] ?? '')) {
                        $edited++;
                        break;
                    }
                }
            }
            $sections[] = $section;
        }

        foreach (array_diff_key($existing, $seen) as $id => $section) {
            if (!self::textOnly($section)) {
                throw new InvalidArgumentException("Section #$id contains a photo, palette, embed or other protected content and must remain.");
            }
            $removed++;
        }
        $priorOrder = array_keys(array_intersect_key($existing, $seen));
        $moved = count(array_filter(array_keys($seen),
            static fn (int $id, int $position): bool => $id !== $priorOrder[$position],
            ARRAY_FILTER_USE_BOTH));

        if ($gaps) {
            ArticleAISupplement::preserve($supplement, $existing, $fields, $sections);
            // Keep the saved representation of untouched values, including empty strings and nulls.
            $fields = $supplement['required_collection_copy']['article'];
            foreach ($sections as &$section) {
                if (isset($section['id'])) {
                    $section = array_replace($section, $supplement['required_collection_copy']['sections_by_id'][$section['id']]);
                }
            }
            unset($section);
        }
        return [
            'fields' => $fields, 'sections' => $sections, 'revision' => $revision,
            ...($gaps ? ['export_mode' => $mode, 'source_revision' => $supplement['source_revision']] : []),
            'changes' => ['fields' => $fieldsChanged, 'added' => $added, 'removed' => $removed, 'edited' => $edited, 'moved' => $moved],
        ];
    }

    private static function textOnly(array $row): bool
    {
        return in_array($row['kind'] ?? null, self::TEXT_KINDS, true)
            && empty($row['asset_id']) && empty($row['palette_id']);
    }

    private static function id(mixed $value, string $label): ?int
    {
        if ($value === null || $value === '' || $value === 0 || $value === '0') return null;
        $id = (is_int($value) || is_string($value))
            ? filter_var($value, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]])
            : false;
        if ($id === false) throw new InvalidArgumentException("Invalid $label.");
        return $id;
    }

    private static function text(mixed $value, string $label, ?int $limit = null): ?string
    {
        if ($value !== null && (!is_string($value) || ($limit !== null && mb_strlen($value, 'UTF-8') > $limit))) {
            throw new InvalidArgumentException("Invalid $label." . ($limit === null ? '' : " Use at most $limit characters."));
        }
        return $value;
    }
}
