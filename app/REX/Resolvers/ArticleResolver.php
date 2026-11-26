<?php
declare(strict_types=1);
namespace App\REX\Resolvers;

use App\ARTICLES\Repos\PdoArticleRepository;
use App\REX\Contracts\RexResolverInterface;
use App\REX\DTO\{RexReservation, RexReservationDescriptor, RexResolutionBehavior, RexResolutionRequest, RexResolutionResult, RexShareMetadata};
use App\REX\Exceptions\RexNotFoundException;
use PDO;

/** REX resolves the permanent article identity; ARTICLES owns publication and rendering. */
final class ArticleResolver implements RexResolverInterface
{
    public function __construct(private PDO $pdo) {}

    public function resolve(RexResolutionRequest $request): RexResolutionResult
    {
        if ($request->resourceType !== 'article') throw new RexNotFoundException('Invalid article reservation.');
        $article = (new PdoArticleRepository($this->pdo))->getPublishedArticle($request->resourceId);
        if (!$article) throw new RexNotFoundException('Published article not found.');
        $slug = (string)$article['slug'];
        return new RexResolutionResult(
            'article', 'article', $request->resourceId, RexResolutionBehavior::REDIRECT,
            new RexShareMetadata((string)$article['title'], (string)($article['meta_description'] ?: $article['dek'] ?: ''), null),
            ['path' => '/articles/' . rawurlencode($slug)],
            ['reservation_id' => $request->reservation->id, 'resource_type' => 'article', 'resource_id' => $request->resourceId]
        );
    }

    public function describe(RexReservation $reservation): RexReservationDescriptor
    {
        return $this->descriptor($reservation->resourceType, $reservation->resourceId);
    }

    public function previewDescribe(string $resourceType, int $resourceId, array $context): RexReservationDescriptor
    {
        return $this->descriptor($resourceType, $resourceId);
    }

    private function descriptor(string $resourceType, int $id): RexReservationDescriptor
    {
        if ($resourceType !== 'article') throw new RexNotFoundException('Invalid article type.');
        $article = (new PdoArticleRepository($this->pdo))->getArticleById($id);
        if (!$article) throw new RexNotFoundException('Article not found.');
        return new RexReservationDescriptor((string)$article['title'], ['resource_type' => 'article', 'resource_id' => $id]);
    }
}
