import { previewOrigin, validFile } from '../../src/mobilePreview.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).end();
  const { file } = req.query;
  if (!validFile(file) || Object.keys(req.query).length !== 1 || req.url.includes('?')) {
    return res.status(400).end();
  }

  // Public static files only. Never pass through request headers, query strings or redirects.
  try {
    const response = await fetch(previewOrigin + file, {
      credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(5000),
    });
    const size = Number(response.headers.get('content-length'));
    if (response.status !== 200 || response.headers.get('content-type') !== 'image/webp'
      || response.headers.has('set-cookie') || !(size > 0 && size <= 2_000_000)) {
      return res.status(502).end();
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    const ascii = new TextDecoder('ascii');
    if (bytes.length !== size || ascii.decode(bytes.subarray(0, 4)) !== 'RIFF'
      || ascii.decode(bytes.subarray(8, 12)) !== 'WEBP') return res.status(502).end();
    res.setHeader('Content-Type', 'image/webp');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=604800, s-maxage=2592000, immutable');
    return res.status(200).end(bytes);
  } catch {
    return res.status(502).end();
  }
}
