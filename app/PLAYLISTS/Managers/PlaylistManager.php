<?php
declare(strict_types=1);

namespace App\PLAYLISTS\Managers;

use App\PLAYLISTS\Repos\PdoPlaylistRepository;
use App\PLAYLISTS\Services\PlaylistLandingService;
use App\PLAYLISTS\Services\PlaylistPhotoLibrarySyncService;
use App\REX\Repos\PdoRexReservationRepository;
use App\REX\Services\RexPlaylistExperienceSyncService;
use InvalidArgumentException;
use PDO;
use RuntimeException;
use Throwable;

final class PlaylistManager
{
    private PdoPlaylistRepository $playlists;
    private PlaylistLandingService $landing;

    public function __construct(
        private PDO $pdo
    ) {
        $this->playlists =
            new PdoPlaylistRepository(
                $this->pdo
            );

        $this->landing =
            new PlaylistLandingService(
                $this->playlists
            );
    }

    /**
     * Associate a source playlist with its saved article, without stealing an existing link.
     * Transaction must be held by the caller; this operation does not commit.
     * An existing link to the same article is accepted (idempotent).
     */
    public function associateArticle(int $playlistId, int $articleId): void
    {
        if ($playlistId <= 0 || $articleId <= 0) {
            throw new InvalidArgumentException('Valid playlist and article IDs are required.');
        }
        $linked = $this->playlists->lockArticleAssociation($playlistId);
        if ($linked !== null && $linked !== $articleId) {
            throw new \DomainException('This playlist already belongs to another article. Open it before overwriting.');
        }
        if ($linked === null) {
            $this->playlists->setArticleAssociation($playlistId, $articleId);
        }
    }

    /** For article-save coordination: lock and inspect existing association first. */
    public function linkedArticleForUpdate(int $playlistId): ?int
    {
        if ($playlistId <= 0) throw new InvalidArgumentException('Valid playlist ID required.');
        return $this->playlists->lockArticleAssociation($playlistId);
    }

    /** Return the sole source playlist ID for one article, or null if unlinked. */
    public function sourcePlaylistForArticle(int $articleId): ?int
    {
        if ($articleId <= 0) throw new InvalidArgumentException('Valid article ID required.');
        $rows = $this->playlists->findArticleSources($articleId);
        if (count($rows) > 1) throw new \DomainException('Article is linked to multiple playlists; manual repair required.');
        return $rows ? (int)$rows[0]['playlist_id'] : null;
    }

    /**
     * Change or remove article's optional playlist relationship.
     * Requires caller-held transaction. Never changes article copy or deletes records.
     */
    public function setArticleSource(int $articleId, ?int $playlistId): void
    {
        if ($articleId <= 0 || ($playlistId !== null && $playlistId <= 0)) {
            throw new InvalidArgumentException('Invalid article or playlist ID.');
        }
        $existing = $this->playlists->lockArticleSources($articleId);
        if (count($existing) > 1) throw new \DomainException('Article has multiple source playlists; resolve manually.');
        $priorId = $existing[0] ?? null;
        if ($priorId === $playlistId) return;
        if ($playlistId !== null) {
            $linked = $this->playlists->lockArticleAssociation($playlistId);
            if ($linked !== null && $linked !== $articleId) {
                throw new \DomainException('Selected playlist is already linked to another article.');
            }
        }
        if ($priorId !== null) $this->playlists->clearArticleAssociation($priorId, $articleId);
        if ($playlistId !== null) $this->playlists->setArticleAssociation($playlistId, $articleId);
    }

    /**
     * @return array<int, array<string, mixed>>
     */
    public function listAdminPlaylists(): array
    {
        return $this->playlists
            ->listAdminRows();
    }

    /**
     * Return the playlists tagged to one Project.
     *
     * @return array<int, array<string, mixed>>
     */
    public function listAdminPlaylistsByProjectId(
        int $projectId
    ): array {
        if ($projectId <= 0) {
            return [];
        }

        return $this->playlists
            ->listAdminRowsByProjectId(
                $projectId
            );
    }

    /**
     * @return array{
     *   playlist: array<string, mixed>,
     *   items: array<int, array<string, mixed>>
     * }|null
     */
    public function getAdminPlaylist(
        int $playlistId
    ): ?array {
        if ($playlistId <= 0) {
            return null;
        }

        $playlist =
            $this->playlists
                ->getAdminRowById(
                    $playlistId
                );

        if ($playlist === null) {
            return null;
        }

        return [
            'playlist' =>
                $playlist,

            'items' =>
                $this->playlists
                    ->getAdminItemRows(
                        $playlistId
                    ),
        ];
    }

