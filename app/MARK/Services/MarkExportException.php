<?php
declare(strict_types=1);

namespace App\MARK\Services;

use RuntimeException;

/** An export failure with a message safe to display in the MARK editor. */
final class MarkExportException extends RuntimeException {}
