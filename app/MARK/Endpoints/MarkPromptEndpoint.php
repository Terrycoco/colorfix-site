<?php
declare(strict_types=1);

namespace App\MARK\Endpoints;

use App\MARK\Repos\PdoMarkPromptRepository;
use App\SYSTEM\Services\AdminAuthService;
use InvalidArgumentException;
use PDO;
use Throwable;

/** Admin-only list/edit access to MARK's existing mark_prompts records. */
final class MarkPromptEndpoint
{
    public static function handle(PDO $pdo): void
    {
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: private, no-store');
        header('X-Content-Type-Options: nosniff');
        try {
            if (AdminAuthService::fromPdo($pdo)->currentUser(true) === null) {
                self::respond(401, ['ok' => false, 'error' => 'Admin sign-in required.']);
                return;
            }
            $repo = new PdoMarkPromptRepository($pdo);
            $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
            if ($method === 'GET') {
                self::respond(200, ['ok' => true, 'items' => $repo->listAll()]);
                return;
            }
            if ($method !== 'POST') {
                header('Allow: GET, POST');
                self::respond(405, ['ok' => false, 'error' => 'GET or POST required.']);
                return;
            }

            $origin = (string) ($_SERVER['HTTP_ORIGIN'] ?? '');
            $host = (string) ($_SERVER['HTTP_HOST'] ?? '');
            if ($origin === '' ||
                parse_url($origin, PHP_URL_HOST) !== explode(':', $host)[0] ||
                parse_url($origin, PHP_URL_SCHEME) !== 'https') {
                self::respond(403, ['ok' => false, 'error' => 'Same-origin HTTPS request required.']);
                return;
            }
            $body = json_decode(file_get_contents('php://input'), true, 512, JSON_THROW_ON_ERROR);
            if (!is_array($body) || array_is_list($body) ||
                !is_string($body['prompt_key'] ?? null) ||
                !is_string($body['prompt_text'] ?? null)) {
                throw new InvalidArgumentException('Expected prompt_key and prompt_text strings.');
            }
            $key = trim($body['prompt_key']);
            $repo->updateText($key, $body['prompt_text']);
            self::respond(200, ['ok' => true, 'item' => $repo->findByKey($key)]);
        } catch (InvalidArgumentException|\JsonException $error) {
            self::respond(400, ['ok' => false, 'error' => $error->getMessage()]);
        } catch (Throwable $error) {
            error_log('[MARK Prompts] ' . $error);
            self::respond(500, ['ok' => false, 'error' => 'Prompt request failed; check PHP error log.']);
        }
    }

    private static function respond(int $status, array $body): void
    {
        http_response_code($status);
        echo json_encode($body, JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
    }
}
