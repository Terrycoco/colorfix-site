<?php
declare(strict_types=1);

namespace App\REX\Services;

use App\REX\Contracts\RexReservationRepositoryInterface;
use App\REX\DTO\RexReservation;
use App\REX\Repos\PdoRexReservationRepository;
use InvalidArgumentException;
use PDO;
use RuntimeException;

/** REX-owned, read-only discovery of an existing permanent public URL. */
final class RexPublicUrlService
{
    public const ORIGIN = 'https://colorfix.terrymarr.com';

    private RexReservationRepositoryInterface $reservations;

    public function __construct(PDO $pdo, ?RexReservationRepositoryInterface $reservations = null)
    {
        $this->reservations = $reservations ?? new PdoRexReservationRepository($pdo);
    }

    /**
     * Returns an existing stable URL, or null if no matching reservation exists.
     *
     * ARTICLE: prefers its registered /articles/... alias over the /t/ token.
     * PLAYLIST: defaults to the Public experience (never a Client/Concept link).
     * OTHER: requires an experience if several distinct active identities exist.
     *
     * This does not create reservations or guarantee that source content is published.
     */
    public function getPublicUrl(string $resourceType, int $resourceId, ?string $experience = null): ?string
    {
        $resourceType = strtolower(trim($resourceType));
        if ($resourceType === '' || $resourceId <= 0) {
            throw new InvalidArgumentException('Resource type and positive resource ID are required.');
        }
        $experience = $experience === null ? null : strtolower(trim($experience));
        if ($resourceType === 'playlist' && ($experience === null || $experience === '')) {
            $experience = 'public';
        }

        $matches = array_values(array_filter(
            $this->reservations->findByResource($resourceType, $resourceId, 500),
            static function (RexReservation $r) use ($resourceType, $experience): bool {
                if ($r->resourceType !== $resourceType || $r->status !== 'active' || $r->revokedAt !== null) {
                    return false;
                }
                if ($resourceType === 'article' && $r->resolverKey !== 'article') return false;
                if ($resourceType === 'playlist' && $r->resolverKey !== 'playlist_experience') return false;
                if ($experience !== null && $experience !== '') {
                    return strtolower((string)($r->experienceKey ?? ($r->context['experience_key'] ?? ''))) === $experience;
                }
                return true;
            }
        ));
        if ($matches === []) return null;

        usort($matches, static fn(RexReservation $a, RexReservation $b): int => $a->id <=> $b->id);
        if ($resourceType !== 'playlist' && count($matches) > 1) {
            throw new RuntimeException('More than one active REX identity matches this resource; specify an experience or resolve the conflict.');
        }
        $selected = $matches[0];

        if ($resourceType === 'article') {
            $aliases = $this->reservations->listAliases($selected->id);
            foreach ($aliases as $alias) {
                if (preg_match('~^articles/[a-z0-9]+(?:-[a-z0-9]+)*$~D', $alias->alias)) {
                    return self::ORIGIN . '/' . $alias->alias;
                }
            }
        }

        return self::ORIGIN . '/t/' . rawurlencode($selected->token);
    }
}
