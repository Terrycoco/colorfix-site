<?php
declare(strict_types=1);

namespace App\PUB\Dispatch;

use App\PUB\Dispatch\Auth\PinterestAuthService;
use App\PUB\Dispatch\Auth\YouTubeAuthService;
use App\PUB\Dispatch\Pinterest\PinterestImageShipper;
use App\PUB\Dispatch\Pinterest\PinterestShippingConfig;
use App\PUB\Dispatch\Pinterest\PinterestVideoShipper;
use App\PUB\Dispatch\YouTube\YouTubeShippingConfig;
use App\PUB\Dispatch\YouTube\YouTubeVideoShipper;
use App\ERR\Managers\ErrorManager;
use App\ERR\DTOs\ErrorReport;
use App\ERR\Repos\PdoErrorRepository;
use App\PUB\Errors\PubErrorHandler;
use App\PUB\Create\Video\VideoWorkerHealthService;
use App\PUB\Errors\CriticalErrorNotifier;
use App\PUB\Errors\PubErrorCode;
use App\PUB\Errors\PubErrorReporter;
use App\PUB\PubCom\PubComChannel;
use App\PUB\PubCom\PubComDisposition;
use App\PUB\PubCom\PubComManagerContract;
use App\PUB\PubCom\PubComSignal;
use App\PUB\PubCom\PubComWorkerContract;
use App\PUB\Repos\PdoPubAssetRepository;
use App\PUB\Repos\PdoPubErrorRepository;
use App\PUB\Support\ProductionSignature;
use App\REX\Repos\PdoRexReservationRepository;
use PDO;
use RuntimeException;
use Throwable;

/**
 * DISPATCH MANAGER
 *
 * Department head for Shipping.
 *
 * DispatchManager knows PUB workflow, not external API anatomy.
 *
 * It:
 *   - receives one queued asset ID released by Scheduler or Manual Send Now
 *   - accepts custody by moving queued -> shipping
 *   - reads only channel + mime_type to choose a shipping line
 *   - wakes only the required Shipper
 *   - hands the sealed package to that specialist unchanged
 *   - interprets PubCom readiness/preflight signals
 *   - persists the returned shipping receipt
 *   - moves successful assets shipping -> shipped
 *   - moves failed shipments shipping -> error/dispatch
 *   - stamps dispatched_at through the repository
 *   - records unexpected DISPATCH failures centrally
 *
 * It does NOT:
 *   - open/map Pinterest payload fields
 *   - know board IDs or OAuth tokens
 *   - perform API requests
 *   - rewrite pub_assets.package
 */
final class DispatchManager implements PubComManagerContract
{
    /*
     * Last-resort lifecycle safety net.
     *
     * The longest current one-shot driver leash is 15 minutes. Give the
     * detached route and its settlement wrapper another 15 minutes before
     * declaring a SHIPPING row abandoned.
     *
     * This does not replace normal Driver/Desk reporting; it catches cases
     * where the detached shell or host dies before it can report anything.
     */
    private const STALE_SHIPPING_SECONDS = 1800;

    private PubErrorReporter $errors;
    private ?ErrorManager $sharedErrors = null;
    private bool $recoveringThroughErr = false;
    private PdoPubAssetRepository $assets;
    private PdoRexReservationRepository $rex;

    /**
     * Lazily awakened shipping specialists.
     *
     * @var array<string, PubComWorkerContract>
     */
    private array $shippers = [];

    private ?PinterestShippingConfig $pinterestConfig = null;
    private ?PinterestAuthService $pinterestAuth = null;
    private ?YouTubeShippingConfig $youtubeConfig = null;
    private ?YouTubeAuthService $youtubeAuth = null;


    public function __construct(
        private PDO $pdo,
        private string $projectRoot,
    ) {
        $this->projectRoot =
            rtrim(
                trim(
                    $this->projectRoot
                ),
                DIRECTORY_SEPARATOR
            );


        if ($this->projectRoot === '') {
            throw new RuntimeException(
                'Dispatch Manager requires project root.'
            );
        }


        $this->assets =
            new PdoPubAssetRepository(
                $this->pdo
            );


        $this->rex =
            new PdoRexReservationRepository(
                $this->pdo
            );


        $this->errors =
            new PubErrorReporter(
                $this->projectRoot
                . '/app/PUB/Errors/pub_errors.log',
                new PdoPubErrorRepository(
                    $this->pdo
                ),
                new CriticalErrorNotifier(
                    $this->projectRoot
                )
            );
    }


    public function readiness(): PubComSignal
    {
        return PubComSignal::ready(
            'Dispatch Manager is ready.',
            [
                'department' =>
                    'dispatch',

                'manager' =>
                    self::class,
            ]
        );
    }


    /**
     * DISPATCH PubCom policy.
     *
     * A malformed package is one unit's problem.
     * An unavailable external shipping station stops that line.
     */
    public function handleSignal(
        PubComSignal $signal
    ): PubComDisposition {
        if ($signal->isReady()) {
            return PubComDisposition::make(
                $signal,
                PubComDisposition::CONTINUE,
                PubComDisposition::DISPLAY_NONE,
                false
            );
        }


        if ($signal->isNotice()) {
            return PubComDisposition::make(
                $signal,
                PubComDisposition::CONTINUE,
                PubComDisposition::DISPLAY_TOAST,
                true
            );
        }


        if ($signal->isIneligible()) {
            return PubComDisposition::make(
                $signal,
                PubComDisposition::SKIP_UNIT,
                PubComDisposition::DISPLAY_TOAST,
                true
            );
        }


        if ($signal->isUnavailable()) {
            return PubComDisposition::make(
                $signal,
                PubComDisposition::STOP_LINE,
                PubComDisposition::DISPLAY_POPUP,
                true
            );
        }


        throw new RuntimeException(
            "DISPATCH received an unsupported PubCom signal type '{$signal->type()}'."
        );
    }


