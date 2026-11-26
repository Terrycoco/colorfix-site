<?php
declare(strict_types=1);

namespace App\MARK\Services;

use RuntimeException;
use ZipArchive;

/** Builds a self-contained, admin-only MARK AI handoff ZIP. */
final class MarkPackageBuilder
{
    /**
     * The resolver is an owning-PHOTOS service, e.g. PhotoReplacementService::localPath().
     * Never treat a database path or URL as an unrestricted filesystem path.
     *
     * @param array<string,mixed> $assembledPrompt MarkPromptService::assemble() result
     * @param array<string,mixed> $source MarkSourceCollector::collect() result
     * @param callable(string):?string $resolvePhotoLocalPath
     * @return string Absolute temporary ZIP filename; caller must unlink after delivery.
     */
    public function build(array $assembledPrompt, array $source, callable $resolvePhotoLocalPath): string
    {
        if (!class_exists(ZipArchive::class)) {
            throw new RuntimeException('PHP ZipArchive extension is required for MARK exports.');
        }
        $prompt = trim((string) ($assembledPrompt['prompt'] ?? ''));
        if ($prompt === '') {
            throw new RuntimeException('MARK has no assembled prompt to export.');
        }
        if (($assembledPrompt['output_mode'] ?? null) !== ($source['output_mode'] ?? null)) {
            throw new RuntimeException('MARK prompt and source output modes do not match.');
        }
        $photos = $source['photos'] ?? [];
        if (!is_array($photos)) {
            throw new RuntimeException('MARK source has invalid photo data.');
        }
        if (count($photos) > 300) {
            throw new RuntimeException('MARK export exceeds the 300-photo safety limit.');
        }

        $file = tempnam(sys_get_temp_dir(), 'mark-export-');
        if ($file === false) {
            throw new RuntimeException('Cannot allocate MARK temporary export file.');
        }
        $zip = new ZipArchive();
        if ($zip->open($file, ZipArchive::OVERWRITE | ZipArchive::CREATE) !== true) {
            @unlink($file);
            throw new RuntimeException('Cannot open MARK ZIP export.');
        }

        try {
            $sourceWithImageRefs = $source;
            $imageManifest = [];
            $seen = [];
            $totalBytes = 0;
            foreach ($photos as $index => $photo) {
                if (!is_array($photo)) {
                    throw new RuntimeException('MARK photo entry is invalid.');
                }
                $photoId = (int) ($photo['photo_library_id'] ?? $photo['id'] ?? 0);
                if ($photoId <= 0 || isset($seen[$photoId])) {
                    throw new RuntimeException('MARK photo ID missing or duplicated.');
                }
                $seen[$photoId] = true;
                $relativePath = (string) ($photo['rel_path'] ?? '');
                $localPath = $resolvePhotoLocalPath($relativePath);
                if ($localPath === null || !is_file($localPath) || !is_readable($localPath)) {
                    throw new RuntimeException("PHOTOS cannot supply a readable local image for photo {$photoId}.");
                }
                $mime = (new \finfo(FILEINFO_MIME_TYPE))->file($localPath);
                $ext = match ($mime) {
                    'image/jpeg' => 'jpg',
                    'image/png' => 'png',
                    'image/webp' => 'webp',
                    default => null,
                };
                if ($ext === null) {
                    throw new RuntimeException("Unsupported image format for photo {$photoId}.");
                }
                $bytes = filesize($localPath);
                if ($bytes === false || $bytes > 40 * 1024 * 1024) {
                    throw new RuntimeException("Image {$photoId} exceeds the 40 MB file limit.");
                }
                $totalBytes += $bytes;
                if ($totalBytes > 500 * 1024 * 1024) {
                    throw new RuntimeException('MARK export exceeds the 500 MB image limit.');
                }
                $member = sprintf('images/photo-%d.%s', $photoId, $ext);
                if (!$zip->addFile($localPath, $member)) {
                    throw new RuntimeException("Could not add image {$photoId} to MARK export.");
                }
                // Keep the original metadata for context; add a deterministic image reference.
                $sourceWithImageRefs['photos'][$index]['export_image'] = $member;
                $imageManifest[] = [
                    'photo_library_id' => $photoId,
                    'file' => $member,
                    'photo_description' => $photo['photo_description'] ?? null,
                ];
            }

            $json = static fn(array $data): string => json_encode(
                $data,
                JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR
            ) . "\n";

            if (!$zip->addFromString('PROMPT.md', $prompt . "\n")
                || !$zip->addFromString('source.json', $json([
                    'analysis_type' => $assembledPrompt['analysis_type'] ?? null,
                    'source_mode' => $assembledPrompt['source_mode'] ?? null,
                    'channels' => $assembledPrompt['channels'] ?? [],
                    'matrix_rules' => $assembledPrompt['matrix_rules'] ?? [],
                    'active_audience_ids' => $assembledPrompt['active_audience_ids'] ?? [],
                    'output_mode' => $assembledPrompt['output_mode'],
                    'source' => $sourceWithImageRefs,
                ]))
                || !$zip->addFromString('image-manifest.json', $json(['images' => $imageManifest]))) {
                throw new RuntimeException('Could not write MARK prompt or source JSON.');
            }
            if (!$zip->close()) {
                throw new RuntimeException('Cannot finalize MARK ZIP export.');
            }
            return $file;
        } catch (\Throwable $error) {
            $zip->close();
            @unlink($file);
            throw $error;
        }
    }
}
