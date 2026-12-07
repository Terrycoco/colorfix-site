<?php
declare(strict_types=1);
namespace App\REX\Services;

use App\REX\DTO\RexCreateReservationRequest;
use App\REX\Resolvers\RexResolverRegistryFactory;
use App\REX\Exceptions\RexNotFoundException;
use App\REX\Repos\PdoRexReservationRepository;
use PDO;
use DomainException;
use RuntimeException;

/** Atomic reserve/reuse and non-destructive alias registration for ARTICLES. */
final class RexArticleAliases
{
    public function __construct(private PDO $pdo) {}

    public static function alias(string $slug): string
    {
        if (ctype_digit($slug) || !preg_match('/^[a-z0-9]+(?:-[a-z0-9]+)*$/D', $slug)) {
            throw new DomainException('Article slug must contain lowercase letters, numbers and single hyphens.');
        }
        return 'articles/' . $slug;
    }

    /** Choose the original article alias even after a later slug change. */
    public static function permanentAlias(array $aliases): ?string
    {
        usort($aliases, static fn($a, $b): int => $a->id <=> $b->id);
        foreach ($aliases as $alias) {
            if (preg_match('~^articles/[a-z0-9]+(?:-[a-z0-9]+)*$~D', $alias->alias)) {
                return $alias->alias;
            }
        }
        return null;
    }

    public function ensure(int $articleId, string $slug, string $title): string
    {
        if ($articleId <= 0) throw new DomainException('Article ID required.');
        $alias = self::alias($slug);
        $owns = !$this->pdo->inTransaction();
        if ($owns) $this->pdo->beginTransaction();
        try {
            // ARTICLES holds the article row lock on save and publication.
            $repo = new PdoRexReservationRepository($this->pdo);
            $matches = $repo->findByResource('article', $articleId, 500, true);
            $active = array_values(array_filter($matches, static fn($r) => $r->status === 'active' && $r->revokedAt === null));
            if (count($active) > 1) throw new RuntimeException('Multiple active REX identities for article.');
            $reservation = $active[0] ?? null;
            if ($reservation && ($reservation->resolverKey !== 'article' || $reservation->resourceType !== 'article')) {
                throw new RuntimeException('Incompatible article REX reservation.');
            }
            if (!$reservation && $matches !== []) {
                throw new RuntimeException('Existing article REX identity is inactive.');
            }
            $existing = $repo->findByAlias($alias, true);
            if ($existing && (!$reservation || $existing->id !== $reservation->id)) {
                // Detect collision even if an older reservation is revoked.
                if ($existing->resourceType !== 'article' || $existing->resourceId !== $articleId || $existing->resolverKey !== 'article') {
                    throw new DomainException('Article slug is already reserved.');
                }
                throw new RuntimeException('Article alias belongs to a noncanonical reservation.');
            }
            if (!$reservation) {
                $request = new RexCreateReservationRequest($title, 'article', 'article', $articleId);
                $reservation = (new RexReserver($repo, new RexTokenGenerator()))->reserve($request);
            }
            if (!$existing) $repo->addAlias($reservation->id, $alias);
            $permanentAlias = self::permanentAlias($repo->listAliases($reservation->id, true)) ?? $alias;
            if ($owns) $this->pdo->commit();
            return '/' . $permanentAlias;
        } catch (\Throwable $e) {
            if ($owns && $this->pdo->inTransaction()) $this->pdo->rollBack();
            throw $e;
        }
    }

    /** Resolve a registered public alias, never fall back to the ARTICLES slug table. */
    public function publishedArticleId(string $slug): ?int
    {
        $alias = self::alias($slug);
        try {
            $resolved = (new RexResolver(
                new PdoRexReservationRepository($this->pdo),
                RexResolverRegistryFactory::build($this->pdo)
            ))->resolveAlias($alias, ['entry_point' => 'article_alias']);
        } catch (RexNotFoundException $e) {
            return null;
        }
        return ($resolved->resolverKey === 'article' && $resolved->resourceType === 'article')
            ? $resolved->resourceId : null;
    }
}
