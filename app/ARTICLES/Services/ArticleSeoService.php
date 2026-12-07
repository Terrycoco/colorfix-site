<?php
declare(strict_types=1);

namespace App\ARTICLES\Services;

use App\ARTICLES\Repos\PdoArticleRepository;
use InvalidArgumentException;
use PDO;

/** Apply approved search metadata to an existing article only. */
final class ArticleSeoService
{
    private PdoArticleRepository $articles;

    public function __construct(PDO $pdo)
    {
        $this->articles = new PdoArticleRepository($pdo);
    }

    public function apply(int $id, string $seoTitle, string $description): array
    {
        $seoTitle = trim($seoTitle);
        $description = trim($description);
        if ($seoTitle === '' || mb_strlen($seoTitle) > 255 || $description === '' || mb_strlen($description) > 320) {
            throw new InvalidArgumentException('The approved SEO title and description must be nonempty and fit the article fields.');
        }
        $pdo = $this->articles->connection();
        $owns = !$pdo->inTransaction();
        if ($owns) $pdo->beginTransaction();
        try {
            $article = $this->articles->lockArticle($id);
            if (!$article) throw new InvalidArgumentException('The article selected by MARK no longer exists.');
            $changed = ($article['seo_title'] ?? null) !== $seoTitle || ($article['meta_description'] ?? null) !== $description;
            if ($changed) $this->articles->updateArticle($id, ['seo_title' => $seoTitle, 'meta_description' => $description]);
            if ($owns) $pdo->commit();
            return ['article_id' => $id, 'status' => $article['status'], 'changed' => $changed];
        } catch (\Throwable $e) {
            if ($owns && $pdo->inTransaction()) $pdo->rollBack();
            throw $e;
        }
    }
}
