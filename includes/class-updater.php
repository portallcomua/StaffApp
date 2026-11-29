<?php
if (!defined('ABSPATH')) exit;

class StaffApp_GitHub_Updater {
    const TRANSIENT_KEY = 'staffapp_github_release_cache';

    public static function init() {
        add_filter('pre_set_site_transient_update_plugins', [__CLASS__, 'check_update']);
        add_filter('plugins_api', [__CLASS__, 'plugin_info'], 20, 3);
        add_filter('upgrader_source_selection', [__CLASS__, 'fix_directory_name'], 10, 4);
    }

    public static function repo() {
        $repo = trim((string) StaffApp_License::setting('github_repo', 'portallcomua/StaffApp'));
        $repo = preg_replace('#^https?://github\.com/#i', '', $repo);
        $repo = trim($repo, '/ ');
        return $repo ?: 'portallcomua/StaffApp';
    }

    public static function fetch_release($force = false) {
        if (!$force) {
            $cached = get_transient(self::TRANSIENT_KEY);
            if (is_array($cached)) return $cached;
        }

        $url = 'https://api.github.com/repos/' . self::repo() . '/releases/latest';
        $headers = [
            'Accept'     => 'application/vnd.github+json',
            'User-Agent' => 'StaffApp-WordPress-Updater/' . STAFFAPP_VERSION,
        ];

        $token = trim((string) StaffApp_License::setting('github_token', ''));
        if ($token !== '') {
            $headers['Authorization'] = 'Bearer ' . $token;
        }

        $response = wp_remote_get($url, [
            'timeout' => 15,
            'headers' => $headers,
        ]);

        if (is_wp_error($response)) {
            return ['error' => $response->get_error_message()];
        }

        $code = wp_remote_retrieve_response_code($response);
        $body = json_decode(wp_remote_retrieve_body($response), true);

        if ($code !== 200 || empty($body['tag_name'])) {
            return ['error' => 'GitHub API HTTP ' . $code];
        }

        $zip_url = $body['zipball_url'] ?? '';
        if (!empty($body['assets']) && is_array($body['assets'])) {
            foreach ($body['assets'] as $asset) {
                if (!empty($asset['browser_download_url']) && substr($asset['name'], -4) === '.zip') {
                    $zip_url = $asset['browser_download_url'];
                    break;
                }
            }
        }

        $release = [
            'version'      => ltrim((string) $body['tag_name'], 'vV'),
            'tag'          => (string) $body['tag_name'],
            'published_at' => (string) ($body['published_at'] ?? ''),
            'changelog'    => (string) ($body['body'] ?? 'Оновлення плагіна StaffApp КПП.'),
            'package'      => $zip_url,
            'html_url'     => (string) ($body['html_url'] ?? ''),
            'checked_at'   => current_time('mysql'),
        ];

        set_transient(self::TRANSIENT_KEY, $release, 6 * HOUR_IN_SECONDS);
        return $release;
    }

    public static function check_update($transient) {
        if (empty($transient->checked)) return $transient;

        $release = self::fetch_release(false);
        if (empty($release['version']) || empty($release['package'])) return $transient;

        $plugin_slug = plugin_basename(STAFFAPP_FILE);
        if (version_compare(STAFFAPP_VERSION, $release['version'], '<')) {
            $transient->response[$plugin_slug] = (object) [
                'slug'        => dirname($plugin_slug),
                'plugin'      => $plugin_slug,
                'new_version' => $release['version'],
                'url'         => $release['html_url'] ?: 'https://github.com/' . self::repo(),
                'package'     => $release['package'],
                'tested'      => '6.7',
                'requires_php'=> '7.4',
            ];
        }

        return $transient;
    }

    public static function plugin_info($res, $action, $args) {
        if ($action !== 'plugin_information') return $res;
        $plugin_slug = dirname(plugin_basename(STAFFAPP_FILE));
        if (empty($args->slug) || $args->slug !== $plugin_slug) return $res;

        $release = self::fetch_release(false);
        if (empty($release['version'])) return $res;

        return (object) [
            'name'          => 'StaffApp КПП',
            'slug'          => $plugin_slug,
            'version'       => $release['version'],
            'author'        => '<a href="https://github.com/portallcomua/StaffApp">UAServer</a>',
            'homepage'      => 'https://github.com/' . self::repo(),
            'download_link' => $release['package'],
            'last_updated'  => $release['published_at'],
            'sections'      => [
                'description' => 'КПП-система для WordPress: облік персоналу за обличчям, контроль транспорту та вагової, ANPR/OCR та зовнішні AI-провайдери.',
                'changelog'   => nl2br(esc_html($release['changelog'])),
            ],
        ];
    }

    public static function fix_directory_name($source, $remote_source, $upgrader, $hook_extra) {
        if (empty($hook_extra['plugin']) || $hook_extra['plugin'] !== plugin_basename(STAFFAPP_FILE)) {
            return $source;
        }
        global $wp_filesystem;
        $desired = trailingslashit($remote_source) . dirname(plugin_basename(STAFFAPP_FILE));
        if ($source !== $desired && $wp_filesystem) {
            $wp_filesystem->move($source, $desired, true);
            return $desired;
        }
        return $source;
    }
}
