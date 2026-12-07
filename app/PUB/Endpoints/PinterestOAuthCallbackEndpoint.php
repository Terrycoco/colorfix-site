<?php
declare(strict_types=1);

namespace App\PUB\Endpoints;

use App\PUB\Dispatch\Pinterest\PinterestConnectionService;
use App\PUB\Errors\PubErrorReporter;
use App\SYSTEM\Services\AdminSession;
use PDO;
use RuntimeException;
use Throwable;

final class PinterestOAuthCallbackEndpoint
{
    private const STATE_TTL_SECONDS = 900;
    private const RETURN_PATH = '/admin/pub?stage=dispatch';

    public static function handle(PDO $pdo): void
    {
        header('Cache-Control: no-store');
        header('Referrer-Policy: no-referrer');
        if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'GET') {
            header('Allow: GET');
            http_response_code(405);
            return;
        }

        $session = new AdminSession();
        try {
            self::consumeValidState($_GET, $_SESSION, time());
        } catch (RuntimeException $e) {
            http_response_code(400);
            header('Content-Type: text/plain; charset=utf-8');
            echo $e->getMessage();
            return;
        } finally {
            $session->close();
        }

        if (isset($_GET['error'])) {
            self::redirectBack('denied', 'Pinterest authorization was declined.');
        }
        $code = $_GET['code'] ?? null;
        if (!is_string($code) || trim($code) === '') {
            self::redirectBack('error', 'Pinterest OAuth callback did not include a code.');
        }

        $service = new PinterestConnectionService($pdo);
        try {
            $service->handleCallback($code);
            self::redirectBack('connected', 'Pinterest connected.');
        } catch (Throwable $e) {
            try {
                $service->markAuthError($e->getMessage());
            } catch (Throwable) {
                // Keep the original exchange failure available to the operator.
            }

            (new PubErrorReporter(dirname(__DIR__, 3) . '/app/PUB/Errors/pub_errors.log'))
                ->report($e, ['stage' => 'dispatch', 'code' => 'pinterest_oauth_callback_failure']);
            self::redirectBack('error', $e->getMessage());
        }
    }

    /** Invalid responses must neither consume a valid state nor touch channel credentials. */
    private static function consumeValidState(array $query, array &$session, int $now): void
    {
        $state = $query['state'] ?? null;
        $expected = $session['pub_pinterest_oauth_state'] ?? null;
        if (!is_string($state) || !is_string($expected) || $expected === '' || !hash_equals($expected, $state)) {
            throw new RuntimeException('Pinterest OAuth state validation failed. Start authorization again.');
        }

        $createdAt = (int)($session['pub_pinterest_oauth_state_created_at'] ?? 0);
        if ($createdAt <= 0 || $createdAt > $now || $now - $createdAt > self::STATE_TTL_SECONDS) {
            throw new RuntimeException('Pinterest OAuth state expired. Start authorization again.');
        }

        unset($session['pub_pinterest_oauth_state'], $session['pub_pinterest_oauth_state_created_at'],
            $session['pub_pinterest_oauth_return']);
    }

    private static function redirectBack(string $status, string $message): never
    {
        $query = http_build_query(['pinterest_auth' => $status, 'message' => $message]);
        header('Location: ' . self::RETURN_PATH . '&' . $query, true, 302);
        exit;
    }
}