    /**
     * @param array<string, mixed> $payload
     * @return array{playlist_id:int,project_id:?int,slug:string}
     */
    public function saveAdminPlaylist(
        array $payload
    ): array {
        $playlistId =
            isset($payload['playlist_id'])
                ? (int)$payload['playlist_id']
                : 0;

        $title =
            trim(
                (string)($payload['title'] ?? '')
            );

        $type =
            trim(
                (string)($payload['type'] ?? '')
            );

        if ($title === '') {
            throw new InvalidArgumentException(
                'title required'
            );
        }

        if ($type === '') {
            throw new InvalidArgumentException(
                'type required'
            );
        }

        $existing =
            $playlistId > 0
                ? $this->playlists
                    ->getAdminRowById(
                        $playlistId
                    )
                : null;

        /*
         * project_id is optional.
         *
         * - New playlist + project_id => attach it to that Project.
         * - New playlist without project_id => standalone playlist.
         * - Existing playlist without project_id in the payload => preserve
         *   its current Project relationship instead of accidentally clearing it.
         * - Existing playlist with project_id = null/0/blank => detach it.
         */
        if (array_key_exists('project_id', $payload)) {
            $rawProjectId = $payload['project_id'];

            $projectId =
                is_numeric($rawProjectId)
                && (int)$rawProjectId > 0
                    ? (int)$rawProjectId
                    : null;

        } elseif (
            $existing !== null
            && array_key_exists('project_id', $existing)
            && $existing['project_id'] !== null
        ) {
            $projectId =
                (int)$existing['project_id'];

        } else {
            $projectId = null;
        }

        $headline =
            trim(
                (string)($payload['headline'] ?? '')
            );

        $requestedSlug =
            trim(
                (string)($payload['slug'] ?? '')
            );

        $slugSource =
            $headline !== ''
                ? $headline
                : $title;

        if ($requestedSlug !== '') {
            $slug =
                $this->landing
                    ->generateSlug(
                        $requestedSlug,
                        $playlistId > 0
                            ? $playlistId
                            : null
                    );

        } elseif (!empty($existing['slug'])) {
            $slug =
                (string)$existing['slug'];

        } else {
            $slug =
                $this->landing
                    ->generateSlug(
                        $slugSource,
                        $playlistId > 0
                            ? $playlistId
                            : null
                    );
        }

        $publishedAt =
            $this->normalizePublishedAt(
                (string)($payload['published_at'] ?? '')
            );

        $row = [
            'project_id' =>
                $projectId,

            'title' =>
                $title,

            'type' =>
                $type,

            'is_active' =>
                isset($payload['is_active'])
                    ? (int)(bool)$payload['is_active']
                    : 1,

            'is_public' =>
                isset($payload['is_public'])
                    ? (int)(bool)$payload['is_public']
                    : 0,

            'slug' =>
                $slug !== ''
                    ? $slug
                    : null,

            'headline' =>
                $this->nullableString(
                    $headline
                ),

            'page_title' =>
                $this->nullableString(
                    (string)($payload['page_title'] ?? '')
                ),

            'meta_description' =>
                $this->nullableString(
                    (string)($payload['meta_description'] ?? '')
                ),

            'dek' =>
                $this->nullableString(
                    (string)($payload['dek'] ?? '')
                ),

            'intro_html' =>
                $this->nullableString(
                    (string)($payload['intro_html'] ?? '')
                ),

            'body_html' =>
                $this->nullableString(
                    (string)($payload['body_html'] ?? '')
                ),

            'hero_image_id' =>
                isset($payload['hero_image_id'])
                && is_numeric($payload['hero_image_id'])
                && (int)$payload['hero_image_id'] > 0
                    ? (int)$payload['hero_image_id']
                    : null,

            'hero_image_url' =>
                $this->nullableString(
                    (string)($payload['hero_image_url'] ?? '')
                ),

            'hero_alt' =>
                $this->nullableString(
                    (string)($payload['hero_alt'] ?? '')
                ),

            'indexable' =>
                isset($payload['indexable'])
                    ? (int)(bool)$payload['indexable']
                    : 1,

            'published_at' =>
                $publishedAt,
        ];

        if (array_key_exists('editorial_type', $payload)) {
            if ($payload['editorial_type'] !== null && !is_string($payload['editorial_type'])) {
                throw new InvalidArgumentException('editorial_type must be a string or null');
            }
            $row['editorial_type'] = $payload['editorial_type'];
        }

        $savedId =
            $this->playlists
                ->saveAdminRow(
                    $playlistId,
                    $row
                );

        return [
            'playlist_id' =>
                $savedId,

            'project_id' =>
                $projectId,

            'slug' =>
                $slug,
        ];
    }

