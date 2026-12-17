// Per-tab, display-only data. Never write a raw API response to storage.
const lifetime = 60_000;
const key = part => 'trendtopia:mobile:v1:' + part;
const strings = values => Array.isArray(values) && values.every(v => typeof v === 'string');
export const publicData = {
  categories: names => strings(names) ? names : null,
  layout: layout => {
    if (!strings(layout?.categories) || !['model', 'price-low', 'price-high'].includes(layout.sort)) return null;
    const orders = layout.collection_group_orders ?? [];
    if (!Array.isArray(orders) || orders.some(item => typeof item?.name !== 'string' || !strings(item.groups))) return null;
    return {
      categories: layout.categories, sort: layout.sort,
      first_model_group: typeof layout.first_model_group === 'string' ? layout.first_model_group : '',
      all_model_group_order: strings(layout.all_model_group_order) ? layout.all_model_group_order : null,
      collection_group_orders: orders.map(({ name, groups }) => ({ name, groups })),
    };
  },
  previews: rows => {
    if (!Array.isArray(rows) || !rows.length || rows.some(row => !Number.isInteger(row?.id)
      || typeof row.name !== 'string' || typeof row.image !== 'string'
      || !strings(row.categories))) return null;
    return rows.map(({ id, name, image, mobile_image, categories }) => ({
      id, name, image, mobile_image: typeof mobile_image === 'string' ? mobile_image : '', categories,
    }));
  },
};

export function readMobile(part) {
  try {
    const entry = JSON.parse(sessionStorage.getItem(key(part)));
    const age = Date.now() - entry?.time;
    if (age >= 0 && age < lifetime) return publicData[part](entry.data);
  } catch { /* Blocked or corrupt storage is a cache miss. */ }
  return null;
}

export function saveMobile(part, value) {
  try {
    const data = publicData[part](value);
    if (data) sessionStorage.setItem(key(part), JSON.stringify({ time: Date.now(), data }));
  } catch { /* Browsing still works without storage. */ }
}

export async function mobileMetadata(part, load, signal) {
  const cached = readMobile(part);
  if (cached) return cached;
  let value;
  if (!import.meta.env?.VITE_API_BASE_URL) {
    try {
      const response = await fetch('/api/mobile-menu?part=' + part, {
        credentials: 'omit', signal: AbortSignal.any([signal, AbortSignal.timeout(4500)]),
      });
      if (response.ok) value = publicData[part](await response.json());
    } catch {
      signal.throwIfAborted();
    }
  }
  // Local Vite, custom origins and unavailable edge routes use the original reader.
  if (!value) value = publicData[part](await load());
  if (!signal.aborted) saveMobile(part, value);
  return value ?? (part === 'categories' ? [] : null);
}
