<?php
declare(strict_types=1);

namespace App\MARK\Services;

use App\REX\Services\RexPublicUrlService;
use RuntimeException;

/** MARK only consumes public URLs provided by REX; it never resolves aliases or tokens. */
final class MarkPublicLinkService
{
    public function __construct(private RexPublicUrlService $rex) {}

    /** @param array<string,mixed> $source
     *  @return array{homepage_url:string,article_url:?string,playlist_url:?string}
     */
    public function get(array $source): array
    {
        $links = [
            'homepage_url' => 'https://colorfix.terrymarr.com/',
            'article_url' => null,
            'playlist_url' => null,
        ];

        $articleId = (int) ($source['article_id'] ?? 0);
        if ($articleId > 0) {
            $links['article_url'] = $this->rex->getPublicUrl('article', $articleId);
            if (!$links['article_url']) {
                throw new RuntimeException("REX has no permanent public URL for article {$articleId}.");
            }
        }

        $playlistId = (int) ($source['playlist_id'] ?? 0);
        if ($playlistId > 0) {
            $links['playlist_url'] = $this->rex->getPublicUrl('playlist', $playlistId);
            // A playlist may not yet have a permanent Public reservation.
        }

        return $links;
    }
}
