<?php
if (!defined('ABSPATH')) exit;

class StaffApp_License {
    public static function setting($key, $default = '') {
        global $wpdb;
        $t = $wpdb->prefix . 'staffapp_settings';
        $v = $wpdb->get_var($wpdb->prepare("SELECT setting_value FROM $t WHERE setting_key=%s", $key));
        return $v === null ? $default : $v;
    }

    public static function set_setting($key, $value) {
        global $wpdb;
        $t = $wpdb->prefix . 'staffapp_settings';
        $id = $wpdb->get_var($wpdb->prepare("SELECT id FROM $t WHERE setting_key=%s", $key));
        if ($id) {
            $wpdb->update($t, ['setting_value' => $value], ['id' => $id]);
        } else {
            $wpdb->insert($t, ['setting_key' => $key, 'setting_value' => $value]);
        }
    }

    public static function current_domain() {
        $host = parse_url(home_url(), PHP_URL_HOST);
        $host = strtolower((string) $host);
        return preg_replace('/^www\./', '', $host);
    }

    public static function is_test_mode() {
        return self::setting('test_mode', '1') === '1';
    }

    public static function freemius_available() {
        return function_exists('staffapp_fs') && staffapp_fs() !== null;
    }

    public static function is_active() {
        if (self::freemius_available()) {
            $fs = staffapp_fs();
            if ($fs->can_use_premium_code() || $fs->is_paying()) {
                return true;
            }
        }
        return self::setting('license_status', 'inactive') === 'active';
    }

    public static function can_use() {
        return self::is_active() || self::is_test_mode();
    }

    public static function status_label() {
        if (self::is_test_mode()) {
            return 'Тестовий режим увімкнено (без перевірки ліцензії)';
        }
        if (self::freemius_available()) {
            $fs = staffapp_fs();
            if ($fs->can_use_premium_code()) {
                $plan = $fs->get_plan_title();
                return 'Активна через Freemius' . ($plan ? ' (' . $plan . ')' : '');
            }
            if ($fs->is_trial()) {
                return 'Активний пробний період Freemius';
            }
            return 'Ліцензія Freemius не активована';
        }
        return self::setting('license_status', 'inactive') === 'active'
            ? 'Активна (резервний ключ)'
            : 'Очікує підключення Freemius SDK (/freemius/start.php)';
    }

    public static function checkout_url() {
        if (self::freemius_available()) {
            return staffapp_fs()->get_upgrade_url();
        }
        return admin_url('admin.php?page=staffapp#freemius');
    }
}
