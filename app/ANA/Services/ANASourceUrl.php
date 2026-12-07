<?php
declare(strict_types=1);

namespace App\ANA\Services;

/** Add campaign attribution to ColorFix destinations only. */
final class ANASourceUrl
{
    public static function withSource(string $url, mixed $source): string
    {
        if (!is_string($source) || !preg_match('/^[a-z0-9_-]{1,80}$/iD', $source)) return $url;
        $parts = parse_url($url);
        if ($parts === false || isset($parts['user']) || isset($parts['pass'])) return $url;
        if (isset($parts['host'])) {
            if (strtolower($parts['host']) !== 'colorfix.terrymarr.com' ||
                !in_array(strtolower($parts['scheme'] ?? 'https'), ['http', 'https'], true)) return $url;
        } elseif (!str_starts_with($url, '/') || str_starts_with($url, '//') || str_contains($parts['path'] ?? '', '\\')) {
            return $url;
        }

        [$url, $fragment] = array_pad(explode('#', $url, 2), 2, null);
        [$path, $query] = array_pad(explode('?', $url, 2), 2, '');
        $params = array_filter(explode('&', $query), static function (string $entry): bool {
            $name = explode('=', $entry, 2)[0];
            return $name !== '' && strcasecmp(urldecode($name), 'src') !== 0;
        });
        $params[] = 'src=' . rawurlencode($source);
        return $path . '?' . implode('&', $params) . ($fragment === null ? '' : '#' . $fragment);
    }

    public static function forward(string $url, array $query, string $default = ''): string
    {
        $source = $query['src'] ?? null;
        if (!is_string($source) || trim($source) === '') {
            $utm = $query['utm_source'] ?? '';
            $source = is_string($utm) ? match (strtolower(trim($utm))) {
                'pinterest', 'pin.it', 'pin' => 'pin',
                'youtube', 'youtu.be', 'yt' => 'yt',
                'business_card', 'business-card', 'bc' => 'bc',
                'sas', 'share', 'google', 'bing', 'duckduckgo', 'yahoo', 'facebook' => strtolower(trim($utm)),
                default => $default,
            } : $default;
        }
        return self::withSource($url, trim($source));
    }

    public static function youtubeDescription(string $description): string
    {
        return preg_replace_callback(
            '~https?://colorfix\.terrymarr\.com(?=[/\s?#<>"\x27]|$)[^\s<>"\x27]*~i',
            static function (array $match): string {
                $url = rtrim($match[0], '.,;!)]');
                return self::withSource($url, 'yt') . substr($match[0], strlen($url));
            },
            $description
        ) ?? $description;
    }
}