    /**
     * Recovery/administrative sweep for assets already in Dispatch custody.
     *
     * Normal one-box entry is shipOne(pub_asset_id), which accepts a
     * QUEUED asset and owns the queued -> shipping transition.
     *
     * Scheduler does NOT move rows to shipping directly. When Scheduler releases
     * an asset, it calls shipOne(pub_asset_id), exactly like Manual Send Now.
     *
     * Repository methods expected:
     *
     *   listShipping()
     *   finalizeShipment(pub_asset_id, receipt, production_signature)
     *
     * @return array{
     *   shipped: array<int, array<string, mixed>>,
     *   failed: array<int, array<string, mixed>>
     * }
     */
    /**
     * Last-resort reconciliation for abandoned SHIPPING rows.
     *
     * Normal asynchronous routes are settled immediately by DispatchDesk.
     * This sweep exists only for catastrophic cases where the detached
     * driver/wrapper disappears before it can report success, failure, or
     * timeout.
     *
     * Every candidate is settled through failShipment() so the Manager
     * remains the lifecycle authority. A race with a late successful
     * completion is safe: failShipment() leaves SHIPPED rows untouched.
     *
     * @return array{
     *   checked: int,
     *   failed: array<int, array<string, mixed>>
     * }
     */
    public function reconcileStaleShipping(
        int $maxAgeSeconds = self::STALE_SHIPPING_SECONDS
    ): array {
        if ($maxAgeSeconds <= 0) {
            throw new RuntimeException(
                'Dispatch stale-shipping threshold must be greater than zero.'
            );
        }


        $candidates =
            $this->assets
                ->listShippingOlderThan(
                    $maxAgeSeconds
                );


        $failed = [];


        foreach (
            $candidates
            as $candidate
        ) {
            $pubAssetId =
                (int)(
                    $candidate[
                        'pub_asset_id'
                    ]
                    ?? 0
                );


            if ($pubAssetId <= 0) {
                continue;
            }


            $ageSeconds =
                (int)(
                    $candidate[
                        'shipping_age_seconds'
                    ]
                    ?? 0
                );


            try {
                $state =
                    $this->failShipment(
                        $pubAssetId,
                        'dispatch_stale_shipping',
                        'Dispatch shipment remained in SHIPPING for '
                        . $ageSeconds
                        . ' seconds without a final driver report.'
                    );


                /*
                 * If a concurrent successful completion won the race,
                 * failShipment() returns SHIPPED and no error is recorded.
                 */
                if (
                    strtolower(
                        trim(
                            (string)(
                                $state[
                                    'pipeline_stage'
                                ]
                                ?? ''
                            )
                        )
                    ) === 'error'
                ) {
                    $failed[] = [
                        'pub_asset_id' =>
                            $pubAssetId,

                        'shipping_age_seconds' =>
                            $ageSeconds,

                        'state' =>
                            $state,
                    ];
                }

            } catch (Throwable $e) {
                $this->errors
                    ->report(
                        $e,
                        [
                            'stage' =>
                                'dispatch',

                            'pub_asset_id' =>
                                $pubAssetId,

                            'code' =>
                                'dispatch_stale_reconciliation_failure',

                            'diagnostics' => [
                                'shipping_age_seconds' =>
                                    $ageSeconds,
                            ],
                        ]
                    );
            }
        }


        return [
            'checked' =>
                count(
                    $candidates
                ),

            'failed' =>
                $failed,
        ];
    }


    public function processShipping(): array
    {
        $shipped = [];
        $failed = [];
        $stoppedLines = [];


        foreach (
            $this->assets
                ->listShipping()
            as $index => $asset
        ) {
            $result =
                $this->processOneAsset(
                    $asset,
                    $index,
                    $stoppedLines
                );


            if (
                isset(
                    $result[
                        'shipped'
                    ]
                )
            ) {
                $shipped[] =
                    $result[
                        'shipped'
                    ];
            }


            if (
                isset(
                    $result[
                        'failed'
                    ]
                )
            ) {
                $failed[] =
                    $result[
                        'failed'
                    ];
            }


            if (
                !empty(
                    $result[
                        'stop_job'
                    ]
                )
            ) {
                break;
            }
        }


        return [
            'shipped' =>
                $shipped,

            'failed' =>
                $failed,
        ];
    }


