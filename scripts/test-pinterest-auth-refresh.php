<?php
declare(strict_types=1);

namespace App\PUB\Dispatch\Auth {
    // Only the token endpoint transport is replaced. Encrypt, persist and reload real envelopes.
    function curl_init(string $url): object { return (object)['url' => $url]; }
    function curl_setopt_array(object $handle, array $options): bool { $handle->options = $options; return true; }
    function curl_exec(object $handle): string {
        parse_str($handle->options[CURLOPT_POSTFIELDS], $fields);
        $GLOBALS['pinterestFixtureRequests'][] = [$handle->url, $fields, $handle->options[CURLOPT_HTTPHEADER]];
        [$handle->status, $response] = array_shift($GLOBALS['pinterestFixtureResponses']);
        return json_encode($response, JSON_THROW_ON_ERROR);
    }
    function curl_getinfo(object $handle, int $option): int { return $handle->status; }
    function curl_error(object $handle): string { return ''; }
    function curl_close(object $handle): void {}
}

namespace {
    use App\Lib\SecretBox;
    use App\PUB\Dispatch\Auth\PdoPubChannelAuthRepository;
    use App\PUB\Dispatch\Auth\PinterestAuthConfig;
    use App\PUB\Dispatch\Auth\PinterestAuthService;

    if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
    require_once __DIR__ . '/../api/autoload.php';

    putenv('PUBLISHING_AUTH_ENCRYPTION_KEY=isolated-fixture-secret');
    putenv('PINTEREST_APP_ID=test-app');
    putenv('PINTEREST_APP_SECRET=test-app-secret');
    putenv('PINTEREST_REDIRECT_URI=https://example.test/pinterest-oauth-callback.php');

    $pdo = new PDO('sqlite::memory:', null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
    $pdo->sqliteCreateFunction('UTC_TIMESTAMP', static fn() => gmdate('Y-m-d H:i:s'));
    $pdo->exec('CREATE TABLE publishing_channels (
        publishing_channel_id INTEGER PRIMARY KEY, channel_key TEXT, status TEXT, encrypted_auth_payload BLOB,
        auth_nonce BLOB, auth_tag BLOB, auth_key_ref TEXT, auth_encryption_alg TEXT, auth_expires_at TEXT,
        auth_refreshed_at TEXT, metadata_json TEXT
    )');
    $pdo->prepare("INSERT INTO publishing_channels (channel_key, status, metadata_json) VALUES (?, 'connected', ?)")
        ->execute([PinterestAuthConfig::CHANNEL_KEY, '{"destinations":{"production":{"board_id":"test-board"}}}']);
    $box = new SecretBox();
    $repo = new PdoPubChannelAuthRepository($pdo);
    $auth = new PinterestAuthService($pdo, $box);
    $read = static function () use ($repo, $box): array {
        $row = $repo->findChannelByKey(PinterestAuthConfig::CHANNEL_KEY);
        return [$row, $box->decryptJson($row['encrypted_auth_payload'], $row['auth_nonce'], $row['auth_tag'])];
    };
    $check = static function (bool $ok, string $message): void {
        if (!$ok) throw new RuntimeException($message);
    };
    $expire = static fn() => $pdo->exec("UPDATE publishing_channels SET auth_expires_at = '2020-01-01 00:00:00'");
    $repo->updateChannelAuth(1, $box->encryptJson([
        'access_token' => 'pina-old', 'refresh_token' => 'pinr-old', 'scope' => 'pins:read',
    ]), '2020-01-01 00:00:00', ['destinations' => ['production' => ['board_id' => 'test-board']]]);

    $GLOBALS['pinterestFixtureRequests'] = [];
    $GLOBALS['pinterestFixtureResponses'] = [
        [200, ['access_token' => 'pina-fresh', 'refresh_token' => 'pinr-rotated', 'expires_in' => 2592000, 'refresh_token_expires_in' => 5184000]],
        [200, ['access_token' => 'pina-newer', 'expires_in' => 2592000]],
        [400, ['error' => 'invalid_grant', 'error_description' => 'Expired credential pinr-rotated from test-app-secret']],
        [200, ['access_token' => 'pina-connected', 'refresh_token' => 'pinr-connected', 'expires_in' => 2592000]],
    ];
    $check($auth->validAccessToken() === 'pina-fresh', 'Expired access token is refreshed.');
    [$row, $tokens] = $read();
    $check($tokens['refresh_token'] === 'pinr-rotated' && $tokens['refresh_token_expires_at'] > time()
        && $tokens['scope'] === 'pins:read', 'Keep rotated refresh token, lifetime and existing scope.');
    $metadata = json_decode($row['metadata_json'], true, 512, JSON_THROW_ON_ERROR);
    $check($metadata['destinations']['production']['board_id'] === 'test-board'
        && !empty($metadata['auth']['last_token_refresh_at']), 'Keep board configuration and record refresh time.');
    $check($auth->validAccessToken() === 'pina-fresh' && count($GLOBALS['pinterestFixtureRequests']) === 1, 'Avoid re-refreshing a fresh token.');
    $pdo->exec("UPDATE publishing_channels SET auth_expires_at = '" . gmdate('Y-m-d H:i:s', time() + 180) . "'");
    $check($auth->validAccessToken() === 'pina-newer' && $read()[1]['refresh_token'] === 'pinr-rotated',
        'Refresh before expiration and keep the refresh token when the provider omits it.');
    $expire();
    try {
        $auth->validAccessToken();
        throw new RuntimeException('Expected rejected refresh.');
    } catch (RuntimeException $e) {
        $check(str_contains($e->getMessage(), 'invalid_grant') && str_contains($e->getMessage(), 'Reconnect Pinterest')
            && !str_contains($e->getMessage(), 'pinr-rotated') && !str_contains($e->getMessage(), 'test-app-secret'),
            'Explain rejected refresh without recording credentials.');
    }
    $check(!$pdo->inTransaction() && $read()[1]['access_token'] === 'pina-newer', 'Failed refresh leaves the existing envelope intact.');

    $auth->handleCallback('fixture-auth-code');
    $requests = $GLOBALS['pinterestFixtureRequests'];
    $check($requests[0][0] === PinterestAuthConfig::TOKEN_URL
        && $requests[0][1] === ['grant_type' => 'refresh_token', 'refresh_token' => 'pinr-old']
        && $requests[1][1]['refresh_token'] === 'pinr-rotated'
        && $requests[3][1]['grant_type'] === 'authorization_code'
        && $requests[3][1]['continuous_refresh'] === 'true', 'Use Pinterest refresh and authorization-code grants.');
    echo "PASS Pinterest OAuth refresh, rotation, expiry, credential redaction and continuous authorization.\n";
}
