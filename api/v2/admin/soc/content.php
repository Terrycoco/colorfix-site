<?php
declare(strict_types=1);
require_once __DIR__ . '/../auth.php';
require_once __DIR__ . '/../../../db.php';
require_once __DIR__ . '/../../../../autoload.php';
\App\SOC\Endpoints\NotebookEndpoint::handle($pdo, 'content');
