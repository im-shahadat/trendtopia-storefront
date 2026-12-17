<?php
/**
 * Plugin Name: TrendTopia Storefront Catalog
 * Description: Provides the storefront catalog and authenticated sticker pricing and category management.
 * Version: 1.1.0
 */

namespace TrendTopia\Storefront;

defined('ABSPATH') || exit;

const API_NAMESPACE = 'trendtopia/v1';
const STICKERS = 'stickers';
const CATEGORY = 'sticker_category';
const PRICE = '_trendtopia_storefront_price';
const MOBILE_WEBP = '_trendtopia_mobile_webp_v1';
const MOBILE_WIDTH = 400;
const MOBILE_QUALITY = 80;

add_action('init', function () {
    if (!taxonomy_exists(CATEGORY)) {
        register_taxonomy(CATEGORY, STICKERS, array(
            'label' => 'Stencil Categories',
            'hierarchical' => true,
            'show_ui' => true,
            'show_admin_column' => true,
            'public' => false,
        ));
    }
}, 20);

add_action('rest_api_init', function () {
    foreach (array('/products' => 'products', '/admin/categories' => 'categories') as $path => $callback) {
        register_rest_route(API_NAMESPACE, $path, array(
            'methods' => 'GET',
            'callback' => __NAMESPACE__ . '\\' . $callback,
            'permission_callback' => '__return_true',
        ));
    }
    $actions = array(
        'update-price' => 'update_price',
        'update-category' => 'assign_categories',
        'create-category' => 'create_category',
        'delete-category' => 'delete_category',
        'update-category-order' => 'reorder_categories',
    );
    foreach ($actions as $path => $callback) {
        register_rest_route(API_NAMESPACE, '/admin/' . $path, array(
            'methods' => 'POST',
            'callback' => __NAMESPACE__ . '\\' . $callback,
            'permission_callback' => function () {
                return current_user_can('manage_options');
            },
        ));
    }
});

function public_response($data) {
    $response = rest_ensure_response($data);
    $response->header('Cache-Control', 'no-store');
    return $response;
}

// Only generate from a local WordPress attachment, never from a visitor-supplied URL.
function prepare_mobile_webp($attachment_id) {
    if (!$attachment_id) {
        return false;
    }
    $original = get_attached_file($attachment_id);
    $uploads = wp_get_upload_dir();
    $base = realpath($uploads['basedir']);
    $source = $original ? realpath($original) : false;
    if (!$base || !$source || strpos($source, $base . DIRECTORY_SEPARATOR) !== 0 || !is_readable($source)) {
        return false;
    }
    if (!in_array(get_post_mime_type($attachment_id), array('image/jpeg', 'image/png', 'image/webp'), true)) {
        return false;
    }

    $revision = hash_file('sha256', $source);
    if (!$revision) {
        return false;
    }
    $relative = 'trendtopia-mobile/' . (int) $attachment_id . '-' . substr($revision, 0, 16)
        . '-' . MOBILE_WIDTH . 'w-q' . MOBILE_QUALITY . '.webp';
    $target = trailingslashit($base) . $relative;
    if (is_file($target)) {
        update_post_meta($attachment_id, MOBILE_WEBP, $relative);
        return true;
    }
    $editor = wp_get_image_editor($source);
    if (is_wp_error($editor)) {
        return false;
    }
    $size = $editor->get_size();
    if ($size['width'] > MOBILE_WIDTH && is_wp_error($editor->resize(MOBILE_WIDTH, null, false))) {
        return false;
    }
    if (is_wp_error($editor->set_quality(MOBILE_QUALITY)) || !wp_mkdir_p(dirname($target))) {
        return false;
    }

    // Use a temporary file in the same directory; publish only a complete WebP.
    $temp = tempnam(dirname($target), 'tt-');
    if ($temp === false) {
        return false;
    }
    $result = $editor->save($temp . '.webp', 'image/webp');
    wp_delete_file($temp);
    $generated = is_wp_error($result) ? $temp . '.webp' : $result['path'];
    if (is_wp_error($result) || ($result['mime-type'] ?? '') !== 'image/webp'
        || !is_file($generated) || !filesize($generated) || filesize($generated) >= filesize($source)) {
        if (is_file($generated)) {
            wp_delete_file($generated);
        }
        return false;
    }
    if (!rename($generated, $target)) {
        wp_delete_file($generated);
        return false;
    }
    update_post_meta($attachment_id, MOBILE_WEBP, $relative);
    return true;
}

function mobile_webp_url($attachment_id) {
    $relative = $attachment_id ? get_post_meta($attachment_id, MOBILE_WEBP, true) : '';
    return $relative ? trailingslashit(wp_get_upload_dir()['baseurl']) . $relative : '';
}

function make_webp_for_featured_sticker($meta_id, $post_id, $meta_key, $meta_value) {
    if ($meta_key === '_thumbnail_id' && get_post_type($post_id) === STICKERS) {
        prepare_mobile_webp((int) $meta_value);
    }
}
add_action('added_post_meta', __NAMESPACE__ . '\\make_webp_for_featured_sticker', 10, 4);
add_action('updated_post_meta', __NAMESPACE__ . '\\make_webp_for_featured_sticker', 10, 4);

