// Memorina: gate in front of the admin page.
//
// The Worker never holds the admin password. It holds a PBKDF2-SHA256 verifier
// (public salt; the iteration count is capped by the Workers CPU budget). A correct password mints a random session
// token; only the token's SHA-256 is kept server-side, with an expiry, so the
// cookie itself is opaque and cannot be turned back into the password.
// Repeated wrong passwords from one address lock the gate for a while.

const SALT = 'e35e40c4961da16f869e4ed5286a6488';
const ITERATIONS = 6000;
const PASSWORD_VERIFIER = '0424a64f65652675558d624fc5c5ebcc51bd2e3d32941bdb55a870fc540917ff';

const COOKIE_NAME = 'memorina_admin';
const SESSION_SECONDS = 30 * 24 * 60 * 60;
const MAX_FAILS = 5;
const LOCK_SECONDS = 15 * 60;
const GATED_PATHS = ['/admin', '/admin/', '/admin.html'];
// The panel's script is public otherwise; gate it behind the same session.
const GATED_ASSETS = ['/admin.js'];
const encoder = new TextEncoder();

const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

function hexToBytes(value) {
  const out = new Uint8Array(value.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = parseInt(value.substr(i * 2, 2), 16);
  return out;
}

function sameSecret(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value));
  return hex(new Uint8Array(digest));
}

async function verifyPassword(password) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: hexToBytes(SALT), iterations: ITERATIONS, hash: 'SHA-256' },
    key,
    256
  );
  return sameSecret(hex(new Uint8Array(bits)), PASSWORD_VERIFIER);
}

function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/* ---- small server-side store (hashed session ids and attempt counters) ---- */

function storeKey(origin, kind, id) {
  return new Request(new URL(`/__memorina_gate/${kind}/${id}`, origin).toString(), { method: 'GET' });
}

async function storePut(origin, kind, id, body, ttl) {
  try {
    await caches.default.put(
      storeKey(origin, kind, id),
      new Response(body, { headers: { 'cache-control': `max-age=${ttl}`, 'content-type': 'text/plain' } })
    );
    return true;
  } catch {
    return false;
  }
}

async function storeGet(origin, kind, id) {
  try {
    const hit = await caches.default.match(storeKey(origin, kind, id));
    return hit ? await hit.text() : null;
  } catch {
    return null;
  }
}

function readCookie(request, name) {
  const header = request.headers.get('Cookie') || '';
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    if (part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return '';
}

async function hasSession(request, origin) {
  const token = readCookie(request, COOKIE_NAME);
  if (!token || token.length < 20) return false;
  const stored = await storeGet(origin, 's', await sha256Hex(token));
  return stored === '1';
}

function clientId(request) {
  const ip =
    request.headers.get('cf-connecting-ip') ||
    request.headers.get('x-real-ip') ||
    'unknown';
  return sha256Hex(ip);
}

function page(body, status) {
  return new Response(body, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'x-robots-tag': 'noindex, nofollow',
      'referrer-policy': 'no-referrer',
      'x-frame-options': 'DENY',
      'x-content-type-options': 'nosniff',
      'content-security-policy':
        "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    },
  });
}

function loginPage(message) {
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Memorina admin</title>
<style>
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #f6f1e9; color: #2f4f43; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; }
  form { width: min(340px, 88vw); padding: 28px; border-radius: 16px; background: #fff; box-shadow: 0 10px 30px rgba(47, 79, 67, .12); }
  h1 { margin: 0 0 18px; font-size: 1.05rem; font-weight: 600; }
  p.error { margin: 0 0 14px; color: #a33; font-size: .9rem; }
  input { box-sizing: border-box; width: 100%; padding: 12px 14px; border: 1px solid #d8d2c6; border-radius: 10px; font-size: 1rem; }
  button { margin-top: 14px; width: 100%; padding: 12px; border: 0; border-radius: 10px; background: #2f4f43; color: #fff; font-size: 1rem; cursor: pointer; }
</style>
</head>
<body>
<form method="post" action="/admin">
  <h1>لوحة تحكم ميمورينا</h1>
  ${message ? `<p class="error">${message}</p>` : ''}
  <input type="password" name="password" placeholder="كلمة المرور" autocomplete="current-password" autofocus required>
  <button type="submit">دخول</button>
</form>
</body>
</html>`;
}

// Returns a Response when the request is for the admin page, or null to let the
// request continue to the static assets untouched.
export async function adminGate(request, env) {
  const url = new URL(request.url);
  const isPage = GATED_PATHS.includes(url.pathname);
  const isAsset = GATED_ASSETS.includes(url.pathname);
  if (!isPage && !isAsset) return null;
  const origin = url.origin;

  if (await hasSession(request, origin)) {
    if (request.method === 'GET' || request.method === 'HEAD') return env.ASSETS.fetch(request);
    if (isAsset) return new Response(null, { status: 405, headers: { allow: 'GET, HEAD', 'cache-control': 'no-store' } });
    return new Response(null, { status: 303, headers: { location: '/admin', 'cache-control': 'no-store' } });
  }

  if (isAsset) {
    return new Response('Unauthorized', {
      status: 401,
      headers: {
        'content-type': 'text/plain; charset=utf-8',
        'cache-control': 'no-store',
        'x-robots-tag': 'noindex, nofollow',
      },
    });
  }

  const who = await clientId(request);
  const fails = Number((await storeGet(origin, 'a', who)) || 0);

  if (request.method === 'POST') {
    if (fails >= MAX_FAILS) {
      return page(loginPage('محاولات كتير غلط. استنى ربع ساعة وجرب تاني.'), 429);
    }
    let password = '';
    try {
      const form = await request.formData();
      password = String(form.get('password') || '');
    } catch {
      password = '';
    }
    if (password && (await verifyPassword(password))) {
      await storePut(origin, 'a', who, '0', 1);
      const token = randomToken();
      await storePut(origin, 's', await sha256Hex(token), '1', SESSION_SECONDS);
      return new Response(null, {
        status: 303,
        headers: {
          location: '/admin',
          'cache-control': 'no-store',
          'set-cookie': `${COOKIE_NAME}=${token}; Path=/; Max-Age=${SESSION_SECONDS}; HttpOnly; Secure; SameSite=Lax`,
        },
      });
    }
    const next = fails + 1;
    await storePut(origin, 'a', who, String(next), LOCK_SECONDS);
    if (next >= MAX_FAILS) {
      return page(loginPage('محاولات كتير غلط. استنى ربع ساعة وجرب تاني.'), 429);
    }
    return page(loginPage('كلمة المرور غلط، جرب تاني.'), 401);
  }

  if (fails >= MAX_FAILS) {
    return page(loginPage('محاولات كتير غلط. استنى ربع ساعة وجرب تاني.'), 429);
  }
  return page(loginPage(''), 401);
}
