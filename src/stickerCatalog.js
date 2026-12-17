import { mobileMetadata, readMobile, saveMobile } from './mobileCatalog.js';

const inventory = (import.meta.env?.VITE_API_BASE_URL || '/inventory-api/trendtopia/v1').replace(/\/+$/, '');

async function readList(url, signal, credentials = 'same-origin') {
  const response = await fetch(url, { signal, credentials, cache: 'no-store' });
  if (!response.ok) throw new Error(`Catalog request failed (HTTP ${response.status})`);
  const rows = await response.json();
  if (!Array.isArray(rows)) throw new Error('Unexpected catalog response');
  return { rows, pages: Number(response.headers.get('X-WP-TotalPages')) };
}

function inventoryNumber(value) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

async function readStickerPosts(signal) {
  const root = inventory.replace(/\/trendtopia\/v1$/, '');
  const query = 'per_page=100&orderby=id&order=asc&_embed=wp:featuredmedia&_fields=id,title,acf.stock_quantity,meta.stock_quantity,_links,_embedded';
  const url = `${root}/wp/v2/stickers?${query}&page=`;
  const first = await readList(url + '1', signal);
  for (let page = 2; page <= first.pages; page++) {
    const next = await readList(url + page, signal);
    first.rows.push(...next.rows);
  }
  return first.rows.map(post => ({
    id: post.id,
    name: post.title.rendered,
    image: post._embedded?.['wp:featuredmedia']?.[0]?.source_url || '',
    price: null,
    stock: post.acf?.stock_quantity ?? post.meta?.stock_quantity,
  }));
}

export function modelGroup(name) {
  return name?.trim().match(/^[A-E]/i)?.[0].toUpperCase();
}

export function compareStickerStock(a, b, sort = 'model', modelGroupOrder = []) {
  // Unknown quantities follow available designs. Confirmed sellouts appear last.
  const rank = stock => stock > 0 ? 0 : stock === 0 ? 2 : 1;
  const stockOrder = rank(a.stock) - rank(b.stock);
  if (stockOrder) return stockOrder;
  if (modelGroupOrder.length) {
    const groupRank = name => {
      const index = modelGroupOrder.indexOf(modelGroup(name));
      return index < 0 ? modelGroupOrder.length : index;
    };
    const groupOrder = groupRank(a.name) - groupRank(b.name);
    if (groupOrder) return groupOrder;
  }
  if (sort === 'price-low' || sort === 'price-high') {
    const missingPriceOrder = Number(!(a.price > 0)) - Number(!(b.price > 0));
    if (missingPriceOrder) return missingPriceOrder;
    if (a.price > 0 && a.price !== b.price) {
      return sort === 'price-low' ? a.price - b.price : b.price - a.price;
    }
  }
  return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
}

export async function loadStickerCatalog(signal, { includeModelGroups = true, onCategories } = {}) {
  // The hosting cache can reuse a bare REST URL even when the reader requests no-store.
  const mobile = Boolean(onCategories);
  const revision = Date.now();
  const credentials = mobile ? 'omit' : 'same-origin';
  const metadata = (part, load) => mobile ? mobileMetadata(part, load, signal) : load();
  // Start independent reads together without caching live stock or prices.
  const productRows = readList(`${inventory}/products?revision=${revision}`, signal, credentials)
    .then(({ rows }) => rows)
    .catch(error => {
      if (signal.aborted || mobile) throw error;
      return readStickerPosts(signal);
    });
  const categoryRows = metadata('categories', async () =>
    (await readList(`${inventory}/admin/categories?revision=${revision}`, signal, credentials)).rows
  ).catch(() => []);
  const storefrontLayout = includeModelGroups
    ? metadata('layout', async () => {
      const response = await fetch(`${inventory}/storefront-layout?revision=${revision}`, { signal, credentials, cache: 'no-store' });
      return response.ok ? response.json() : null;
    }).catch(() => null)
    : null;
  // Product order needs the layout but never the category menu.
  const [rows, layout] = await Promise.all([productRows, storefrontLayout]);
  if (mobile && rows.some(row => !Number.isInteger(row?.id) || typeof row.name !== 'string'
    || !Object.hasOwn(row, 'stock') || !Object.hasOwn(row, 'price'))) {
    throw new Error('Invalid inventory response');
  }
  const products = rows.map(row => {
    const letter = includeModelGroups && modelGroup(row.name);
    return {
      ...row, price: inventoryNumber(row.price), stock: inventoryNumber(row.stock),
      categories: [...new Set([...(row.categories || []), letter].filter(Boolean))],
    };
  });
  const catalog = assembleCatalog(products, layout);
  if (mobile && !signal.aborted) {
    // Preserve the display sequence to avoid requesting a second set of thumbnails.
    // The serializer keeps identity, images and labels only, never commerce fields.
    const display = [...products].sort((a, b) => compareStickerStock(a, b, catalog.sort, catalog.allModelGroupOrder));
    saveMobile('previews', display);
  }
  if (onCategories) categoryRows.then(names => {
    if (!signal.aborted) onCategories(menuFor(catalog.products, layout, names));
  });
  else catalog.categories = menuFor(products, layout, await categoryRows);
  return catalog;
}

export function mobilePreview() {
  const previews = readMobile('previews');
  if (!previews) return null;
  const layout = readMobile('layout');
  const products = previews.map(row => ({ ...row, price: null, stock: null }));
  return { ...assembleCatalog(products, layout), categories: menuFor(products, layout, readMobile('categories') ?? []) };
}

function menuFor(products, layout, categories) {
  const used = products.flatMap(product => product.categories);
  const available = new Set([...categories, ...used.sort()]);
  const ordered = Array.isArray(layout?.categories) ? layout.categories.filter(name => available.has(name)) : [];
  return [...new Set(['সব', ...ordered, ...available])];
}

function assembleCatalog(products, layout) {
  return {
    products,
    sort: layout?.sort,
    allModelGroupOrder: Array.isArray(layout?.all_model_group_order)
      ? [...new Set(layout.all_model_group_order.filter(group => /^[A-E]$/.test(group)))]
      : (/^[A-E]$/.test(layout?.first_model_group) ? [layout.first_model_group] : []),
    collectionGroupOrders: Array.isArray(layout?.collection_group_orders)
      ? layout.collection_group_orders.filter(entry => typeof entry?.name === 'string' && Array.isArray(entry.groups))
        .map(entry => ({ name: entry.name, groups: [...new Set(entry.groups.filter(group => /^[A-E]$/.test(group)))] }))
      : [],
  };
}
