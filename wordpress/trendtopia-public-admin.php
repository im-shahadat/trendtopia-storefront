<?php
/**
 * Plugin Name: TrendTopia Public Admin
 * Description: Public storefront pricing and collection controls at /admin.
 * Version: 1.4.0
 */

namespace TrendTopia\PublicAdmin;

use const TrendTopia\Storefront\API_NAMESPACE;
use const TrendTopia\Storefront\CATEGORY;
use const TrendTopia\Storefront\PRICE;

if (!defined('ABSPATH')) {
    exit;
}

const LAYOUT_OPTION = 'trendtopia_storefront_layout';
const MODEL_GROUPS = array('A', 'B', 'C', 'D', 'E');
const COLLECTION_GROUPS = '_trendtopia_collection_model_groups';
const COLLECTION_GROUP_ORDER = '_trendtopia_collection_model_group_order';
const SORT_OPTIONS = array(
    'model' => 'Model number',
    'price-low' => 'Price low to high',
    'price-high' => 'Price high to low',
);

add_action('rest_api_init', function () {
    if (function_exists('TrendTopia\\Storefront\\public_response')) {
        register_rest_route(API_NAMESPACE, '/storefront-layout', array(
            'methods' => 'GET',
            'callback' => function () {
                return \TrendTopia\Storefront\public_response(storefront_layout());
            },
            'permission_callback' => '__return_true',
        ));
    }
});

add_filter('rest_post_dispatch', function ($response, $server, $request) {
    if ($request->get_method() !== 'GET' || $request->get_route() !== '/' . API_NAMESPACE . '/products'
        || $response->get_status() !== 200) {
        return $response;
    }
    $terms = get_terms(array('taxonomy' => CATEGORY, 'hide_empty' => false));
    if (is_wp_error($terms)) {
        return $response;
    }
    $by_group = collections_by_group($terms);
    $products = $response->get_data();
    foreach ($products as &$sticker) {
        $sticker['categories'] = array_values(array_unique(array_merge(
            $sticker['categories'],
            $by_group[model_group($sticker)] ?? array()
        )));
    }
    unset($sticker);
    $response->set_data($products);
    return $response;
}, 9, 3);

function layout() {
    return wp_parse_args(get_option(LAYOUT_OPTION, array()), array('categories' => array(), 'sort' => 'model', 'first_model_group' => '', 'all_model_group_order' => null));
}

function parse_group_order($positions) {
    if (!is_array($positions) || count($positions) !== count(MODEL_GROUPS)
        || array_diff(MODEL_GROUPS, array_keys($positions))) {
        return new \WP_Error('invalid_order', 'Set a position for each model group A–E.');
    }
    foreach ($positions as $position) {
        if (!is_string($position) || !preg_match('/^[1-5]$/D', $position)) {
            return new \WP_Error('invalid_order', 'Use positions 1–5, with each position used once.');
        }
    }
    if (count(array_unique($positions)) !== count(MODEL_GROUPS)) {
        return new \WP_Error('duplicate_order', 'Give each model group a different position from 1–5.');
    }
    asort($positions, SORT_NUMERIC);
    return array_keys($positions);
}

function collection_group_order($id) {
    $stored = get_term_meta($id, COLLECTION_GROUP_ORDER, true);
    return is_array($stored) ? array_values(array_unique(array_intersect($stored, MODEL_GROUPS))) : array();
}

function storefront_layout() {
    $settings = layout();
    $settings['collection_group_orders'] = array();
    $terms = get_terms(array('taxonomy' => CATEGORY, 'hide_empty' => false));
    if (!is_wp_error($terms)) {
        foreach ($terms as $term) {
            $order = collection_group_order($term->term_id);
            if ($order) {
                $settings['collection_group_orders'][] = array('name' => $term->name, 'groups' => $order);
            }
        }
    }
    return $settings;
}

function model_group($sticker) {
    return preg_match('/^[A-E]/i', trim($sticker['name']), $letter) ? strtoupper($letter[0]) : '';
}

function collection_model_groups($id) {
    $stored = get_term_meta($id, COLLECTION_GROUPS, true);
    return is_array($stored) ? array_values(array_intersect(MODEL_GROUPS, $stored)) : array();
}

function collections_by_group($terms) {
    $collections = array();
    foreach ($terms as $term) {
        foreach (collection_model_groups($term->term_id) as $group) {
            $collections[$group][] = $term->name;
        }
    }
    return $collections;
}

