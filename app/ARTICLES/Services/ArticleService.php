<?php
declare(strict_types=1);

namespace App\ARTICLES\Services;

use App\ARTICLES\Repos\PdoArticleRepository;
use InvalidArgumentException;
use App\REX\Services\RexArticleAliases;

class ArticleService
{
    public function __construct(private PdoArticleRepository $repo) {}

    public function listArticles(array $filters, int $limit = 100, int $offset = 0): array
    {
        return $this->repo->listArticles($filters, $limit, $offset);
    }

    public function getArticle(int $id): ?array
    {
        $article = $this->repo->getArticleById($id);
        if (!$article) return null;
        $article['sections'] = $this->repo->listSections($id);
        $article['tags'] = $this->repo->getArticleTags($id);
        return $article;
    }

    public function saveArticle(array $payload): int
    {
        $title = trim((string)($payload['title'] ?? ''));
        $handle = trim((string)($payload['handle'] ?? ''));
        if (mb_strlen($handle, 'UTF-8') > 100) {
            throw new InvalidArgumentException('handle must be 100 characters or fewer');
        }
        $slug = trim((string)($payload['slug'] ?? ''));
        if ($title === '' || $slug === '') {
            throw new InvalidArgumentException('title and slug required');
        }

        $articleId = isset($payload['id']) ? (int)$payload['id'] : 0;
        $data = [
            'type' => trim((string)($payload['type'] ?? 'colorfix')) ?: 'colorfix',
            'title' => $title,
            'handle' => $handle !== '' ? $handle : null,
            'kicker' => $payload['kicker'] ?? null,
            'dek' => $payload['dek'] ?? null,
            'slug' => $slug,
            'meta_description' => $payload['meta_description'] ?? null,
            'hero_asset_id' => $payload['hero_asset_id'] ?? null,
            'hero_inset_asset_id' => $payload['hero_inset_asset_id'] ?? null,
            'hero_inset_positions' => $payload['hero_inset_positions'] ?? null,
            'hero_mobile_asset_id' => $payload['hero_mobile_asset_id'] ?? null,
            'cta_overrides' => $payload['cta_overrides'] ?? null,
            'featured' => !empty($payload['featured']) ? 1 : 0,
        ];

        $pdo = $this->repo->connection();
        $owns = !$pdo->inTransaction();
        if ($owns) $pdo->beginTransaction();
        try {
            if ($articleId > 0) {
                if (!$this->repo->lockArticle($articleId)) {
                    throw new InvalidArgumentException('Article not found');
                }
                $this->repo->updateArticle($articleId, $data);
            } else {
                $articleId = $this->repo->createArticle($data);
            }
            (new RexArticleAliases($pdo))->ensure($articleId, $slug, $title);

            if (!empty($data['featured'])) {
                $this->repo->setExclusiveFeatured($articleId);
            }

            $tagIds = $this->normalizeTagIds($payload['tags'] ?? []);
            if ($tagIds !== null) {
                $this->repo->setArticleTags($articleId, $tagIds);
            }

            if (array_key_exists('sections', $payload) && is_array($payload['sections'])) {
                $this->syncSections($articleId, $payload['sections']);
            }
            if ($owns) $pdo->commit();
            return $articleId;
        } catch (\Throwable $e) {
            if ($owns && $pdo->inTransaction()) $pdo->rollBack();
            throw $e;
        }
    }

    public function listTags(): array
    {
        return $this->repo->listTags();
    }

    public function deleteArticle(int $id): void
    {
        $article = $this->repo->getArticleById($id);
        if (!$article) {
            throw new InvalidArgumentException('Article not found');
        }
        if (($article['status'] ?? '') === 'published') {
            throw new InvalidArgumentException('Cannot delete a published article');
        }
        $this->repo->deleteArticle($id);
    }

    private function normalizeTagIds($tags): ?array
    {
        if ($tags === null) return null;
        if (!is_array($tags)) return null;

        $tagIds = [];
        foreach ($tags as $tag) {
            if (is_numeric($tag)) {
                $tagIds[] = (int)$tag;
                continue;
            }
            if (is_array($tag)) {
                if (!empty($tag['id'])) {
                    $tagIds[] = (int)$tag['id'];
                    continue;
                }
                $slug = trim((string)($tag['slug'] ?? ''));
                $name = trim((string)($tag['name'] ?? ''));
                if ($slug !== '' && $name !== '') {
                    $tagIds[] = $this->repo->upsertTag($slug, $name);
                }
            }
        }
        $tagIds = array_values(array_unique(array_filter($tagIds)));
        return $tagIds;
    }

    /** Synchronize an ordered section set after the caller has validated its ownership. */
    public function syncSections(int $articleId, array $sections): void
    {
        $sections = $this->normalizeSectionOrder($sections);
        $existing = $this->repo->listSections($articleId);
        $existingIds = array_map(static fn(array $row) => (int)$row['id'], $existing);
        $keepIds = [];

        $ownsTransaction = !$this->repo->connection()->inTransaction();
        if ($ownsTransaction) $this->repo->beginTransaction();
        try {
            if ($articleId > 0) {
                $this->repo->moveSectionSortOrdersOutOfTheWay($articleId);
            }

            foreach ($sections as $section) {
                if (!is_array($section)) continue;
                $sectionId = isset($section['id']) ? (int)$section['id'] : 0;
                if (!empty($section['delete']) && $sectionId > 0) {
                    $this->repo->deleteSection($sectionId);
                    continue;
                }
                $data = [
                    'sort_order' => $section['sort_order'] ?? 0,
                    'kind' => $section['kind'] ?? 'text',
                    'heading' => $section['heading'] ?? null,
                    'heading_level' => $section['heading_level'] ?? null,
                    'body' => $section['body'] ?? null,
                    'caption' => $section['caption'] ?? null,
                    'asset_id' => $section['asset_id'] ?? null,
                    'palette_id' => $section['palette_id'] ?? null,
                ];
                if ($sectionId > 0) {
                    $this->repo->updateSection($sectionId, $data);
                    $keepIds[] = $sectionId;
                } else {
                    $newId = $this->repo->createSection($articleId, $data);
                    $keepIds[] = $newId;
                }
            }

            $toDelete = array_diff($existingIds, $keepIds);
            foreach ($toDelete as $id) {
                $this->repo->deleteSection((int)$id);
            }

            if ($ownsTransaction) $this->repo->commit();
        } catch (\Throwable $e) {
            if ($ownsTransaction) $this->repo->rollBack();
            throw $e;
        }
    }

    private function normalizeSectionOrder(array $sections): array
    {
        $indexed = [];
        foreach ($sections as $idx => $section) {
            if (!is_array($section)) continue;
            $sortRaw = $section['sort_order'] ?? $idx;
            $sort = is_numeric($sortRaw) ? (float)$sortRaw : (float)$idx;
            $indexed[] = [
                'idx' => $idx,
                'sort' => $sort,
                'section' => $section,
            ];
        }
        usort($indexed, static function (array $a, array $b): int {
            if ($a['sort'] === $b['sort']) {
                return $a['idx'] <=> $b['idx'];
            }
            return $a['sort'] <=> $b['sort'];
        });
        $normalized = [];
        $i = 0;
        foreach ($indexed as $entry) {
            $section = $entry['section'];
            $section['sort_order'] = $i;
            $normalized[] = $section;
            $i++;
        }
        return $normalized;
    }
}
