<?php
declare(strict_types=1);

namespace App\ANA\Endpoints;

use App\ANA\Repos\PdoANAReportRepository;
use App\ANA\Services\ANAReportService;
use PDO;
use Throwable;

final class EventsEndpoint
{
    public static function handle(PDO $pdo): void
    {
        header('Content-Type: application/json; charset=UTF-8');

        try {
            $method = strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));
            $service = new ANAReportService(
                new PdoANAReportRepository($pdo)
            );

            if ($method === 'GET') {
                self::handleGet($service);
            }

            if ($method === 'DELETE') {
                self::handleDelete($service);
            }

            self::respond([
                'ok' => false,
                'error' => 'GET or DELETE only',
            ], 405);
        } catch (Throwable $e) {
            self::respond([
                'ok' => false,
                'error' => $e->getMessage(),
            ], 500);
        }
    }

    private static function handleGet(ANAReportService $service): void
    {
        if (isset($_GET['clickpath_event_id'])) {
            $id = filter_var($_GET['clickpath_event_id'], FILTER_VALIDATE_INT);
            if (!$id || $id < 1) {
                self::respond(['ok' => false, 'error' => 'A positive event ID is required'], 400);
            }
            self::respond(['ok' => true, 'items' => $service->listClickpath($id)]);
        }

        $resourceType = trim((string)($_GET['resource_type'] ?? ''));
        $resourceId = (int)($_GET['resource_id'] ?? 0);
        $eventKey = trim((string)($_GET['event_key'] ?? ''));
        $targetUrl = trim((string)($_GET['target_url'] ?? ''));

        // Missing source_label means SQL NULL (Direct); a label may aggregate multiple src values.
        $sourceLabel = array_key_exists('source_label', $_GET)
            ? (string)$_GET['source_label']
            : null;

        if ($resourceType === '' || $eventKey === '' ||
            ($resourceType === 'outbound_link' ? $targetUrl === '' : $resourceId <= 0)) {
            self::respond([
                'ok' => false,
                'error' => 'resource_type, event_key, and resource identifier required',
            ], 400);
        }

        self::respond([
            'ok' => true,
            'items' => $service->listEventsForResource(
                $resourceType,
                $resourceId,
                $eventKey,
                $sourceLabel,
                $resourceType === 'outbound_link' ? $targetUrl : null
            ),
        ]);
    }

    private static function handleDelete(ANAReportService $service): void
    {
        $input = json_decode(
            (string)file_get_contents('php://input'),
            true
        );

        $id = (int)($input['id'] ?? 0);

        if ($id <= 0) {
            self::respond([
                'ok' => false,
                'error' => 'id required',
            ], 400);
        }

        if (!$service->deleteEventById($id)) {
            self::respond([
                'ok' => false,
                'error' => 'Analytics event not found',
            ], 404);
        }

        self::respond([
            'ok' => true,
            'deleted' => 1,
            'id' => $id,
        ]);
    }

    private static function respond(array $payload, int $status = 200): void
    {
        http_response_code($status);
        echo json_encode($payload, JSON_UNESCAPED_SLASHES);
        exit;
    }
}
