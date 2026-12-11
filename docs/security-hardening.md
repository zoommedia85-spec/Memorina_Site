# تقوية أمان الموقع

## اتصلح في الكود (الفرع security/hardening)

| المشكلة | الحل | الملف |
|---|---|---|
| الموقع بيفتح على `http://` عادي من غير تحويل | الوركر بقى يحوّل أي طلب HTTP لـ HTTPS بـ 301 قبل ما يقدم الملفات | `src/index.js` + `wrangler.jsonc` |
| ملفات مش المفروض تتنشر كانت مفتوحة للعامة: `update-integrations.sql`, `update-collections-ribbon.sql`, `team-integration.md`, نسخة قديمة من الموقع في `site/` | ضفناها لـ `.assetsignore` | `.assetsignore` |
| قواعد `/admin` في `_headers` مكانت شغالة، لأن Cloudflare بيقدم `/admin.html` على `/admin` | ضفنا بلوك `/admin` (no-store + noindex) | `_headers` |
| `/admin` مذكور في robots | `robots.txt` | `robots.txt` |

## محتاج تغيير في لوحة التحكم (مش من الريبو)

### 1. قفل التسجيل في Supabase
`Authentication` -> `Sign In / Providers` -> `Email` -> اقفل **Allow new users to sign up**.
للتأكد: افتح `https://<project>.supabase.co/auth/v1/settings` بالـ anon key، لازم ترجع `"disable_signup": true`.

### 2. حماية `/admin` قبل ما توصل الصفحة
`Zero Trust` -> `Access` -> `Applications` -> `Add an application` -> `Self-hosted`:
- Application domain: `memorina-site.johnshoukry48.workers.dev`
- Path: `admin`
- Policy: `Allow` -> Include -> Emails -> إيميله.

بديل أخف: `Security` -> `WAF` -> `Rate limiting rules` -> path `/admin` -> 10 طلبات/دقيقة -> Block.

### 3. التأكد إن قاعدة البيانات فيها الحمايات
شغّل `supabase/verify-security.sql` في SQL Editor. المتوقع:
- `is_admin()` فيه شرط `aal2` (التحقق بخطوتين إجباري على مستوى الداتابيز، مش على مستوى المتصفح بس).
- `create_order` فيه `rate_limited` (5 طلبات/10 دقايق لكل IP، 5/ساعة لكل رقم، 150/10 دقايق إجمالي).
- `anon` مش قادر يقرأ أي جدول.

## بعد النشر
- `curl -I http://memorina-site.johnshoukry48.workers.dev/` لازم ترجع `301` و `Location: https://...`
- `curl -I https://memorina-site.johnshoukry48.workers.dev/update-integrations.sql` لازم ترجع `404`
- `curl -I https://memorina-site.johnshoukry48.workers.dev/admin` لازم يبان فيها `cache-control: no-store` و `x-robots-tag: noindex`

## بوابة /admin (اتعملت في الكود)

صفحة `/admin` بقت متقفلة بكلمة مرور قبل ما تتحمّل خالص، من غير أي حساب أو خدمة زيادة:

- `src/admin-gate.js` بيمسك `/admin` و `/admin.html` قبل ما يوصلوا للملفات.
- الوركر مش شايل كلمة المرور، شايف بس هاش SHA-256 معاه salt.
- أول دخول صح بيحط كوكي `HttpOnly` لمدة 30 يوم، فمش هيتسأل كل مرة.
- كلمة المرور محفوظة في الـ vault باسم "Memorina admin gate".
- لتغييرها: غيّر `SALT` و `PASSWORD_HASH` في `src/admin-gate.js` (الهاش = `sha256(salt + ":" + كلمة المرور)`) وحدّث الـ vault.

اللي لسه محتاج ضبط من برّه: قفل التسجيل في Supabase، وتشغيل `supabase/verify-security.sql` للتأكد من aal2 والـ rate limits.
