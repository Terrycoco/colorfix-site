<?php
declare(strict_types=1);

namespace App\MARK\Services;

use App\MARK\Repos\PdoMarkPromptRepository;
use App\MARK\Repos\PdoMarkAudienceRepository;
use App\MARK\Repos\PdoMarkBeliefRepository;
use App\MARK\Repos\PdoMarkMatrixRepository;
use App\PHOTOS\Services\PhotoReplacementService;
use App\REX\Services\RexPublicUrlService;
use PDO;

/** Coordinates prompt + source snapshot + image packaging; no cross-department SQL. */
final class MarkExportService
{
    public function __construct(
        private MarkPromptService $prompts,
        private MarkSourceCollector $sources,
        private MarkPackageBuilder $packages,
        private MarkPublicLinkService $publicLinks,
        private \Closure $resolvePhotoLocalPath
    ) {}

    /**
     * @return string Temporary ZIP path. Authenticated HTTP adapter must stream then unlink.
     */
    public function export(
        string $analysisType,
        string $outputMode,
        ?int $articleId,
        ?int $playlistId,
        array $channels = []
    ): string {
        $prompt = $this->prompts->assemble($analysisType, $outputMode, $channels);
        $source = $this->sources->collect($outputMode, $articleId, $playlistId);
        $source['public_links'] = $this->publicLinks->get($source);
        return $this->packages->build($prompt, $source, $this->resolvePhotoLocalPath);
    }

    /** Composition using confirmed owning-department services. */
    public static function create(PDO $pdo, string $documentRoot): self
    {
        $photoFiles = new PhotoReplacementService($pdo, $documentRoot);
        return new self(
            new MarkPromptService(
                new PdoMarkPromptRepository($pdo),
                new PdoMarkAudienceRepository($pdo),
                new PdoMarkMatrixRepository($pdo),
                new PdoMarkBeliefRepository($pdo)
            ),
            MarkSourceProviderFactory::create($pdo),
            new MarkPackageBuilder(),
            new MarkPublicLinkService(new RexPublicUrlService($pdo)),
            \Closure::fromCallable([$photoFiles, 'localPath'])
        );
    }
}
