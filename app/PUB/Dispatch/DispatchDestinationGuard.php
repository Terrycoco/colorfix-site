<?php
declare(strict_types=1);

namespace App\PUB\Dispatch;

use App\ARTICLES\Repos\PdoArticleRepository;
use App\PLAYLISTS\Managers\PlaylistManager;
use App\REX\Repos\PdoRexReservationRepository;
use App\REX\Services\RexArticleAliases;
use App\REX\Resolvers\RexResolverRegistryFactory;
use App\REX\Services\RexResolver;
use PDO;
use RuntimeException;

/** Validate site-owned destinations under public access rules before calling providers. */
final class DispatchDestinationGuard
{
    public function __construct(private PDO $pdo) {}

    public function check(array $package): void
    {
        foreach (['link', 'public_destination'] as $key) {
            $url = trim((string)($package[$key] ?? ''));
            if ($url !== '') $this->checkUrl($url, $key === 'public_destination');
        }
    }

    private function checkUrl(string $url, bool $mustBeColorFix): void
    {
        $parts = parse_url($url);
        if ($parts === false || !in_array(strtolower($parts['scheme'] ?? ''), ['http', 'https'], true)
            || empty($parts['host']) || isset($parts['user']) || isset($parts['pass'])) {
            throw new RuntimeException('The sealed destination is not a valid public URL.');
        }
        if (strtolower($parts['host']) !== 'colorfix.terrymarr.com') {
            if ($mustBeColorFix) throw new RuntimeException('The saved MARK destination must be a ColorFix permalink.');
            return;
        }

        $path = $parts['path'] ?? '/';
        if (preg_match('~^/articles/([^/]+)/?$~D', $path, $matches)) {
            $slug = rawurldecode($matches[1]);
            $public = ctype_digit($slug)
                ? (new PdoArticleRepository($this->pdo))->getPublishedArticle((int)$slug) !== null
                : (new RexArticleAliases($this->pdo))->publishedArticleId($slug) !== null;
            if (!$public) throw new RuntimeException('Publish the destination article on ColorFix before external dispatch.');
            return;
        }
        if (preg_match('~^/t/([^/]+)/?$~D', $path, $matches)) {
            $token = rawurldecode($matches[1]);
            $reservations = new PdoRexReservationRepository($this->pdo);
            $reservation = $reservations->findByToken($token);
            if (!$reservation || $reservation->status !== 'active' || $reservation->revokedAt !== null) {
                throw new RuntimeException('The destination REX reservation is unavailable.');
            }
            if ($reservation->resourceType === 'article' && $reservation->resolverKey === 'article') {
                if (!(new PdoArticleRepository($this->pdo))->getPublishedArticle($reservation->resourceId)) {
                    throw new RuntimeException('Publish the destination article on ColorFix before external dispatch.');
                }
                return;
            }
            if ($reservation->resourceType === 'playlist' && $reservation->resolverKey === 'playlist_experience') {
                $experience = $reservation->experienceKey ?? ($reservation->context['experience_key'] ?? '');
                $playlist = (new PlaylistManager($this->pdo))->getAdminPlaylist($reservation->resourceId)['playlist'] ?? [];
                if ($experience !== 'public' || empty($playlist['is_active']) || empty($playlist['is_public'])) {
                    throw new RuntimeException('Make the destination playlist active and public on ColorFix before external dispatch.');
                }
                (new RexResolver($reservations, RexResolverRegistryFactory::build($this->pdo)))->resolveToken($token);
                return;
            }
        }
        if ($mustBeColorFix || preg_match('~^/(?:admin|api|sas)(?:/|$)~', $path)) {
            throw new RuntimeException('The sealed link does not identify an accessible ColorFix article or playlist.');
        }
    }
}
