<?php
declare(strict_types=1);

require_once __DIR__ . '/../../../autoload.php';
require_once __DIR__ . '/../../../db.php';
use App\PUB\Endpoints\PinterestOAuthCallbackEndpoint;
use App\SYSTEM\Http\AdminGuard;

/*
 * PUBLIC PINTEREST OAUTH CALLBACK DOOR.
 *
 * Real OAuth behavior lives under app/PUB.
 */
AdminGuard::requireOAuthCallback($pdo); // The handler validates and consumes one-time OAuth state.
PinterestOAuthCallbackEndpoint::handle($pdo);
