import assert from 'node:assert/strict';
import test from 'node:test';
import handler from '../api/mobile-preview.js';
import { previewOrigin, previewPath } from '../src/mobilePreview.js';

const file = '268-b86c59bf30fc784b-400w-q80.webp';
const url = previewOrigin + file;
const call = async (name, query = {}, method = 'GET') => {
  const res = {
    setHeader(k, v) { this[k] = v; }, status(n) { this.code = n; return this; },
    end(data) { this.body = data; },
  };
  await handler({ url: '/api/mobile-preview?file=' + name, query: { file: name, ...query },
    method, headers: { cookie: 'never-forward', authorization: 'never-forward' } }, res);
  return res;
};

test('limit preview delivery to versioned public thumbnails, never proxy input headers', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async (upstream, opts) => {
    assert.equal(upstream, url);
    assert.equal(opts.redirect, 'error');
    assert.equal(opts.credentials, 'omit');
    assert.equal(opts.headers, undefined);
    return new Response('RIFF1234WEBP', { headers: { 'content-length': '12', 'content-type': 'image/webp' } });
  });
  assert.equal(previewPath(url), '/api/mobile-preview?file=' + file);
  for (const bad of ['../' + file, file + '?a=1', 'https://example.org/' + file, 'logo.png']) {
    assert.equal(previewPath(previewOrigin + bad), null);
    assert.equal((await call(bad)).code, 400);
  }
  assert.equal((await call(file, { other: 1 })).code, 400);
  assert.equal((await call(file, { file: [file, file] })).code, 400);
  assert.equal((await call(file, {}, 'POST')).code, 405);
  assert.equal(fetch.mock.callCount(), 0);
  const ok = await call(file);
  assert.equal(ok.code, 200);
  assert.equal(ok.body.length, 12);
  assert.match(ok['Cache-Control'], /s-maxage=2592000/);
  fetch.mock.mockImplementation(async () => new Response('not an image'));
  const failed = await call(file);
  assert.equal(failed.code, 502);
  assert.equal(failed['Cache-Control'], 'no-store');
});
