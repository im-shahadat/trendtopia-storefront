import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/mobile-menu.js';
import { loadStickerCatalog, mobilePreview } from '../src/stickerCatalog.js';
import { watchCatalog } from '../src/watchCatalog.js';

const layout = { sort: 'model', categories: ['New'], all_model_group_order: ['B'] };
const item = { id: 12, name: 'B3', categories: ['New'], image: '/full', mobile_image: '/small', stock: 5, price: 100 };
const signal = new AbortController().signal;
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

function storage() {
  const data = new Map();
  globalThis.sessionStorage = { getItem: key => data.get(key), setItem: (key, value) => data.set(key, value) };
  return data;
}

test('warm metadata never supplies price, stock or private fields, and expires', async t => {
  const data = storage();
  const now = Date.now();
  t.mock.method(Date, 'now', () => now);
  let calls = 0;
  const fetch = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.credentials, 'omit');
    if (url.includes('/products?revision=')) {
      assert.equal(options.cache, 'no-store');
      calls++;
      return Response.json([{ ...item, stock: calls === 1 ? 5 : 0, price: 100 + calls, private: 'secret' }]);
    }
    return Response.json(url.endsWith('layout') ? layout : ['New']);
  });
  const load = () => loadStickerCatalog(signal, { onCategories() {} });
  await load();
  await tick();
  assert.equal(fetch.mock.callCount(), 3);
  assert.equal(mobilePreview().products[0].stock, null);
  assert.equal(mobilePreview().products[0].price, null);
  assert.doesNotMatch([...data.values()].join(''), /"stock"|"price"|secret/);
  const next = await load();
  assert.equal(fetch.mock.callCount(), 4);
  assert.equal(next.products[0].stock, 0);
  assert.equal(next.products[0].price, 102);
  Date.now.mock.mockImplementation(() => now + 60_001);
  assert.equal(mobilePreview(), null);
  await load();
  assert.equal(fetch.mock.callCount(), 7);
});

test('edge failure falls back, slow category menu does not hold up grid, no stock fallback', async t => {
  storage();
  const names = Promise.withResolvers();
  let menu;
  let failed = false;
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.startsWith('/api/')) return new Response('', { status: 502 });
    if (url.includes('/admin/categories')) return names.promise;
    if (url.includes('/storefront-layout')) return Response.json(layout);
    assert.match(url, /products\?revision=/);
    return failed ? new Response('', { status: 500 }) : Response.json([item]);
  });
  const load = () => loadStickerCatalog(signal, { onCategories(value) { menu = value; } });
  const result = await load();
  assert.deepEqual(result.allModelGroupOrder, ['B']);
  assert.equal(menu, undefined);
  names.resolve(Response.json(['Extra']));
  await tick();
  assert.ok(menu.includes('Extra'));
  failed = true;
  await assert.rejects(load(), /500/);
});

test('only successful anonymous menu reads are shared, with a fixed origin and field allowlist', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async url => {
    assert.match(url, /^https:\/\/trendtopia\.shahadatsarker\.com\/wp-json\/trendtopia\/v1\/storefront-layout\?revision=\d+$/);
    return Response.json({ ...layout, stock: 4, price: 20 });
  });
  const call = async overrides => {
    const res = {
      setHeader(k, v) { this[k] = v; }, status(n) { this.code = n; return this; },
      end() {}, json(data) { this.body = data; },
    };
    await handler({ query: { part: 'layout' }, headers: {}, method: 'GET', ...overrides }, res);
    return res;
  };
  for (const req of [{ method: 'POST' }, { headers: { authorization: 'x' } }, { headers: { cookie: 'x' } },
    { query: { part: 'products' } }, { query: { part: 'categories', other: 'x' } }]) {
    assert.equal((await call(req))['Cache-Control'], 'no-store');
  }
  assert.equal(fetch.mock.callCount(), 0);
  const good = await call({});
  assert.match(good['Cache-Control'], /s-maxage=30/);
  assert.equal(good.body.stock, undefined);
  assert.equal(good.body.price, undefined);
  fetch.mock.mockImplementation(async () => Response.json({ error: 'failure' }));
  assert.equal((await call({}))['Cache-Control'], 'no-store');
});

test('refresh at 45s, pause in background, immediate resume, no overlapping poll, timeout masks stock', async t => {
  storage();
  globalThis.window = new EventTarget();
  globalThis.document = new EventTarget();
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  let calls = 0;
  const states = [];
  t.mock.method(globalThis, 'fetch', async url => {
    if (!url.includes('/products?')) return Response.json(url.endsWith('layout') ? layout : []);
    calls++;
    if (calls === 3) return new Promise(() => {});
    return Response.json([{ ...item, stock: calls }]);
  });
  const flush = () => new Promise(resolve => queueMicrotask(() => queueMicrotask(resolve)));
  const settle = async () => { for (let i = 0; i < 10; i++) await flush(); };
  const stop = watchCatalog(true, { onCategories() {}, onCatalog: c => states.push(c.products[0].stock),
    onUnavailable: failed => states.push(failed ? 'error' : 'hidden') });
  await settle();
  t.mock.timers.tick(45_000);
  await settle();
  document.hidden = true;
  document.dispatchEvent(new Event('visibilitychange'));
  t.mock.timers.tick(90_000);
  assert.equal(calls, 2);
  document.hidden = false;
  document.dispatchEvent(new Event('visibilitychange'));
  window.dispatchEvent(new Event('focus'));
  assert.equal(calls, 3);
  t.mock.timers.tick(12_000);
  window.dispatchEvent(new Event('online'));
  await settle();
  stop();
  assert.deepEqual(states, [1, 2, 'hidden', 'error', 4]);
});
