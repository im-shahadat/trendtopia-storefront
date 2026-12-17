import { publicData } from '../src/mobileCatalog.js';

const paths = { categories: 'admin/categories', layout: 'storefront-layout' };
const origin = 'https://trendtopia.shahadatsarker.com/wp-json/trendtopia/v1';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).end();
  const { part } = req.query;
  if (typeof part !== 'string' || !Object.hasOwn(paths, part) || Object.keys(req.query).length !== 1) {
    return res.status(400).end();
  }
  if (req.headers.authorization || req.headers.cookie) return res.status(403).end();

  // Only anonymous menu data. No incoming headers, URLs or parameters reach WordPress.
  try {
    const response = await fetch(`${origin}/${paths[part]}?revision=${Date.now()}`, {
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(4000),
    });
    if (response.status !== 200 || response.headers.has('set-cookie')) return res.status(502).end();
    const data = publicData[part](await response.json());
    if (!data) return res.status(502).end();
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=30, must-revalidate');
    return res.status(200).json(data);
  } catch {
    return res.status(502).end();
  }
}
