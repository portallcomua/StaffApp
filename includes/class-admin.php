<?php
if (!defined('ABSPATH')) exit;

class StaffApp_Admin {
    public static function init() {
        add_action('admin_menu', [__CLASS__, 'menu']);
        add_action('admin_init', [__CLASS__, 'save']);
        add_action('admin_head-toplevel_page_staffapp', [__CLASS__, 'admin_head']);
    }

    public static function menu() {
        add_menu_page('StaffApp', 'StaffApp', 'manage_options', 'staffapp', [__CLASS__, 'page'], 'dashicons-id-alt', 30);
    }

    public static function admin_head() {
        echo '<link rel="manifest" href="' . esc_url(STAFFAPP_URL . 'pwa/manifest.json') . '">';
        echo '<meta name="theme-color" content="#0d0f14">';
        echo '<meta name="mobile-web-app-capable" content="yes">';
        echo '<meta name="apple-mobile-web-app-capable" content="yes">';
    }

    public static function save() {
        if (!current_user_can('manage_options') || empty($_POST['staffapp_admin_nonce']) || !wp_verify_nonce($_POST['staffapp_admin_nonce'], 'staffapp_admin')) return;
        global $wpdb;

        if (isset($_POST['staffapp_save_settings'])) {
            update_option('staffapp_company_name', sanitize_text_field($_POST['company_name'] ?? ''));

            $face_threshold = filter_var($_POST['face_threshold'] ?? '', FILTER_VALIDATE_FLOAT);
            if ($face_threshold === false || $face_threshold < 0.35 || $face_threshold > 0.60) {
                $face_threshold = 0.46;
                add_settings_error('staffapp', 'face_threshold_error', 'Поріг розпізнавання має бути від 0.35 до 0.60. Встановлено 0.46.', 'error');
            }
            update_option('staffapp_face_threshold', (string) $face_threshold);

            StaffApp_License::set_setting('test_mode', !empty($_POST['test_mode']) ? '1' : '0');
            if (!empty($_POST['manager_password'])) {
                StaffApp_License::set_setting('manager_password', wp_hash_password((string) $_POST['manager_password']));
            }

            // Провайдери розпізнавання облич та номерів
            StaffApp_License::set_setting('face_detector', sanitize_text_field($_POST['face_detector'] ?? 'ssd_mobilenet'));
            StaffApp_License::set_setting('face_provider', sanitize_text_field($_POST['face_provider'] ?? 'local'));
            StaffApp_License::set_setting('face_endpoint', esc_url_raw($_POST['face_endpoint'] ?? ''));
            if (!empty($_POST['face_api_key'])) {
                StaffApp_License::set_setting('face_api_key', sanitize_text_field($_POST['face_api_key']));
            }

            StaffApp_License::set_setting('plate_provider', sanitize_text_field($_POST['plate_provider'] ?? 'local'));
            if (!empty($_POST['plate_api_key'])) {
                StaffApp_License::set_setting('plate_api_key', sanitize_text_field($_POST['plate_api_key']));
            }

            // Freemius конфігурація
            update_option('staffapp_fs_product_id', sanitize_text_field($_POST['fs_product_id'] ?? ''));
            update_option('staffapp_fs_public_key', sanitize_text_field($_POST['fs_public_key'] ?? ''));

            // GitHub автооновлення
            StaffApp_License::set_setting('github_repo', sanitize_text_field($_POST['github_repo'] ?? 'portallcomua/StaffApp'));
            if (isset($_POST['github_token'])) {
                StaffApp_License::set_setting('github_token', sanitize_text_field($_POST['github_token']));
            }

            add_settings_error('staffapp', 'saved', 'Налаштування StaffApp збережено.', 'updated');
        }

        if (isset($_POST['staffapp_check_github'])) {
            $rel = StaffApp_GitHub_Updater::fetch_release(true);
            if (!empty($rel['error'])) {
                add_settings_error('staffapp', 'gh_err', 'Помилка перевірки GitHub: ' . $rel['error'], 'error');
            } else {
                add_settings_error('staffapp', 'gh_ok', 'Остання версія на GitHub: ' . esc_html($rel['tag']) . ' (поточна: ' . STAFFAPP_VERSION . ')', 'updated');
            }
        }

        if (isset($_POST['staffapp_add_guard'])) {
            $name = sanitize_text_field($_POST['guard_name'] ?? '');
            $pwd  = (string) ($_POST['guard_pwd'] ?? '');
            if ($name && $pwd) {
                $wpdb->insert($wpdb->prefix . 'staffapp_guards', ['name' => $name, 'password' => wp_hash_password($pwd)]);
                add_settings_error('staffapp', 'guard', 'Охоронця додано.', 'updated');
            }
        }

        if (isset($_POST['staffapp_update_guard'])) {
            $id  = (int) ($_POST['guard_id'] ?? 0);
            $pwd = (string) ($_POST['guard_new_pwd'] ?? '');
            if ($id && $pwd) {
                $wpdb->update($wpdb->prefix . 'staffapp_guards', ['password' => wp_hash_password($pwd)], ['id' => $id]);
                add_settings_error('staffapp', 'guardup', 'Пароль охоронця змінено.', 'updated');
            }
        }

        if (isset($_POST['staffapp_delete_guard'])) {
            $id = (int) ($_POST['guard_id'] ?? 0);
            if ($id) {
                $wpdb->delete($wpdb->prefix . 'staffapp_guards', ['id' => $id]);
                add_settings_error('staffapp', 'guarddel', 'Охоронця видалено.', 'updated');
            }
        }
    }