function groups_for($sticker, $by_group = array()) {
    $letter = model_group($sticker);
    $groups = $sticker['categories'];
    if ($letter !== '') {
        $groups = array_merge($groups, array($letter), $by_group[$letter] ?? array());
    }
    return array_unique($groups);
}

function storefront_groups($stickers, $terms, $saved_order) {
    $known = array_column($terms, 'name');
    foreach ($stickers as $sticker) {
        $known = array_merge($known, groups_for($sticker));
    }
    $known = array_unique($known);
    natcasesort($known);
    return array_values(array_unique(array_merge(array_intersect($saved_order, $known), $known)));
}

function handle_form($form, $stickers, $terms, $groups) {
    $action = $form['catalog_action'] ?? '';
    $id = filter_var($form['sticker'] ?? '', FILTER_VALIDATE_INT);
    if ($action === 'price' || $action === 'group-price') {
        $input = $form['price'] ?? '';
        if (!is_string($input) || !preg_match('/^\d+(?:\.\d{1,2})?$/D', $input)
            || !is_finite((float) $input) || (float) $input <= 0) {
            return new \WP_Error('invalid_price', 'Enter a positive price with up to two decimal places.');
        }
        if ($action === 'price') {
            $models = isset($stickers[$id]) ? array($stickers[$id]) : array();
        } else {
            $group = $form['group'] ?? null;
            if (!in_array($group, $groups, true)) {
                return new \WP_Error('invalid_group', 'Choose a category from the list.');
            }
            $by_group = collections_by_group($terms);
            $models = array_filter($stickers, function ($sticker) use ($group, $by_group) {
                return in_array($group, groups_for($sticker, $by_group), true);
            });
        }
        if (!$models) {
            return new \WP_Error('no_stickers', 'Choose a model, model group, or collection with published stickers.');
        }
        $price = number_format((float) $input, 2, '.', '');
        $saved = 0;
        foreach ($models as $sticker) {
            if (update_post_meta($sticker['id'], PRICE, $price) === false
                && get_post_meta($sticker['id'], PRICE, true) !== $price) {
                return new \WP_Error('price_write_failed', sprintf('Could not save %s. %d prices were confirmed.', $sticker['name'], $saved));
            }
            ++$saved;
        }
        return sprintf('Saved ৳%s for %d sticker(s).', $price, $saved);
    }

    if ($action === 'create-category' || $action === 'rename-collection') {
        $name = \TrendTopia\Storefront\category_name($form['name'] ?? null);
        if ($name === '' || $name === 'সব' || preg_match('/^[A-E]$/iD', $name)) {
            return new \WP_Error('invalid_category', 'Enter a collection name other than All or A–E.');
        }
        if ($action === 'rename-collection') {
            $collection_id = filter_var($form['collection'] ?? '', FILTER_VALIDATE_INT);
            $term = $collection_id > 0 ? get_term($collection_id, CATEGORY) : null;
            if (!$term || is_wp_error($term)) {
                return new \WP_Error('invalid_collection', 'Choose an existing collection.');
            }
            $old_name = $term->name;
            $result = wp_update_term($collection_id, CATEGORY, array('name' => $name));
            if (is_wp_error($result)) {
                return $result;
            }
            $settings = layout();
            $settings['categories'] = array_map(function ($category) use ($old_name, $name) {
                return $category === $old_name ? $name : $category;
            }, $settings['categories']);
            if (!update_option(LAYOUT_OPTION, $settings) && layout() !== $settings) {
                return new \WP_Error('layout_write_failed', 'Collection renamed, but its filter position could not be saved. Save the storefront order again.');
            }
            return sprintf('Renamed %s to %s. Sticker and model-group assignments are preserved.', $old_name, $name);
        }
        $result = wp_insert_term($name, CATEGORY);
        return is_wp_error($result) ? $result : sprintf('Created %s.', $name);
    }

    if ($action === 'assign-categories') {
        if (!isset($stickers[$id])) {
            return new \WP_Error('no_sticker', 'Choose a published sticker.');
        }
        $selected = $form['terms'] ?? array();
        $allowed = array_map('intval', array_column($terms, 'term_id'));
        if (!is_array($selected)) {
            return new \WP_Error('invalid_category', 'Choose existing collections.');
        }
        foreach ($selected as $term_id) {
            if (!is_string($term_id) || !ctype_digit($term_id) || !in_array((int) $term_id, $allowed, true)) {
                return new \WP_Error('invalid_category', 'Choose existing collections.');
            }
        }
        $result = wp_set_object_terms($id, array_map('intval', $selected), CATEGORY);
        return is_wp_error($result) ? $result : sprintf('Saved collections for %s.', $stickers[$id]['name']);
    }

    if ($action === 'collection-order' || $action === 'all-order') {
        $ordered = isset($form['reset_group_order']) ? array() : parse_group_order($form['group_order'] ?? null);
        if (is_wp_error($ordered)) {
            return $ordered;
        }
        if ($action === 'all-order') {
            $settings = layout();
            $settings['all_model_group_order'] = $ordered;
            $settings['first_model_group'] = $ordered[0] ?? '';
            if (!update_option(LAYOUT_OPTION, $settings) && layout() !== $settings) {
                return new \WP_Error('order_write_failed', 'WordPress could not save the All model-group order.');
            }
            return $ordered ? 'Saved model-group order for All / সব.' : 'Restored default sticker sorting for All / সব.';
        }
        $collection_id = filter_var($form['collection'] ?? '', FILTER_VALIDATE_INT);
        $term = $collection_id > 0 ? get_term($collection_id, CATEGORY) : null;
        if (!$term || is_wp_error($term)) {
            return new \WP_Error('invalid_collection', 'Choose an existing collection.');
        }
        $result = update_term_meta($collection_id, COLLECTION_GROUP_ORDER, $ordered);
        if (is_wp_error($result)) {
            return $result;
        }
        if ($result === false && collection_group_order($collection_id) !== $ordered) {
            return new \WP_Error('order_write_failed', 'WordPress could not save this collection’s model-group order.');
        }
        return $ordered ? sprintf('Saved model-group order for %s.', $term->name)
            : sprintf('Restored default sticker sorting for %s.', $term->name);
    }

    if ($action === 'collection-groups') {
        $collection_id = filter_var($form['collection'] ?? '', FILTER_VALIDATE_INT);
        $term = $collection_id > 0 ? get_term($collection_id, CATEGORY) : null;
        if (!$term || is_wp_error($term)) {
            return new \WP_Error('invalid_collection', 'Choose an existing collection.');
        }
        $selected = $form['groups'] ?? array();
        if (!is_array($selected)) {
            return new \WP_Error('invalid_groups', 'Select model groups A–E.');
        }
        foreach ($selected as $group) {
            if (!in_array($group, MODEL_GROUPS, true)) {
                return new \WP_Error('invalid_groups', 'Select model groups A–E.');
            }
        }
        $selected = array_values(array_intersect(MODEL_GROUPS, $selected));
        $result = update_term_meta($collection_id, COLLECTION_GROUPS, $selected);
        if (is_wp_error($result)) {
            return $result;
        }
        if ($result === false && collection_model_groups($collection_id) !== $selected) {
            return new \WP_Error('group_write_failed', 'WordPress could not save the collection’s model groups.');
        }
        return sprintf('Saved model groups for %s.', $term->name);
    }

    if ($action === 'layout') {
        $order = $form['order'] ?? null;
        $sort = $form['sort'] ?? '';
        if (!is_array($order) || count($order) !== count($groups)
            || ($form['category'] ?? array()) !== $groups
            || array_keys($order) !== array_keys($groups) || !is_string($sort) || !isset(SORT_OPTIONS[$sort])) {
            return new \WP_Error('invalid_layout', 'Reload the page and choose a valid filter order and sort.');
        }
        foreach ($order as $position) {
            if (!is_string($position) || !ctype_digit($position) || (int) $position < 1 || (int) $position > count($groups)) {
                return new \WP_Error('invalid_order', 'Enter one position per filter within the displayed range.');
            }
        }
        if (count(array_unique(array_map('intval', $order))) !== count($groups)) {
            return new \WP_Error('duplicate_order', 'Give every filter a different position.');
        }
        asort($order, SORT_NUMERIC);
        $sorted_groups = array_map(function ($index) use ($groups) {
            return $groups[$index];
        }, array_keys($order));
        $settings = array_merge(layout(), array('categories' => $sorted_groups, 'sort' => $sort));
        if (!update_option(LAYOUT_OPTION, $settings) && layout() !== $settings) {
            return new \WP_Error('layout_write_failed', 'WordPress could not save the storefront layout.');
        }
        return 'Saved storefront filter order and sorting.';
    }

    return new \WP_Error('invalid_action', 'Select an action from the catalog admin page.');
}