    /**
     * Canonical one-box Dispatch entrypoint.
     *
     * Both Scheduler release and Manual Send Now call this exact method.
     *
     * DispatchManager owns custody:
     *
     *   queued -> shipping
     *
     * Once custody is accepted, every outcome must leave shipping:
     *
     *   success -> shipped
     *   failure -> error / dispatch
     *
     * Repository methods expected:
     *
     *   getById(pub_asset_id)
     *   markShipping(pub_asset_id)
     *   getShippingById(pub_asset_id)
     */
    /** Read-only status for ERR monitoring. Never claims or resends a shipment. */
    public function recoveryShipmentState(int $pubAssetId): ?array
    {
        if ($pubAssetId <= 0) return null;
        $stmt = $this->pdo->prepare('SELECT * FROM pub_assets WHERE pub_asset_id = :id LIMIT 1');
        $stmt->execute(['id' => $pubAssetId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        return $row === false ? null : $row;
    }

    /** Explicit ERR retry: preserve the existing single-asset shipping route. */
    public function shipOneForErrRecovery(int $pubAssetId): array
    {
        $this->recoveringThroughErr = true;
        try {
            return $this->shipOne($pubAssetId);
        } finally {
            $this->recoveringThroughErr = false;
        }
    }

    public function shipOne(
        int $pubAssetId,
        bool $notifyOnPublish = false
    ): array {
        if ($pubAssetId <= 0) {
            throw new RuntimeException(
                'Dispatch requires a valid pub_asset_id.'
            );
        }


        /*
         * Canonical first attempt:
         *
         *   queued -> shipping
         *
         * Explicit recovery:
         *
         *   error / dispatch -> shipping
         *
         * Scheduler does not pre-mark anything as shipping. A retry also
         * comes through this same one-box Dispatch entrypoint.
         */
        $candidate =
            $this->assets
                ->getById(
                    $pubAssetId
                );


        if ($candidate === null) {
            throw new RuntimeException(
                "PUB asset #{$pubAssetId} was not found."
            );
        }


        $stage =
            strtolower(
                trim(
                    (string)(
                        $candidate[
                            'pipeline_stage'
                        ]
                        ?? ''
                    )
                )
            );

        $errorStage =
            strtolower(
                trim(
                    (string)(
                        $candidate[
                            'error_stage'
                        ]
                        ?? ''
                    )
                )
            );

        $isDispatchRetry =
            $stage === 'error'
            && $errorStage === 'dispatch';


        if (
            $stage !== 'queued'
            && !$isDispatchRetry
        ) {
            throw new RuntimeException(
                "PUB asset #{$pubAssetId} is not ready for Dispatch; expected queued or a Dispatch-stage error."
            );
        }


        /*
         * TAKE CUSTODY.
         *
         * The Dispatch department, not Schedule, owns this transition.
         */
        $this->assets
            ->markShipping(
                $pubAssetId
            );


        $asset =
            $this->assets
                ->getShippingById(
                    $pubAssetId
                );


        if ($asset === null) {
            /*
             * We already accepted custody. Never strand the row at shipping.
             */
            try {
                $this->assets
                    ->markError(
                        $pubAssetId,
                        'dispatch',
                        'dispatch_failure',
                        'Dispatch accepted the asset but could not reload it from the Shipping dock.'
                    );
            } catch (Throwable) {
                /*
                 * Preserve the primary lifecycle failure.
                 */
            }


            throw new RuntimeException(
                "PUB asset #{$pubAssetId} could not be loaded after entering Shipping."
            );
        }


        $stoppedLines = [];


        $result =
            $this->processOneAsset(
                $asset,
                0,
                $stoppedLines,
                $notifyOnPublish
            );


        return [
            'ok' =>
                isset(
                    $result[
                        'shipped'
                    ]
                )
                || isset(
                    $result[
                        'in_progress'
                    ]
                ),

            ...$result,
        ];
    }


    /**
     * Accept a final delivery receipt from either a synchronous Shipper or
     * DispatchDesk after an asynchronous driver finishes.
     *
     * The caller does not write lifecycle state directly.
     */
    public function completeShipment(
        int $pubAssetId,
        array $receipt,
        bool $notifyOnPublish = false
    ): array {
        if ($pubAssetId <= 0) {
            throw new RuntimeException(
                'Dispatch completion requires a valid pub_asset_id.'
            );
        }


        if ($receipt === []) {
            throw new RuntimeException(
                'Dispatch completion requires a shipping receipt.'
            );
        }


        $asset =
            $this->assets
                ->getById(
                    $pubAssetId
                );


        if ($asset === null) {
            throw new RuntimeException(
                "PUB asset #{$pubAssetId} was not found while completing Dispatch."
            );
        }


        /*
         * Preserve only a permanent fingerprint of the FINAL Creator
         * ingredients that produced what actually left the building.
         *
         * The full pub_asset_orders row remains an in-house kitchen ticket
         * and is discarded by finalizeShipment() after the permanent
         * signature and shipping receipt are safely written.
         */
        $order =
            $this->assets
                ->getOrder(
                    $pubAssetId
                );


        if ($order === null) {
            throw new RuntimeException(
                "PUB asset #{$pubAssetId} has no filed CREATE order to fingerprint at shipment."
            );
        }


        $ingredients =
            $order[
                'ingredients'
            ]
            ?? null;


        if (!is_array($ingredients)) {
            throw new RuntimeException(
                "PUB asset #{$pubAssetId} has no valid filed ingredients to fingerprint at shipment."
            );
        }


        $productionSignature =
            ProductionSignature::fromIngredients(
                $ingredients
            );


        $state =
            $this->assets
                ->finalizeShipment(
                    $pubAssetId,
                    $receipt,
                    $productionSignature
                );


        /*
         * The external publication is now durably confirmed.
         *
         * Promote the PUBLIC Playlist REX tree from its temporary
         * DISPATCHED lock to permanent PUBLISHED protection.
         *
         * If this maintenance write ever fails, the prior DISPATCHED lock
         * remains in place, so the public URL is still protected. Do not
         * turn a successful shipment into a failed PUB asset merely because
         * the lock reason could not be promoted.
         */
        try {
            $this->setPublicPlaylistRexLockForAsset(
                $asset,
                true,
                'published'
            );
        } catch (Throwable $e) {
            try {
                $this->errors
                    ->report(
                        $e,
                        [
                            'stage' =>
                                'dispatch',

                            'pub_asset_id' =>
                                $pubAssetId,

                            'code' =>
                                'rex_publish_lock_promotion_failure',
                        ]
                    );
            } catch (Throwable) {
                error_log(
                    '[PUB Dispatch] Could not promote Public Playlist REX lock to published for asset #'
                    . $pubAssetId
                    . ': '
                    . $e->getMessage()
                );
            }
        }


        /*
         * SUCCESS NOTIFICATION
         *
         * notify_on_publish remains the generic Scheduler instruction for
         * channels that want a success email.
         *
         * YouTube is special operationally: every successfully shipped
         * YouTube video must notify Terry regardless of how it got here
         * (automatic Schedule, Send Now, or Retry Shipping), because the
         * uploaded video still needs Terry's manual PUBLIC step.
         *
         * The shipment is already durably SHIPPED before notification is
         * attempted. Mail trouble must never turn a successful shipment
         * into a Dispatch failure.
         */
        $channel =
            strtolower(
                trim(
                    (string)(
                        $asset[
                            'channel'
                        ]
                        ?? ''
                    )
                )
            );

        $shouldNotify =
            $notifyOnPublish
            || $channel === 'youtube';


        if ($shouldNotify) {
            try {
                $notifier =
                    new PublishNotifier(
                        $this->projectRoot
                    );


                $notifier->send(
                    (string)(
                        $asset[
                            'search_title'
                        ]
                        ?? ''
                    ),
                    (string)(
                        $asset[
                            'channel'
                        ]
                        ?? ''
                    )
                );

            } catch (Throwable $e) {
                try {
                    $this->errors
                        ->report(
                            $e,
                            [
                                'stage' =>
                                    'dispatch',

                                'pub_asset_id' =>
                                    $pubAssetId,

                                'channel' =>
                                    $channel !== ''
                                        ? $channel
                                        : null,

                                'code' =>
                                    'publish_notification_failure',
                            ]
                        );

                } catch (Throwable) {
                    error_log(
                        '[PUB Dispatch] Publish notification failed for asset #'
                        . $pubAssetId
                        . ': '
                        . $e->getMessage()
                    );
                }
            }
        }


        return $state;
    }


    /**
     * Accept a final failed/timeout report from DispatchDesk.
     *
     * A late failure report must never overwrite an asset that already
     * reached SHIPPED successfully.
     */
    /** Dispatch owns the queue transition; the repository owns the write. */
    public function requeueShipment(int $pubAssetId): array
    {
        return $this->assets->requeueFromShipping($pubAssetId);
    }

    /** Preserve each recognized failed attempt in PUB history, not ERR. */
    public function recordFailedDispatchAttempt(
        int $pubAssetId,
        string $code,
        string $message,
        ?array $diagnostics = null
    ): void {
        $this->errors->report(new RuntimeException($message), [
            'stage' => 'dispatch',
            'pub_asset_id' => $pubAssetId,
            'code' => $code,
            'diagnostics' => $diagnostics,
        ]);
    }

    public function failShipment(
        int $pubAssetId,
        string $code,
        string $message,
        ?array $diagnostics = null
    ): array {
        if ($pubAssetId <= 0) {
            throw new RuntimeException(
                'Dispatch failure requires a valid pub_asset_id.'
            );
        }


        $message =
            trim(
                $message
            );


        if ($message === '') {
            $message =
                'Dispatch shipment failed.';
        }


        $code =
            trim(
                $code
            );


        if ($code === '') {
            $code =
                'dispatch_failure';
        }


        $asset =
            $this->assets
                ->getById(
                    $pubAssetId
                );


        if ($asset === null) {
            throw new RuntimeException(
                "PUB asset #{$pubAssetId} was not found while settling Dispatch failure."
            );
        }


        $stage =
            strtolower(
                trim(
                    (string)(
                        $asset[
                            'pipeline_stage'
                        ]
                        ?? ''
                    )
                )
            );


        if ($stage === 'shipped') {
            return [
                'pub_asset_id' =>
                    $pubAssetId,

                'pipeline_stage' =>
                    'shipped',

                'ignored_late_failure' =>
                    true,
            ];
        }


        if (
            $stage === 'error'
            && strtolower(
                trim(
                    (string)(
                        $asset[
                            'error_stage'
                        ]
                        ?? ''
                    )
                )
            ) === 'dispatch'
        ) {
            return [
                'pub_asset_id' =>
                    $pubAssetId,

                'pipeline_stage' =>
                    'error',

                'error_stage' =>
                    'dispatch',

                'already_failed' =>
                    true,
            ];
        }


        if ($stage !== 'shipping') {
            throw new RuntimeException(
                "PUB asset #{$pubAssetId} is not awaiting a Dispatch result."
            );
        }


        // PUB owns classification and recovery step selection. Dispatch only
        // executes those reusable PUB steps and owns lifecycle operations.
        $recoveryHandler = new PubErrorHandler(
            new VideoWorkerHealthService($this->projectRoot)
        );
        $recoverySteps = $recoveryHandler->automaticDispatchSteps($asset, $diagnostics);
        if ($recoverySteps !== []) {
            $requeued = null;
            foreach ($recoverySteps as $step) {
                $result = $step->execute($this, $asset, $code, $message, $diagnostics);
                if (is_array($result) && ($result['pipeline_stage'] ?? '') === 'queued') {
                    $requeued = $result;
                }
            }
            if ($requeued !== null) {
                try {
                    $this->setPublicPlaylistRexLockForAsset($asset, false, null);
                } catch (Throwable $unlockError) {
                    $this->errors->report($unlockError, [
                        'stage' => 'dispatch',
                        'pub_asset_id' => $pubAssetId,
                        'code' => 'rex_dispatch_unlock_failure',
                    ]);
                }
                return $requeued;
            }
            // Attempt limit reached: the existing error/ERR path below applies.
        }

        $this->assets
            ->markError(
                $pubAssetId,
                'dispatch',
                $code,
                $message
            );


        /*
         * This is a definitive Dispatch failure, including failures reported
         * back later by an asynchronous driver. Record it in the permanent
         * PUB error log as well as on the asset row.
         */
        $centralCode =
            $this->centralErrorCodeForDispatchFailure(
                $asset,
                $code,
                $message
            );

        $this->reportPublishingFailure($asset, $pubAssetId, $code, $message, $diagnostics);


        /*
         * This dispatch definitively failed.
         *
         * Clear only temporary DISPATCHED locks. setREXLock() preserves
         * any rows that were already permanently PUBLISHED by an earlier
         * asset from this same Playlist experience.
         */
        try {
            $this->setPublicPlaylistRexLockForAsset(
                $asset,
                false,
                null
            );
        } catch (Throwable $e) {
            try {
                $this->errors
                    ->report(
                        $e,
                        [
                            'stage' =>
                                'dispatch',

                            'pub_asset_id' =>
                                $pubAssetId,

                            'code' =>
                                'rex_dispatch_unlock_failure',
                        ]
                    );
            } catch (Throwable) {
                error_log(
                    '[PUB Dispatch] Could not clear temporary Public Playlist REX dispatch lock for asset #'
                    . $pubAssetId
                    . ': '
                    . $e->getMessage()
                );
            }
        }


        return [
            'pub_asset_id' =>
                $pubAssetId,

            'pipeline_stage' =>
                'error',

            'error_stage' =>
                'dispatch',

            'error_code' =>
                $code,

            'error_message' =>
                $message,
        ];
    }


    private function processOneAsset(
        array $asset,
        int $index,
        array &$stoppedLines,
        bool $notifyOnPublish = false
    ): array {
        $pubAssetId =
            (int)(
                $asset[
                    'pub_asset_id'
                ]
                ?? 0
            );

        $lineKey = null;
        $pubComChannel = null;


        try {
            if ($pubAssetId <= 0) {
                throw new RuntimeException(
                    'DISPATCH received a shipping row without pub_asset_id.'
                );
            }


            $lineKey =
                $this->lineKeyForAsset(
                    $asset
                );


            if (
                isset(
                    $stoppedLines[
                        $lineKey
                    ]
                )
            ) {
                $stopped =
                    $stoppedLines[
                        $lineKey
                    ];


                $message =
                    trim(
                        (string)(
                            $stopped[
                                'error'
                            ]
                            ?? 'Dispatch shipping line is unavailable.'
                        )
                    );


                $this->assets
                    ->markError(
                        $pubAssetId,
                        'dispatch',
                        'dispatch_failure',
                        $message
                    );


                return [
                    'failed' => [
                        'index' =>
                            $index,

                        'pub_asset_id' =>
                            $pubAssetId,

                        'line' =>
                            $lineKey,

                        ...$stopped,
                    ],
                ];
            }


            $package =
                $this->packageFromAsset(
                    $asset
                );

            (new DispatchDestinationGuard($this->pdo))->check($package);

            $shipper =
                $this->shipperForAsset(
                    $asset
                );


            $gate =
                $this->authorizeShipper(
                    $shipper,
                    $package
                );


            $pubComChannel =
                $gate[
                    'channel'
                ];

            $disposition =
                $gate[
                    'disposition'
                ];


            if (
                !$disposition
                    ->shouldContinue()
            ) {
                $signal =
                    $disposition
                        ->signal();


                $failure = [
                    'index' =>
                        $index,

                    'pub_asset_id' =>
                        $pubAssetId,

                    'line' =>
                        $lineKey,

                    'error' =>
                        $signal
                            ->message(),

                    'pubcom' =>
                        $pubComChannel
                            ->dispositionsAsArray(),
                ];


                if (
                    $disposition
                        ->shouldStopLine()
                ) {
                    $stoppedLines[
                        $lineKey
                    ] = [
                        'error' =>
                            $signal
                                ->message(),

                        'pubcom' =>
                            $pubComChannel
                                ->dispositionsAsArray(),
                    ];
                }


                /*
                 * Dispatch already owns the box.
                 * A failed readiness/preflight gate must not strand it
                 * at pipeline_stage=shipping.
                 */
                $signalMessage =
                    $signal
                        ->message();


                $this->assets
                    ->markError(
                        $pubAssetId,
                        'dispatch',
                        'dispatch_failure',
                        $signalMessage
                    );


                /*
                 * PubCom explains the operational condition to the Manager.
                 * Once that condition actually prevents this Dispatch unit
                 * from shipping, it also belongs in the permanent error log.
                 */
                $this->reportPublishingFailure($asset, $pubAssetId, 'dispatch_failure', $signalMessage);


                return [
                    'failed' =>
                        $failure,

                    'stop_job' =>
                        $disposition
                            ->shouldStopJob(),
                ];
            }


            /*
             * PUBLIC URL SAFETY BOUNDARY.
             *
             * We are about to hand the sealed package to an external
             * provider. Protect the specific PUBLIC Playlist REX experience
             * and its current descendant REX tree before that can happen.
             *
             * If the Playlist was already published by an earlier asset,
             * setREXLock() preserves those permanent PUBLISHED locks while
             * temporarily protecting any newly-added descendants.
             */
            $this->setPublicPlaylistRexLockForAsset(
                $asset,
                true,
                'dispatched'
            );


            /*
             * SEALED PACKAGE BOUNDARY.
             *
             * DispatchManager does not open or map the package.
             */
            $shipment =
                DispatchShipmentResult::normalize(
                    $shipper
                        ->ship(
                            $pubAssetId,
                            $package,
                            $notifyOnPublish
                        )
                );


            /*
             * ASYNCHRONOUS SPECIALIST.
             *
             * The Manager does not know HOW the specialist continues the
             * shipment. It only understands that Dispatch still owns the box
             * and the final receipt will arrive later through DispatchDesk.
             */
            if (
                $shipment[
                    'status'
                ] ===
                DispatchShipmentResult::IN_PROGRESS
            ) {
                return [
                    'in_progress' => [
                        'index' =>
                            $index,

                        'pub_asset_id' =>
                            $pubAssetId,

                        'line' =>
                            $lineKey,

                        'state' => [
                            'pub_asset_id' =>
                                $pubAssetId,

                            'pipeline_stage' =>
                                'shipping',
                        ],

                        'details' =>
                            $shipment[
                                'details'
                            ],

                        'pubcom' =>
                            $pubComChannel
                                ->dispositionsAsArray(),
                    ],
                ];
            }


            $receipt =
                $shipment[
                    'receipt'
                ];


            /*
             * Manager owns the PUB lifecycle outcome. The repository owns
             * the physical row write.
             */
            $state =
                $this->completeShipment(
                    $pubAssetId,
                    $receipt,
                    $notifyOnPublish
                );


            return [
                'shipped' => [
                    'index' =>
                        $index,

                    'pub_asset_id' =>
                        $pubAssetId,

                    'line' =>
                        $lineKey,

                    'state' =>
                        $state,

                    'shipping_receipt' =>
                        $receipt,

                    'pubcom' =>
                        $pubComChannel
                            ->dispositionsAsArray(),
                ],
            ];

        } catch (Throwable $e) {
            if ($pubAssetId > 0) {
                try {
                    $this->assets
                        ->markError(
                            $pubAssetId,
                            'dispatch',
                            'dispatch_failure',
                            $e->getMessage()
                        );
                } catch (Throwable) {
                    /*
                     * Preserve the original DISPATCH exception.
                     */
                }


                /*
                 * If the exception happened after the external-dispatch
                 * safety lock was applied, clear only temporary DISPATCHED
                 * locks. Permanent PUBLISHED locks remain untouched.
                 *
                 * Calling this when no temporary lock was created is safe.
                 */
                try {
                    $this->setPublicPlaylistRexLockForAsset(
                        $asset,
                        false,
                        null
                    );
                } catch (Throwable $unlockError) {
                    try {
                        $this->errors
                            ->report(
                                $unlockError,
                                [
                                    'stage' =>
                                        'dispatch',

                                    'pub_asset_id' =>
                                        $pubAssetId,

                                    'code' =>
                                        'rex_dispatch_unlock_failure',
                                ]
                            );
                    } catch (Throwable) {
                        /*
                         * Preserve the original DISPATCH exception.
                         */
                    }
                }
            }


            $failure = [
                'pub_asset_id' => $pubAssetId,
                'error' => $e->getMessage(),
            ];
            $this->reportPublishingFailure($asset, $pubAssetId, 'dispatch_failure', $e->getMessage());


            return [
                'failed' => [
                    'index' =>
                        $index,

                    ...$failure,

                    'pubcom' =>
                        $pubComChannel
                            ? $pubComChannel
                                ->dispositionsAsArray()
                            : [],
                ],
            ];
        }
    }


    private function authorizeShipper(
        PubComWorkerContract $shipper,
        array $package
    ): array {
        $channel =
            new PubComChannel(
                $this
            );


        $shipper->connectPubCom(
            $channel
        );


        $readiness =
            $channel->report(
                $shipper->readiness()
            );


        if (
            !$readiness
                ->shouldContinue()
        ) {
            return [
                'channel' =>
                    $channel,

                'disposition' =>
                    $readiness,
            ];
        }


        $preflight =
            $channel->report(
                $shipper->preflight(
                    $package
                )
            );


        return [
            'channel' =>
                $channel,

            'disposition' =>
                $preflight,
        ];
    }


    private function lineKeyForAsset(
        array $asset
    ): string {
        $channel =
            strtolower(
                trim(
                    (string)(
                        $asset[
                            'channel'
                        ]
                        ?? ''
                    )
                )
            );

        $mimeType =
            strtolower(
                trim(
                    (string)(
                        $asset[
                            'mime_type'
                        ]
                        ?? ''
                    )
                )
            );


        if (
            $channel === 'pinterest'
            && str_starts_with(
                $mimeType,
                'image/'
            )
        ) {
            return 'pinterest.image';
        }


        if (
            $channel === 'pinterest'
            && str_starts_with(
                $mimeType,
                'video/'
            )
        ) {
            return 'pinterest.video';
        }


        if (
            $channel === 'youtube'
            && str_starts_with(
                $mimeType,
                'video/'
            )
        ) {
            return 'youtube.video';
        }


        throw new RuntimeException(
            "DISPATCH has no shipping route for channel '{$channel}' and mime_type '{$mimeType}'."
        );
    }


    private function shipperForAsset(
        array $asset
    ): PubComWorkerContract {
        $lineKey =
            $this->lineKeyForAsset(
                $asset
            );


        if (
            isset(
                $this->shippers[
                    $lineKey
                ]
            )
        ) {
            return $this->shippers[
                $lineKey
            ];
        }


        $shipper =
            match (
                $lineKey
            ) {
                'pinterest.image' =>
                    new PinterestImageShipper(
                        $this->pinterestConfig(),
                        $this->pinterestAuth()
                    ),

                'pinterest.video' =>
                    new PinterestVideoShipper(
                        $this->pinterestConfig(),
                        $this->pinterestAuth()
                    ),

                'youtube.video' =>
                    new YouTubeVideoShipper(
                        $this->youtubeConfig(),
                        $this->youtubeAuth()
                    ),

                default =>
                    throw new RuntimeException(
                        "DISPATCH has no Shipper registered for line '{$lineKey}'."
                    ),
            };


        $this->shippers[
            $lineKey
        ] =
            $shipper;


        return $shipper;
    }


    private function pinterestConfig(): PinterestShippingConfig
    {
        if (
            $this->pinterestConfig ===
            null
        ) {
            $this->pinterestConfig =
                new PinterestShippingConfig(
                    $this->pdo
                );
        }


        return $this->pinterestConfig;
    }


    private function pinterestAuth(): PinterestAuthService
    {
        if (
            $this->pinterestAuth ===
            null
        ) {
            $this->pinterestAuth =
                new PinterestAuthService(
                    $this->pdo
                );
        }


        return $this->pinterestAuth;
    }


    private function youtubeConfig(): YouTubeShippingConfig
    {
        if (
            $this->youtubeConfig ===
            null
        ) {
            $this->youtubeConfig =
                new YouTubeShippingConfig();
        }


        return $this->youtubeConfig;
    }


    private function youtubeAuth(): YouTubeAuthService
    {
        if (
            $this->youtubeAuth ===
            null
        ) {
            $this->youtubeAuth =
                new YouTubeAuthService(
                    $this->pdo
                );
        }


        return $this->youtubeAuth;
    }


    /**
     * Resolve the one PUBLIC Playlist REX experience for this PUB asset and
     * reconcile its lock state.
     *
     * PUB owns the decision to lock. REX owns the mechanics and descendant
     * propagation.
     *
     * Assets whose source is not a Playlist currently have no Playlist REX
     * tree to manage here.
     *
     * @return array<string,mixed>|null
     */
    private function setPublicPlaylistRexLockForAsset(
        array $asset,
        bool $locked,
        ?string $reason
    ): ?array {
        $sourceType =
            strtolower(
                trim(
                    (string)(
                        $asset[
                            'source_type'
                        ]
                        ?? ''
                    )
                )
            );

        $sourceId =
            (int)(
                $asset[
                    'source_id'
                ]
                ?? 0
            );

        if (
            $sourceType !== 'playlist'
            || $sourceId <= 0
        ) {
            return null;
        }

        /*
         * Each Playlist experience owns a distinct REX reservation.
         * We explicitly resolve PUBLIC; Concept and Client are not part of
         * PUB's permanence policy.
         */
        $matches =
            $this->rex
                ->findActiveByResourceIdsAndExperience(
                    'playlist_experience',
                    'playlist',
                    [$sourceId],
                    'public'
                );

        $reservation =
            $matches[
                $sourceId
            ]
            ?? null;

        if ($reservation === null) {
            throw new RuntimeException(
                "Playlist #{$sourceId} has no active Public Playlist REX reservation."
            );
        }

        $result =
            $this->rex
                ->setREXLock(
                    (int)$reservation->id,
                    $locked,
                    $reason
                );

        if (($result['ok'] ?? false) !== true) {
            throw new RuntimeException(
                trim(
                    (string)(
                        $result[
                            'message'
                        ]
                        ?? 'REX lock operation failed.'
                    )
                )
            );
        }

        return $result;
    }


    private function packageFromAsset(
        array $asset
    ): array {
        $package =
            $asset[
                'package'
            ]
            ?? null;


        if (is_array($package)) {
            if ($package === []) {
                throw new RuntimeException(
                    'DISPATCH received an empty package.'
                );
            }


            return $package;
        }


        if (
            is_string(
                $package
            )
            && trim(
                $package
            ) !== ''
        ) {
            $decoded =
                json_decode(
                    $package,
                    true
                );


            if (
                is_array(
                    $decoded
                )
                && $decoded !== []
            ) {
                return $decoded;
            }
        }


        throw new RuntimeException(
            'DISPATCH received an asset without a usable sealed package.'
        );
    }

    /** One ERR incident per failed shipping asset; the exact provider response is retained. */
    private function reportPublishingFailure(array $asset, int $assetId, string $providerCode, string $message, ?array $diagnostics = null): void
    {
        if ($this->recoveringThroughErr || $assetId <= 0) return;
        $channel = $this->channelForAsset($asset);
        if (!in_array($channel, ['pinterest', 'youtube'], true)) return;

        $auth = $this->isAuthenticationInterventionRequired($channel, $message)
            || $this->isAuthenticationInterventionRequired($channel, $providerCode);
        $number = $auth ? 4002 : 4003;
        $title = trim((string)($asset['search_title'] ?? $asset['title'] ?? ''));
        $description = ($channel === 'youtube' ? 'YouTube' : 'Pinterest')
            . ' publishing: ' . ($title !== '' ? $title : 'asset #' . $assetId);
        try {
            $report = new ErrorReport(
                department: 'PUB',
                message: $message,
                fallbackCfErrNum: $number,
                component: 'DISPATCH',
                operation: 'shipOne',
                resourceType: 'pub_asset',
                resourceId: $assetId,
                provider: $channel,
                httpStatus: isset($diagnostics['http_status']) ? (int)$diagnostics['http_status'] : null,
                extErrNum: isset($diagnostics['ext_err_num']) ? (string)$diagnostics['ext_err_num'] : null,
                nativeMessage: isset($diagnostics['native_message']) ? (string)$diagnostics['native_message'] : $message,
                technicalDetail: $message,
                context: [
                    'execution_context' => 'background',
                    'channel' => $channel,
                    'provider_code' => $providerCode,
                    'provider_message' => $message,
                    'asset_title' => $title,
                    'provider_diagnostics' => $diagnostics['context'] ?? null,
                ],
                bookmark: [
                    'operation' => 'PUB.DISPATCH.shipOne',
                    'description' => $description,
                    'params' => ['pub_asset_id' => $assetId],
                ],
                executionContext: 'background'
            );
            $loggedId = $this->errManager()->reportPackageAndHandle($report->toArray());
            if ($loggedId === null) {
                error_log('[PUB Dispatch] ERR could not record publishing failure for asset #' . $assetId);
            }
        } catch (Throwable $failure) {
            error_log('[PUB Dispatch] ERR reporting failure: ' . $failure->getMessage());
        }
    }

    private function errManager(): ErrorManager
    {
        if ($this->sharedErrors === null) {
            $this->sharedErrors = new ErrorManager(
                new PdoErrorRepository($this->pdo),
                $this->projectRoot . '/app/ERR/err_fallback.log',
                [
                    'pub.publish_auth_required' => fn() => new PubErrorHandler(new VideoWorkerHealthService($this->projectRoot)),
                    'pub.unexpected_publish_failure' => fn() => new PubErrorHandler(new VideoWorkerHealthService($this->projectRoot)),
                ],
                new \App\ERR\Repos\PdoExternalErrorCodeRepository($this->pdo)
            );
        }
        return $this->sharedErrors;
    }

    /**
     * Permanent PUB error code for a failed Dispatch unit.
     *
     * Keep the catalog conservative. Unknown failures retain the code
     * already supplied by the Dispatch path and therefore fall through
     * PubErrorPolicy as ordinary non-email errors.
     *
     * Auth loss is different: unattended publishing cannot recover without
     * Terry reconnecting the channel, so that condition is promoted to the
     * known critical code.
     */
    private function centralErrorCodeForDispatchFailure(
        array $asset,
        string $reportedCode,
        string $message
    ): string {
        $channel =
            $this->channelForAsset(
                $asset
            );


        if (
            $this->isAuthenticationInterventionRequired(
                $channel,
                $message
            )
        ) {
            return
                PubErrorCode::DISPATCH_AUTH_REVOKED;
        }


        $reportedCode =
            trim(
                $reportedCode
            );


        return
            $reportedCode !== ''
                ? $reportedCode
                : PubErrorCode::PUB_FAILURE;
    }


    private function channelForAsset(
        array $asset
    ): ?string {
        $channel =
            strtolower(
                trim(
                    (string)(
                        $asset[
                            'channel'
                        ]
                        ?? ''
                    )
                )
            );


        return
            $channel !== ''
                ? $channel
                : null;
    }


    /**
     * Current known critical automation failure:
     * provider authentication is unusable and requires human reconnection.
     *
     * YouTube currently surfaces this through a generic Shipper-unavailable
     * PubCom signal, so the provider message is the only preserved detail
     * that distinguishes auth loss from other station outages.
     */
    private function isAuthenticationInterventionRequired(
        ?string $channel,
        string $message
    ): bool {
        if (
            $channel !== 'youtube'
            && $channel !== 'pinterest'
        ) {
            return false;
        }


        $message =
            strtolower(
                trim(
                    $message
                )
            );


        if ($message === '') {
            return false;
        }


        foreach (
            [
                'invalid_grant',
                'expired or revoked',
                'token has been expired or revoked',
                'no refresh token is available',
                'reconnect youtube',
                'reconnect pinterest',
                'youtube is not connected',
                'pinterest is not connected',
                'pinterest access token is expired',
            ]
            as $needle
        ) {
            if (
                str_contains(
                    $message,
                    $needle
                )
            ) {
                return true;
            }
        }


        return false;
    }

}
