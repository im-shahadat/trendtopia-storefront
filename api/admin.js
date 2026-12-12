import { Buffer } from 'node:buffer';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import process from 'node:process';

const wordpress = 'https://trendtopia.shahadatsarker.com/wp-json';
const origin = 'https://trendtopia.shop';
const cookieName = '__Host-trendtopia-admin';
const lifetime = 30 * 60;
const actions = new Set(['update-price', 'update-category', 'create-category', 'delete-category', 'update-category-order']);

function cookie(value, seconds) {
  return `${cookieName}=${value}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${seconds}`;
}

function seal(key, auth) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const payload = JSON.stringify({ auth, expires: Date.now() + lifetime * 1000 });
  const ciphertext = Buffer.concat([cipher.update(payload, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64url');
}

function readSession(key, cookies) {
  const field = (cookies || '').split(/;\s*/).find(item => item.startsWith(cookieName + '='));
  if (!field) return null;
  try {
    const bytes = Buffer.from(field.slice(cookieName.length + 1), 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
    decipher.setAuthTag(bytes.subarray(12, 28));
    const plaintext = Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]);
    const session = JSON.parse(plaintext.toString('utf8'));
    return session.expires > Date.now() ? session.auth : null;
  } catch {
    return null;
  }
}

export default async function admin(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  const fail = (status, message) => res.status(status).json({ message });
  if (req.method !== 'POST') return fail(405, 'POST required.');
  if (req.headers.origin !== origin) return fail(403, 'Open the dashboard on trendtopia.shop.');
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') return fail(415, 'JSON required.');
  const { action, username, password, payload } = req.body || {};
  if (action === 'logout') {
    res.setHeader('Set-Cookie', cookie('', 0));
    return res.json({ success: true });
  }
  if (!actions.has(action) && action !== 'login' && action !== 'session') return fail(400, 'Unknown action.');
  const secret = process.env.ADMIN_SESSION_KEY || '';
  if (!/^[a-f0-9]{64}$/i.test(secret)) return fail(503, 'Dashboard login is not configured.');
  const key = Buffer.from(secret, 'hex');
  let auth = readSession(key, req.headers.cookie);
  if (action === 'login') {
    if (typeof username !== 'string' || !username.trim() || username.length > 100 || username.includes(':') ||
        typeof password !== 'string' || !/^[A-Za-z0-9]{24}$/.test(password.replaceAll(' ', ''))) {
      return fail(401, 'Enter your WordPress username and generated application password.');
    }
    auth = 'Basic ' + Buffer.from(username.trim() + ':' + password.replaceAll(' ', '')).toString('base64');
  }
  if (!auth) return fail(401, 'Please sign in.');

  try {
    const options = { headers: { Authorization: auth }, redirect: 'error', cache: 'no-store' };
    const me = await fetch(wordpress + '/wp/v2/users/me?context=edit&_fields=capabilities', {
      ...options, signal: AbortSignal.timeout(10000),
    });
    if (me.status === 401 || me.status === 403) {
      res.setHeader('Set-Cookie', cookie('', 0));
      return fail(me.status, 'WordPress did not authorize this account. Check your username and application password.');
    }
    if (!me.ok) return fail(502, 'WordPress account verification is unavailable.');
    if ((await me.json()).capabilities?.manage_options !== true) {
      res.setHeader('Set-Cookie', cookie('', 0));
      return fail(403, 'A WordPress administrator account is required.');
    }
    if (action === 'login' || action === 'session') {
      if (action === 'login') res.setHeader('Set-Cookie', cookie(seal(key, auth), lifetime));
      return res.json({ success: true });
    }
    const result = await fetch(wordpress + '/trendtopia/v1/admin/' + action, {
      ...options, method: 'POST', headers: { Authorization: auth, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload), signal: AbortSignal.timeout(15000),
    });
    const data = await result.json();
    return res.status(result.status).json(data);
  } catch {
    return fail(502, 'Could not confirm the WordPress response. Refresh before retrying a change.');
  }
}