add_action('template_redirect', function () {
    $path = wp_parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH);
    $url = home_url('/admin');
    if (!is_string($path) || untrailingslashit($path) !== wp_parse_url($url, PHP_URL_PATH)) {
        return;
    }
    remove_action('template_redirect', 'redirect_canonical');
    nocache_headers();
    do_action('litespeed_control_set_nocache', 'TrendTopia storefront admin');
    header('X-Robots-Tag: noindex, nofollow');
    header('X-Frame-Options: DENY');
    if (!function_exists('TrendTopia\\Storefront\\products')) {
        wp_die('Activate TrendTopia Storefront Catalog to use this page.', '', array('response' => 503));
    }

    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    if (!in_array($method, array('GET', 'HEAD', 'POST'), true)) {
        header('Allow: GET, HEAD, POST');
        status_header(405);
        exit;
    }
    if ($method === 'POST') {
        $origin = wp_parse_url($url, PHP_URL_SCHEME) . '://' . wp_parse_url($url, PHP_URL_HOST);
        if (($_SERVER['HTTP_ORIGIN'] ?? '') !== $origin) {
            wp_die('Submit changes from this admin page.', '', array('response' => 403));
        }
    }

    $stickers = array_column(\TrendTopia\Storefront\products()->get_data(), null, 'id');
    uasort($stickers, function ($left, $right) {
        return strnatcasecmp($left['name'], $right['name']);
    });
    $terms = get_terms(array('taxonomy' => CATEGORY, 'hide_empty' => false));
    if (is_wp_error($terms)) {
        wp_die('Could not load sticker categories.', '', array('response' => 503));
    }
    $settings = layout();
    $groups = storefront_groups($stickers, $terms, $settings['categories']);
    $notice = '';
    if ($method === 'POST') {
        $notice = handle_form(wp_unslash($_POST), $stickers, $terms, $groups);
        if (!is_wp_error($notice)) {
            $redirect = array('saved' => rawurlencode($notice));
            $id = filter_var($_POST['sticker'] ?? '', FILTER_VALIDATE_INT);
            if (isset($stickers[$id])) {
                $redirect['model'] = $id;
            }
            wp_safe_redirect(add_query_arg($redirect, $url), 303);
            exit;
        }
    }
    status_header(200);
    if ($method !== 'HEAD') {
        render_page($url, $stickers, $terms, $groups, $settings, $notice);
    }
    exit;
}, 0);

