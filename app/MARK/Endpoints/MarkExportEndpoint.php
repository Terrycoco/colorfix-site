<?php
declare(strict_types=1);

namespace App\MARK\Endpoints;

use App\MARK\Services\MarkExportService;
use App\MARK\Services\MarkExportException;
use App\SYSTEM\Services\AdminAuthService;
use InvalidArgumentException;
use PDO;
use Throwable;

/** Authenticated, read-only MARK analysis ZIP download. */
final class MarkExportEndpoint
{
    public static function handle(PDO $pdo, string $documentRoot): void
    {
        $zipPath = null;
        header('Cache-Control: private, no-store');
        header('X-Content-Type-Options: nosniff');

        try {
            if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') {
                header('Allow: GET');
                self::error(405, 'GET required.');
                return;
            }

            // Authenticate before revealing source content or preparing files.
            if (AdminAuthService::fromPdo($pdo)->currentUser(true) === null) {
                self::error(401, 'Administrator authentication required.');
                return;
            }

            $type = strtolower(trim((string) ($_GET['analysis_type'] ?? '')));
            $mode = strtolower(trim((string) ($_GET['source_mode'] ?? $_GET['output_mode'] ?? '')));
            if (!preg_match('/^[a-z][a-z0-9_]{0,99}$/D', $type)) {
                throw new InvalidArgumentException('Invalid analysis_type.');
            }
            if (!in_array($mode, ['article_only', 'playlist_only', 'article_and_playlist', 'article', 'playlist', 'both'], true)) {
                throw new InvalidArgumentException('Invalid output_mode.');
            }

            $mode = match ($mode) {
                'article' => 'article_only',
                'playlist' => 'playlist_only',
                'both' => 'article_and_playlist',
                default => $mode,
            };
            $channelsInput = $_GET['channels'] ?? $_GET['channel'] ?? [];
            if (is_string($channelsInput)) {
                $channels = array_values(array_filter(array_map('trim', explode(',', $channelsInput))));
            } elseif (is_array($channelsInput) && array_is_list($channelsInput)) {
                $channels = $channelsInput;
            } else {
                throw new InvalidArgumentException('channels must be a comma-separated string or list.');
            }
            if (count($channels) > 3) {
                throw new InvalidArgumentException('At most three channels can be requested.');
            }
            foreach ($channels as $channel) {
                if (!is_string($channel)) throw new InvalidArgumentException('Invalid channel.');
            }

            $articleId = self::positiveId($_GET['article_id'] ?? null);
            $playlistId = self::positiveId($_GET['playlist_id'] ?? null);
            $exportMode = $_GET['export_mode'] ?? 'full';
            if (!is_string($exportMode)) throw new InvalidArgumentException('Invalid MARK export mode.');
            if ($mode !== 'playlist_only' && $articleId === null) {
                throw new InvalidArgumentException('A valid article_id is required.');
            }
            if ($mode !== 'article_only' && $playlistId === null) {
                throw new InvalidArgumentException('A valid playlist_id is required.');
            }

            $zipPath = MarkExportService::create($pdo, $documentRoot)->export(
                $type,
                $mode,
                $mode === 'playlist_only' ? null : $articleId,
                $mode === 'article_only' ? null : $playlistId,
                $channels,
                $exportMode
            );
            $size = filesize($zipPath);
            if ($size === false || $size <= 0) {
                throw new \RuntimeException('MARK produced an empty ZIP.');
            }
            $name = sprintf('mark-%s-%s-%s.zip', $type, $mode,
                $mode === 'article_only' ? 'article-' . $articleId :
                ($mode === 'playlist_only' ? 'playlist-' . $playlistId : 'article-' . $articleId . '-playlist-' . $playlistId));
            if ($exportMode === 'gaps_only') $name = substr($name, 0, -4) . '-gaps-only.zip';

            header('Content-Type: application/zip');
            header('Content-Disposition: attachment; filename="' . $name . '"');
            header('Content-Length: ' . $size);
            readfile($zipPath);
        } catch (InvalidArgumentException $error) {
            self::error(400, $error->getMessage());
        } catch (MarkExportException $error) {
            self::error(422, $error->getMessage());
        } catch (Throwable $error) {
            $reference = uniqid('mark-');
            error_log("[MARK Export] {$reference} " . $error);
            self::error(500, "MARK could not build the AI package. Retry, or share error reference {$reference} if it persists.");
        } finally {
            if ($zipPath !== null && is_file($zipPath)) {
                @unlink($zipPath);
            }
        }
    }

    private static function positiveId(mixed $input): ?int
    {
        if (!is_scalar($input)) return null;
        $id = filter_var((string) $input, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
        return $id === false ? null : $id;
    }

    private static function error(int $status, string $message): void
    {
        if (headers_sent()) return;
        http_response_code($status);
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode(['ok' => false, 'error' => $message], JSON_INVALID_UTF8_SUBSTITUTE | JSON_THROW_ON_ERROR);
    }
}