    /**
     * Save the playlist's current slide set, then synchronize
     * the REX relationship graph to the saved playlist source.
     *
     * @param array<int, array<string, mixed>> $items
     * @return array{rex_sync:array<string,mixed>}
     */
    public function saveAdminItems(
        int $playlistId,
        array $items
    ): array {
        if ($playlistId <= 0) {
            throw new InvalidArgumentException(
                'playlist_id required'
            );
        }

        $ownsTransaction =
            !$this->pdo
                ->inTransaction();

        if ($ownsTransaction) {
            $this->pdo
                ->beginTransaction();
        }

        try {
            $photoSync =
                new PlaylistPhotoLibrarySyncService(
                    $this->pdo
                );

            $this->playlists
                ->saveAdminItems(
                    $playlistId,
                    $items,
                    [
                        $photoSync,
                        'normalizeItemForSave',
                    ]
                );

            /*
             * PLAYLISTS owns the source mutation.
             * REX owns REX identity/relationship behavior.
             *
             * The Manager coordinates the cross-domain consequence
             * after the playlist items have been persisted.
             */
            $rexSync =
                new RexPlaylistExperienceSyncService(
                    $this->pdo
                );

            $rexResult =
                $rexSync->syncPlaylist(
                    $playlistId
                );

            if (
                $ownsTransaction
                &&
                $this->pdo
                    ->inTransaction()
            ) {
                $this->pdo
                    ->commit();
            }

            return [
                'rex_sync' =>
                    $rexResult,
            ];

        } catch (Throwable $e) {
            if (
                $ownsTransaction
                &&
                $this->pdo
                    ->inTransaction()
            ) {
                $this->pdo
                    ->rollBack();
            }

            throw $e;
        }
    }

    /**
     * Permanently delete one Playlist and its Playlist-owned rows.
     *
     * Reservations follow object lifetime; links follow relationships.
     * Deleting the Playlist removes its REX reservations and their links.
     * PV reservations remain because the PV objects still exist.
     */
    public function deletePlaylist(
        int $playlistId
    ): bool {
        if ($playlistId <= 0) {
            throw new InvalidArgumentException(
                'playlist_id required'
            );
        }

        $existing =
            $this->playlists
                ->getAdminRowById(
                    $playlistId
                );

        if ($existing === null) {
            return false;
        }

        $ownsTransaction =
            !$this->pdo
                ->inTransaction();

        if ($ownsTransaction) {
            $this->pdo
                ->beginTransaction();
        }

        try {
            $rex =
                new PdoRexReservationRepository(
                    $this->pdo
                );

            /*
             * REX is the deletion gate.
             *
             * A Playlist may own several permanent REX identities:
             * Public, Concept, Client, Thumbs, etc.
             *
             * Delete each specific Playlist-owned REX reservation first.
             * If ANY reservation is locked, deleteREX() refuses it and this
             * outer transaction rolls every earlier REX deletion back.
             *
             * No Playlist-owned rows are touched until every applicable
             * REX identity has passed the gate.
             */
            $reservations =
                $rex->findByResource(
                    'playlist',
                    $playlistId,
                    500
                );

            foreach ($reservations as $reservation) {
                $rexDelete =
                    $rex->deleteREX(
                        (int)$reservation->id
                    );

                if (
                    ($rexDelete['ok'] ?? false)
                    !== true
                ) {
                    throw new RuntimeException(
                        (string)(
                            $rexDelete['message']
                            ?? "Playlist {$playlistId} cannot be deleted because its REX identity is protected."
                        )
                    );
                }
            }

            $this->playlists
                ->deleteItemsByPlaylistId(
                    $playlistId
                );

            $deleted =
                $this->playlists
                    ->deleteById(
                        $playlistId
                    );

            if ($deleted !== 1) {
                throw new RuntimeException(
                    "Playlist {$playlistId} was not deleted."
                );
            }

            if (
                $ownsTransaction
                &&
                $this->pdo
                    ->inTransaction()
            ) {
                $this->pdo
                    ->commit();
            }

            return true;

        } catch (Throwable $e) {
            if (
                $ownsTransaction
                &&
                $this->pdo
                    ->inTransaction()
            ) {
                $this->pdo
                    ->rollBack();
            }

            throw $e;
        }
    }

    /**
     * @return array<string, mixed>|null
     */
    public function setPublic(
        int $playlistId
    ): ?array {
        if ($playlistId <= 0) {
            return null;
        }

        $row =
            $this->playlists
                ->getAdminRowById(
                    $playlistId
                );

        if ($row === null) {
            return null;
        }

        $this->playlists
            ->setPublic(
                $playlistId,
                true
            );

        return [
            'playlist_id' =>
                $playlistId,

            'title' =>
                (string)($row['title'] ?? ''),

            'is_active' =>
                (int)($row['is_active'] ?? 0),

            'is_public' =>
                1,
        ];
    }

    private function nullableString(
        string $value
    ): ?string {
        $value =
            trim(
                $value
            );

        return $value !== ''
            ? $value
            : null;
    }

    private function normalizePublishedAt(
        string $value
    ): ?string {
        $value =
            trim(
                $value
            );

        if ($value === '') {
            return null;
        }

        $value =
            str_replace(
                'T',
                ' ',
                $value
            );

        if (strlen($value) === 16) {
            $value .= ':00';
        }

        return $value;
    }
}
