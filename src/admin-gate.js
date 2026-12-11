// Memorina: gate in front of the admin page.
//
// The Worker never holds the admin password. It holds a salted SHA-256 hash of
// it (SALT + PASSWORD_HASH below), which is not a usable credential on its own.
// A correct password sets a 30-day HttpOnly cookie, so the form is only shown
// when that session expires or the password changes.

const SALT = '84c09dc952cb109617ce971a40e81efe';
const PASSWORD_HASH = 'ed7dd727dba7af7f129c433f7b4c84fd84f3cb3a0a49f09f8d641aa83fa8baf1';

const COOKIE_NAME = 'memorina_admin';
const SESSION_SECONDS = 30 * 24 * 60 * 60;
const GATED_PATHS = ['/admin', '/admin/', '/admin.html'];
const encoder = new TextEncoder();

const hex = (buffer) =>
  Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, '0')).join('');

async function hashPassword(password) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(`${SALT}:${password}`));
  return hex(digest);
}

function sameSecret(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function readCookie(request) {
  const header = request.headers.get('Cookie') || '';
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    if (part.slice(0, index).trim() === COOKIE_NAME) return part.slice(index + 1).trim();
  }
  return '';
}

function decodeToken(token) {
  const base64 = token.replace(/-/g, '+').replace(/_/g, '/');
  try {
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return '';
  }
}

function encodeToken(password) {
  const bytes = encoder.encode(password);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function hasSession(request) {
  const token = readCookie(request);
  if (!token) return false;
  const password = decodeToken(token);
  if (!password) return false;
  return sameSecret(await hashPassword(password), PASSWORD_HASH);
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
  if (!GATED_PATHS.includes(url.pathname)) return null;

  if (await hasSession(request)) {
    if (request.method === 'GET' || request.method === 'HEAD') return env.ASSETS.fetch(request);
    return new Response(null, { status: 303, headers: { location: '/admin', 'cache-control': 'no-store' } });
  }

  if (request.method === 'POST') {
    let password = '';
    try {
      const form = await request.formData();
      password = String(form.get('password') || '');
    } catch {
      password = '';
    }
    if (password && sameSecret(await hashPassword(password), PASSWORD_HASH)) {
      return new Response(null, {
        status: 303,
        headers: {
          location: '/admin',
          'cache-control': 'no-store',
          'set-cookie': `${COOKIE_NAME}=${encodeToken(password)}; Path=/; Max-Age=${SESSION_SECONDS}; HttpOnly; Secure; SameSite=Lax`,
        },
      });
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
    return page(loginPage('كلمة المرور غلط، جرب تاني.'), 401);
  }

  return page(loginPage(''), 401);
}
