<?php
declare(strict_types=1);

namespace App\MARK\Endpoints;

use App\MARK\Repos\PdoMarkBeliefRepository;
use App\SYSTEM\Services\AdminAuthService;
use InvalidArgumentException;
use PDO;
use PDOException;
use Throwable;

/** Authenticated MARK Beliefs CRUD API. */
final class MarkBeliefEndpoint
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
            $repo = new PdoMarkBeliefRepository($pdo);
            $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
            if ($method === 'GET') {
                self::respond(200, ['ok' => true, 'items' => $repo->listAll()]);
                return;
            }
            if (!in_array($method, ['POST', 'DELETE'], true)) {
                header('Allow: GET, POST, DELETE');
                self::respond(405, ['ok' => false, 'error' => 'GET, POST or DELETE required.']);
                return;
            }
            $origin = (string) ($_SERVER['HTTP_ORIGIN'] ?? '');
            $host = (string) ($_SERVER['HTTP_HOST'] ?? '');
            if ($origin === '' || parse_url($origin, PHP_URL_HOST) !== explode(':', $host)[0]
                || parse_url($origin, PHP_URL_SCHEME) !== 'https') {
                self::respond(403, ['ok' => false, 'error' => 'Same-origin HTTPS request required.']);
                return;
            }
            if ($method === 'DELETE') {
                $id = filter_var($_GET['id'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
                if ($id === false || $id === null) throw new InvalidArgumentException('Invalid belief ID.');
                if (!$repo->delete((int) $id)) {
                    self::respond(404, ['ok' => false, 'error' => 'Belief not found.']);
                    return;
                }
                self::respond(200, ['ok' => true, 'deleted_id' => (int) $id]);
                return;
            }
            $body = json_decode(file_get_contents('php://input'), true, 512, JSON_THROW_ON_ERROR);
            if (!is_array($body) || array_is_list($body)) {
                throw new InvalidArgumentException('Expected a JSON belief object.');
            }
            self::respond(200, ['ok' => true, 'item' => $repo->save($body)]);
        } catch (InvalidArgumentException|\JsonException $error) {
            self::respond(400, ['ok' => false, 'error' => $error->getMessage()]);
        } catch (PDOException $error) {
            error_log('[MARK Beliefs] ' . $error);
            self::respond(500, ['ok' => false, 'error' => 'Belief database request failed.']);
        } catch (Throwable $error) {
            error_log('[MARK Beliefs] ' . $error);
            self::respond(500, ['ok' => false, 'error' => 'Belief request failed; check PHP error log.']);
        }
    }

    private static function respond(int $status, array $data): void
    {
        http_response_code($status);
        echo json_encode($data, JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
    }
}