if (defined('WP_CLI') && WP_CLI) {
    \WP_CLI::add_command('trendtopia mobile-webp', function ($args, $options) {
        $ids = get_posts(array(
            'post_type' => STICKERS,
            'post_status' => 'publish',
            'fields' => 'ids',
            'posts_per_page' => isset($options['limit']) ? max(1, (int) $options['limit']) : -1,
            'no_found_rows' => true,
            'orderby' => 'ID',
            'order' => 'ASC',
        ));
        $ready = 0;
        foreach ($ids as $id) {
            $attachment_id = get_post_thumbnail_id($id);
            if (prepare_mobile_webp($attachment_id)) {
                ++$ready;
            } else {
                if ($attachment_id) {
                    delete_post_meta($attachment_id, MOBILE_WEBP);
                }
                \WP_CLI::log("Sticker $id: keeping the original image.");
            }
        }
        \WP_CLI::success($ready . ' of ' . count($ids) . ' stickers have mobile WebP thumbnails.');
    });
}

function products() {
    $posts = get_posts(array(
        'post_type' => STICKERS,
        'post_status' => 'publish',
        'posts_per_page' => -1,
        'no_found_rows' => true,
    ));
    $rows = array();
    foreach ($posts as $post) {
        $price = get_post_meta($post->ID, PRICE, true);
        $stock = get_post_meta($post->ID, 'stock_quantity', true);
        $terms = get_the_terms($post, CATEGORY);
        $rows[] = array(
            'id' => $post->ID,
            'name' => $post->post_title,
            'code' => $post->post_title,
            'price' => is_numeric($price) && $price > 0 ? (float) $price : null,
            'stock' => is_numeric($stock) && $stock >= 0 ? (int) $stock : null,
            'categories' => is_array($terms) ? array_column($terms, 'name') : array(),
            'image' => get_the_post_thumbnail_url($post->ID, 'full') ?: '',
            'mobile_image' => mobile_webp_url(get_post_thumbnail_id($post->ID)),
        );
    }
    return public_response($rows);
}

function categories() {
    $terms = get_terms(array('taxonomy' => CATEGORY, 'hide_empty' => false));
    if (is_wp_error($terms)) {
        return $terms;
    }
    usort($terms, function ($left, $right) {
        $left_order = get_term_meta($left->term_id, 'display_order', true);
        $right_order = get_term_meta($right->term_id, 'display_order', true);
        return ($left_order === '' ? PHP_INT_MAX : (int) $left_order)
            <=> ($right_order === '' ? PHP_INT_MAX : (int) $right_order)
            ?: strnatcasecmp($left->name, $right->name);
    });
    return public_response(array_column($terms, 'name'));
}

function problem($message, $status = 400) {
    return new \WP_Error('trendtopia_catalog_error', $message, array('status' => $status));
}

function sticker_id($request) {
    $id = filter_var($request->get_param('id'), FILTER_VALIDATE_INT, array('options' => array('min_range' => 1)));
    $post = $id ? get_post($id) : null;
    return $post && $post->post_type === STICKERS && $post->post_status === 'publish'
        && current_user_can('edit_post', $id) ? $id : null;
}

function update_price($request) {
    $id = sticker_id($request);
    if (!$id) {
        return problem('Choose an editable published sticker.', 404);
    }
    $input = $request->get_param('price');
    if (!is_scalar($input) || !preg_match('/^\d+(?:\.\d{1,2})?$/D', (string) $input)
        || !is_finite((float) $input) || (float) $input <= 0) {
        return problem('Enter a positive price with up to two decimal places.');
    }
    $price = number_format((float) $input, 2, '.', '');
    if (update_post_meta($id, PRICE, $price) === false && get_post_meta($id, PRICE, true) !== $price) {
        return problem('WordPress could not save the storefront price.', 500);
    }
    return array('success' => true, 'price' => (float) $price);
}

function category_name($value) {
    return is_string($value) ? sanitize_text_field($value) : '';
}

function category_terms($request) {
    $names = $request->get_param('categories');
    if (!is_array($names)) {
        return problem('Provide a list of categories.');
    }
    $terms = array();
    foreach ($names as $name) {
        $term = get_term_by('name', category_name($name), CATEGORY);
        if (!$term) {
            return problem('A selected category no longer exists.', 404);
        }
        $terms[$term->term_id] = $term;
    }
    return $terms;
}

function assign_categories($request) {
    $id = sticker_id($request);
    if (!$id) {
        return problem('Choose an editable published sticker.', 404);
    }
    $terms = category_terms($request);
    if (is_wp_error($terms)) {
        return $terms;
    }
    $result = wp_set_object_terms($id, array_keys($terms), CATEGORY);
    return is_wp_error($result) ? $result : array('success' => true, 'categories' => array_column($terms, 'name'));
}

function create_category($request) {
    $name = category_name($request->get_param('name'));
    if ($name === '') {
        return problem('Enter a category name.');
    }
    $term = wp_insert_term($name, CATEGORY);
    if (is_wp_error($term) && $term->get_error_code() !== 'term_exists') {
        return $term;
    }
    return array('success' => true, 'name' => $name);
}

function delete_category($request) {
    $term = get_term_by('name', category_name($request->get_param('name')), CATEGORY);
    if (!$term) {
        return problem('Category does not exist.', 404);
    }
    $result = wp_delete_term($term->term_id, CATEGORY);
    if (is_wp_error($result)) {
        return $result;
    }
    return $result ? array('success' => true) : problem('WordPress could not delete the category.', 500);
}

function reorder_categories($request) {
    $terms = category_terms($request);
    if (is_wp_error($terms)) {
        return $terms;
    }
    foreach (array_values($terms) as $index => $term) {
        $result = update_term_meta($term->term_id, 'display_order', $index);
        if (is_wp_error($result)) {
            return $result;
        }
        if ($result === false && (string) get_term_meta($term->term_id, 'display_order', true) !== (string) $index) {
            return problem('WordPress could not save the category order.', 500);
        }
    }
    return array('success' => true);
}