function render_page($url, $stickers, $terms, $groups, $settings, $notice) {
    $selected_id = filter_var($_POST['sticker'] ?? $_GET['model'] ?? '', FILTER_VALIDATE_INT);
    $selected = $stickers[$selected_id] ?? reset($stickers);
    $saved = isset($_GET['saved']) && is_string($_GET['saved']) ? sanitize_text_field(wp_unslash($_GET['saved'])) : '';
    ?>
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>TrendTopia storefront admin</title>
<style>
  :root{color-scheme:dark;font:16px system-ui,sans-serif;background:#0a0f1d;color:#edf2ff}
  body{max-width:66rem;margin:auto;padding:clamp(1rem,4vw,3rem)}
  h1{margin-top:0} h2{font-size:1.15rem;margin-top:0} p{line-height:1.45}
  a{color:#ff9ad8} section{border:1px solid #344057;border-radius:1rem;background:#151d2d;padding:1.25rem}
  .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,25rem),1fr));gap:1rem}
  form,.fields{display:flex;flex-wrap:wrap;gap:.8rem;align-items:end}
  label{display:grid;gap:.3rem} input,select,button{font:inherit;padding:.55rem;border:1px solid #66738d;border-radius:.5rem}
  input,select{background:#0a0f1d;color:inherit;max-width:100%;min-width:0}
  button{background:#b8006c;color:#fff;font-weight:700;cursor:pointer} .notice{padding:.8rem;border-left:4px solid #e887c8}
  .positions{display:flex;flex-wrap:wrap;gap:.6rem} .positions label{min-width:5rem}
  .checks{display:flex;flex-wrap:wrap;gap:.6rem} .checks label{display:flex}
  small{color:#b6c2d8} .price{max-width:9rem}
</style>
</head>
<body>
<main>
  <h1>TrendTopia storefront admin</h1>
  <p><a href="https://trendtopia.shop/">View storefront</a></p>
  <?php if (is_wp_error($notice)) : ?>
    <p class="notice" role="alert"><?php echo esc_html($notice->get_error_message()); ?></p>
  <?php elseif ($saved !== '') : ?>
    <p class="notice" role="status"><?php echo esc_html($saved); ?></p>
  <?php endif; ?>
  <div class="grid">
    <section>
      <h2>Sticker price and collections</h2>
      <form method="get" action="<?php echo esc_url($url); ?>">
        <label>Sticker model <select name="model" required>
          <?php foreach ($stickers as $sticker) : ?>
            <option value="<?php echo esc_attr($sticker['id']); ?>" <?php selected($selected['id'] ?? null, $sticker['id']); ?>>
              <?php echo esc_html($sticker['name']); ?>
            </option>
          <?php endforeach; ?>
        </select></label>
        <button>Open model</button>
      </form>
      <?php if ($selected) : ?>
        <p><strong><?php echo esc_html($selected['name']); ?></strong> · <?php echo esc_html($selected['price'] === null ? 'Price unset' : '৳' . $selected['price']); ?></p>
        <form method="post" action="<?php echo esc_url($url); ?>">
          <input type="hidden" name="catalog_action" value="price">
          <input type="hidden" name="sticker" value="<?php echo esc_attr($selected['id']); ?>">
          <label>Price (৳) <input class="price" name="price" type="number" min="0.01" step="0.01" required value="<?php echo esc_attr($selected['price']); ?>"></label>
          <button>Save price</button>
        </form>
        <?php if ($terms) : ?>
          <form method="post" action="<?php echo esc_url($url); ?>">
            <input type="hidden" name="catalog_action" value="assign-categories">
            <input type="hidden" name="sticker" value="<?php echo esc_attr($selected['id']); ?>">
            <fieldset><legend>Individual collections for <?php echo esc_html($selected['name']); ?></legend>
              <div class="checks">
              <?php foreach ($terms as $term) : ?>
                <label><input type="checkbox" name="terms[]" value="<?php echo esc_attr($term->term_id); ?>"
                  <?php checked(in_array($term->name, $selected['categories'], true)); ?>> <?php echo esc_html($term->name); ?></label>
              <?php endforeach; ?>
              </div>
            </fieldset>
            <button>Save collections</button>
          </form>
          <?php $inherited = collections_by_group($terms)[model_group($selected)] ?? array(); ?>
          <?php if ($inherited) : ?>
            <p><small>Included through its model group in <?php echo esc_html(implode(', ', $inherited)); ?>.</small></p>
          <?php endif; ?>
        <?php endif; ?>
      <?php endif; ?>
    </section>
    <section>
      <h2>Group and collection pricing</h2>
      <p>Sets the price of every current sticker in the selected model group or collection.</p>
      <form method="post" action="<?php echo esc_url($url); ?>">
        <input type="hidden" name="catalog_action" value="group-price">
        <label>Model group or collection <select name="group" required>
          <?php foreach ($groups as $group) : ?>
            <option value="<?php echo esc_attr($group); ?>"><?php echo esc_html($group); ?></option>
          <?php endforeach; ?>
        </select></label>
        <label>Price per sticker (৳) <input class="price" name="price" type="number" min="0.01" step="0.01" required></label>
        <button>Save prices</button>
      </form>
    </section>
    <section>
      <h2>Collections</h2>
      <form method="post" action="<?php echo esc_url($url); ?>">
        <input type="hidden" name="catalog_action" value="create-category">
        <label>Collection name <input name="name" maxlength="200" required></label>
        <button>Create collection</button>
      </form>
      <?php if ($terms) : ?>
        <p>Choose the model groups to include in each collection.</p>
        <?php foreach ($terms as $term) : ?>
          <?php $included = collection_model_groups($term->term_id); ?>
          <form method="post" action="<?php echo esc_url($url); ?>">
            <input type="hidden" name="catalog_action" value="rename-collection">
            <input type="hidden" name="collection" value="<?php echo esc_attr($term->term_id); ?>">
            <label>Collection name <input name="name" maxlength="200" value="<?php echo esc_attr($term->name); ?>" required></label>
            <button>Rename collection</button>
          </form>
          <form method="post" action="<?php echo esc_url($url); ?>">
            <input type="hidden" name="catalog_action" value="collection-groups">
            <input type="hidden" name="collection" value="<?php echo esc_attr($term->term_id); ?>">
            <fieldset>
              <legend><?php echo esc_html($term->name); ?></legend>
              <div class="checks">
                <?php foreach (MODEL_GROUPS as $group) : ?>
                  <label><input type="checkbox" name="groups[]" value="<?php echo esc_attr($group); ?>"
                    <?php checked(in_array($group, $included, true)); ?>> <?php echo esc_html($group); ?></label>
                <?php endforeach; ?>
              </div>
            </fieldset>
            <button>Save model groups</button>
          </form>
          <?php $group_order = collection_group_order($term->term_id); ?>
          <?php $display_order = array_values(array_unique(array_merge($group_order, MODEL_GROUPS))); ?>
          <form method="post" action="<?php echo esc_url($url); ?>">
            <input type="hidden" name="catalog_action" value="collection-order">
            <input type="hidden" name="collection" value="<?php echo esc_attr($term->term_id); ?>">
            <fieldset>
              <legend>Model-group order in <?php echo esc_html($term->name); ?></legend>
              <div class="positions">
                <?php foreach (MODEL_GROUPS as $group) : ?>
                  <label><?php echo esc_html($group); ?>
                    <input class="price" type="number" name="group_order[<?php echo esc_attr($group); ?>]" min="1" max="5"
                      value="<?php echo esc_attr(array_search($group, $display_order, true) + 1); ?>" required>
                  </label>
                <?php endforeach; ?>
              </div>
              <small>Use positions 1–5 once each, then save to apply. Only stickers already in this collection are shown. Available stickers stay first; your sticker sort applies within each model group.</small>
            </fieldset>
            <button>Save collection order</button>
            <button name="reset_group_order" value="1" formnovalidate>Reset to default sorting</button>
          </form>
        <?php endforeach; ?>
      <?php endif; ?>
    </section>
    <section>
      <h2>Model-group order in All / সব</h2>
      <?php $all_order = $settings['all_model_group_order'] ?? array_filter(array($settings['first_model_group'])); ?>
      <?php $all_display_order = array_values(array_unique(array_merge($all_order, MODEL_GROUPS))); ?>
      <form method="post" action="<?php echo esc_url($url); ?>">
        <input type="hidden" name="catalog_action" value="all-order">
        <div class="positions">
          <?php foreach (MODEL_GROUPS as $group) : ?>
            <label><?php echo esc_html($group); ?>
              <input class="price" type="number" name="group_order[<?php echo esc_attr($group); ?>]" min="1" max="5"
                value="<?php echo esc_attr(array_search($group, $all_display_order, true) + 1); ?>" required>
            </label>
          <?php endforeach; ?>
        </div>
        <small>Use positions 1–5 once each, then save to apply in All / সব. Available stickers stay first; your sticker sort applies within each model group.</small>
        <button>Save All order</button>
        <button name="reset_group_order" value="1" formnovalidate>Reset to default sorting</button>
      </form>
    </section>
    <section>
      <h2>Storefront filter order and sticker sort</h2>
      <p>Use position 1 for the first filter after All. Give each model group and collection a different position.</p>
      <form method="post" action="<?php echo esc_url($url); ?>">
        <input type="hidden" name="catalog_action" value="layout">
        <div class="positions">
        <?php foreach ($groups as $index => $group) : ?>
          <input type="hidden" name="category[<?php echo esc_attr($index); ?>]" value="<?php echo esc_attr($group); ?>">
          <label><?php echo esc_html($group); ?>
            <input class="price" type="number" name="order[<?php echo esc_attr($index); ?>]" min="1"
              max="<?php echo esc_attr(count($groups)); ?>" value="<?php echo esc_attr($index + 1); ?>" required>
          </label>
        <?php endforeach; ?>
        </div>
        <label>Sticker sort <select name="sort">
          <?php foreach (SORT_OPTIONS as $value => $label) : ?>
            <option value="<?php echo esc_attr($value); ?>" <?php selected($settings['sort'], $value); ?>><?php echo esc_html($label); ?></option>
          <?php endforeach; ?>
        </select><small>Available stickers stay first.</small></label>
        <button>Save storefront order</button>
      </form>
    </section>
  </div>
</main>
</body>
</html>
    <?php
}
