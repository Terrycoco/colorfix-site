<?php
declare(strict_types=1);

namespace App\MARK\Services;

use App\MARK\Repos\PdoMarkPromptRepository;
use App\MARK\Repos\PdoMarkAudienceRepository;
use App\MARK\Repos\PdoMarkBeliefRepository;
use App\MARK\Repos\PdoMarkMatrixRepository;
use App\MARK\Repos\PdoMarkAnalysisRepository;
use App\PHOTOS\Services\PhotoReplacementService;
use App\REX\Services\RexPublicUrlService;
use PDO;
use InvalidArgumentException;

/** Coordinates prompt + source snapshot + image packaging; no cross-department SQL. */
final class MarkExportService
{
    public function __construct(
        private MarkPromptService $prompts,
        private MarkSourceCollector $sources,
        private MarkPackageBuilder $packages,
        private MarkPublicLinkService $publicLinks,
        private \Closure $resolvePhotoLocalPath,
        private PdoMarkAnalysisRepository $analyses
    ) {}

    /**
     * @return string Temporary ZIP path. Authenticated HTTP adapter must stream then unlink.
     */
    public function export(
        string $analysisType,
        string $outputMode,
        ?int $articleId,
        ?int $playlistId,
        array $channels = [],
        string $exportMode = 'full'
    ): string {
        if (!in_array($exportMode, ['full', MarkGapsOnly::MODE], true)) {
            throw new InvalidArgumentException('Invalid MARK export mode.');
        }
        $prompt = $this->prompts->assemble($analysisType, $outputMode, $channels);
        $source = $this->sources->collect($outputMode, $articleId, $playlistId);
        $source['public_links'] = $this->publicLinks->get($source);
        if ($exportMode === MarkGapsOnly::MODE) {
            $saved = $this->analyses->find($prompt['analysis_type'], $prompt['source_mode'], $articleId ?? 0, $playlistId ?? 0);
            [$prompt, $source] = MarkGapsOnly::prepareExport($prompt, $source, $saved);
        }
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
            \Closure::fromCallable([$photoFiles, 'localPath']),
            new PdoMarkAnalysisRepository($pdo)
        );
    }
}