    public static function page() {
        global $wpdb;
        settings_errors('staffapp');
        $guards = $wpdb->get_results("SELECT * FROM {$wpdb->prefix}staffapp_guards ORDER BY id DESC");
        $page   = get_page_by_path('staffapp');
        $url    = $page ? get_permalink($page) : home_url('/staffapp/');
        ?>
        <div class="wrap staffapp-admin">
            <h1>StaffApp КПП <?php echo esc_html(STAFFAPP_VERSION); ?></h1>
            <p><a class="button button-primary" href="<?php echo esc_url($url); ?>" target="_blank">Відкрити інтерфейс КПП</a></p>

            <form method="post">
                <?php wp_nonce_field('staffapp_admin', 'staffapp_admin_nonce'); ?>

                <h2>1. Основні налаштування та біометрія</h2>
                <table class="form-table">
                    <tr><th>Назва підприємства</th><td><input type="text" name="company_name" value="<?php echo esc_attr(get_option('staffapp_company_name', get_bloginfo('name'))); ?>" class="regular-text"></td></tr>
                    <tr><th>Новий пароль керівника</th><td><input type="password" name="manager_password" class="regular-text"><p class="description">Початковий пароль: <b>1111</b>. Залиште порожнім, щоб не змінювати.</p></td></tr>
                    <tr>
                        <th>Локальний детектор облич</th>
                        <td>
                            <select name="face_detector">
                                <option value="ssd_mobilenet" <?php selected(StaffApp_License::setting('face_detector', 'ssd_mobilenet'), 'ssd_mobilenet'); ?>>SSD MobileNet v1 (Максимальна точність — рекомендовано)</option>
                                <option value="tiny" <?php selected(StaffApp_License::setting('face_detector', 'ssd_mobilenet'), 'tiny'); ?>>TinyFaceDetector (Швидкий для бюджетних планшетів)</option>
                            </select>
                        </td>
                    </tr>
                    <tr><th>Поріг розпізнавання облич</th><td><input type="number" name="face_threshold" min="0.35" max="0.60" step="0.01" value="<?php echo esc_attr(get_option('staffapp_face_threshold', '0.46')); ?>" class="small-text"><p class="description">Рекомендовано 0.44–0.48 для SSD MobileNet v1.</p></td></tr>
                    <tr><th>Тестовий режим</th><td><label><input type="checkbox" name="test_mode" value="1" <?php checked(StaffApp_License::setting('test_mode', '1'), '1'); ?>> Дозволити роботу без активованої ліцензії Freemius</label></td></tr>
                </table>

                <h2>2. Зовнішні сервіси розпізнавання (API)</h2>
                <table class="form-table">
                    <tr>
                        <th>Провайдер облич</th>
                        <td>
                            <select name="face_provider">
                                <option value="local" <?php selected(StaffApp_License::setting('face_provider', 'local'), 'local'); ?>>Локально у браузері (Face-API.js — 0 $)</option>
                                <option value="compreface" <?php selected(StaffApp_License::setting('face_provider'), 'compreface'); ?>>Exadel CompreFace (Self-hosted Open Source — 0 $)</option>
                                <option value="gemini" <?php selected(StaffApp_License::setting('face_provider'), 'gemini'); ?>>Google Gemini Vision (Free tier / ~$0.15 за 1000 кадрів)</option>
                                <option value="aws" <?php selected(StaffApp_License::setting('face_provider'), 'aws'); ?>>Amazon Rekognition (5000/міс безкоштовно 12 міс, далі $1/1000)</option>
                                <option value="azure" <?php selected(StaffApp_License::setting('face_provider'), 'azure'); ?>>Microsoft Azure Face API (Free F0 30k/міс або $1/1000)</option>
                            </select>
                        </td>
                    </tr>
                    <tr><th>URL сервера (CompreFace)</th><td><input type="url" name="face_endpoint" value="<?php echo esc_attr(StaffApp_License::setting('face_endpoint')); ?>" class="regular-text" placeholder="https://face.company.ua"></td></tr>
                    <tr><th>API-ключ (обличчя)</th><td><input type="password" name="face_api_key" class="regular-text" placeholder="Залиште порожнім, щоб зберегти поточний"></td></tr>

                    <tr>
                        <th>Провайдер номерів авто (ANPR)</th>
                        <td>
                            <select name="plate_provider">
                                <option value="local" <?php selected(StaffApp_License::setting('plate_provider', 'local'), 'local'); ?>>Локальний покращений OCR (Tesseract ROI + Adaptive — 0 $)</option>
                                <option value="platerecognizer" <?php selected(StaffApp_License::setting('plate_provider'), 'platerecognizer'); ?>>Plate Recognizer (2500/міс безкоштовно, Pro від $49/міс)</option>
                                <option value="gemini" <?php selected(StaffApp_License::setting('plate_provider'), 'gemini'); ?>>Google Gemini Vision (Free tier / ~$0.15 за 1000 фото)</option>
                                <option value="ocrspace" <?php selected(StaffApp_License::setting('plate_provider'), 'ocrspace'); ?>>OCR.space Engine 2 (25 000/міс безкоштовно, Pro від $15/міс)</option>
                                <option value="openalpr" <?php selected(StaffApp_License::setting('plate_provider'), 'openalpr'); ?>>OpenALPR / Rekor Scout (від $25/міс)</option>
                            </select>
                        </td>
                    </tr>
                    <tr><th>API-ключ (номери авто)</th><td><input type="password" name="plate_api_key" class="regular-text" placeholder="Залиште порожнім, щоб зберегти поточний"></td></tr>
                </table>

                <h2 id="freemius">3. Ліцензування та оплата через Freemius</h2>
                <table class="form-table">
                    <tr><th>Поточний статус</th><td><strong><?php echo esc_html(StaffApp_License::status_label()); ?></strong></td></tr>
                    <tr><th>Freemius Product ID</th><td><input type="text" name="fs_product_id" value="<?php echo esc_attr(get_option('staffapp_fs_product_id', '')); ?>" class="regular-text"></td></tr>
                    <tr><th>Freemius Public Key</th><td><input type="text" name="fs_public_key" value="<?php echo esc_attr(get_option('staffapp_fs_public_key', '')); ?>" class="regular-text"></td></tr>
                </table>

                <h2>4. Автооновлення з GitHub</h2>
                <table class="form-table">
                    <tr><th>GitHub репозиторій</th><td><input type="text" name="github_repo" value="<?php echo esc_attr(StaffApp_License::setting('github_repo', 'portallcomua/StaffApp')); ?>" class="regular-text"></td></tr>
                    <tr><th>GitHub Token (опційно для приватних)</th><td><input type="password" name="github_token" value="<?php echo esc_attr(StaffApp_License::setting('github_token', '')); ?>" class="regular-text"></td></tr>
                </table>
                <p>
                    <input type="submit" name="staffapp_save_settings" class="button button-primary" value="Зберегти всі налаштування">
                    <input type="submit" name="staffapp_check_github" class="button" value="Перевірити оновлення на GitHub зараз">
                </p>
            </form>

            <hr>
            <h2>5. Охоронці КПП</h2>
            <table class="widefat striped">
                <thead><tr><th>ID</th><th>ПІБ</th><th>Дата створення</th></tr></thead>
                <tbody>
                    <?php foreach ($guards as $g): ?>
                        <tr><td><?php echo (int) $g->id; ?></td><td><?php echo esc_html($g->name); ?></td><td><?php echo esc_html($g->created_at); ?></td></tr>
                    <?php endforeach; ?>
                </tbody>
            </table>
        </div>
        <?php
    }
}
