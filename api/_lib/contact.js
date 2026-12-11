// İletişim formunun sunucu tarafı mantığı. api/contact.js bunu kullanır (alt çizgili klasör uç nokta olmaz);
// testler (tests/contact.test.mjs) doğrudan bu dosyayı çağırır.
//
// Güvenlik katmanları:
//  1. Yalnızca POST + application/json, gövde en fazla 10 KB
//  2. Origin kontrolü: başka sitelerden bu uç noktaya istek atılamaz
//  3. Bot tuzağı (gizli "website" alanı) + insan hızı kontrolü (en az 2,5 sn)
//  4. IP başına hız sınırı (10 dakikada 5 mesaj)
//  5. Katı alan doğrulama, kontrol karakteri temizliği, uzunluk sınırları
//  6. E-posta içeriğinde HTML kaçışı; ham hata mesajları istemciye dönmez

export const LIMITS = { name: [2, 80], email: [6, 254], subject: [0, 120], message: [10, 3000] };
const MAX_BODY_BYTES = 10 * 1024;
const MIN_ELAPSED_MS = 2500;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX = 5;

const EMAIL_RE = /^[^\s@<>"'`,;:()\\]+@[^\s@<>"'`,;:()\\]+\.[^\s@<>"'`,;:()\\]{2,}$/;
// C0/C1 kontrol karakterleri ve yön değiştiren (bidi) karakterler
const CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F‪-‮⁦-⁩]/g;

function clean(value, { multiline = false } = {}) {
  if (typeof value !== 'string') return null;
  let v = value.replace(CONTROL_RE, '');
  v = multiline ? v.replace(/\r\n?/g, '\n') : v.replace(/[\r\n\t]+/g, ' ');
  return v.trim();
}

/** @returns {{ok:true,data:object}|{ok:false,error:string}} */
export function validateContact(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Geçersiz istek.' };
  }
  const name = clean(body.name);
  const email = clean(body.email);
  const subject = clean(body.subject ?? '');
  const message = clean(body.message, { multiline: true });

  const within = (v, [min, max]) => v !== null && v.length >= min && v.length <= max;
  if (!within(name, LIMITS.name)) return { ok: false, error: 'Adın 2–80 karakter olmalı.' };
  if (!within(email, LIMITS.email) || !EMAIL_RE.test(email)) return { ok: false, error: 'Geçerli bir e-posta adresi yaz.' };
  if (!within(subject, LIMITS.subject)) return { ok: false, error: 'Konu en fazla 120 karakter olabilir.' };
  if (!within(message, LIMITS.message)) return { ok: false, error: 'Mesajın 10–3000 karakter olmalı.' };

  return { ok: true, data: { name, email, subject, message } };
}

/** Bot gibi davranan istekleri ayıklar. true = muhtemelen bot. */
export function looksLikeBot(body) {
  if (typeof body.website === 'string' && body.website.trim() !== '') return true;
  const elapsed = Number(body.elapsed);
  if (!Number.isFinite(elapsed) || elapsed < MIN_ELAPSED_MS) return true;
  return false;
}

export function escapeHtml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/**
 * Basit, bellek içi hız sınırlayıcı. Sunucusuz ortamda her örnek kendi
 * sayacını tutar; yani "en iyi çaba" düzeyindedir — bot tuzağı ve origin
 * kontrolüyle birlikte kişisel bir portfolyo için yeterlidir.
 */
export function createRateLimiter({ windowMs = RATE_WINDOW_MS, max = RATE_MAX, now = () => Date.now() } = {}) {
  const hits = new Map();
  return function allow(key) {
    const t = now();
    const recent = (hits.get(key) || []).filter((x) => t - x < windowMs);
    if (recent.length >= max) { hits.set(key, recent); return false; }
    recent.push(t);
    hits.set(key, recent);
    if (hits.size > 5000) {               // bellek şişmesin
      for (const [k, v] of hits) if (!v.some((x) => t - x < windowMs)) hits.delete(k);
    }
    return true;
  };
}

export function sameOrigin(headers) {
  const origin = headers.origin;
  const host = headers['x-forwarded-host'] || headers.host;
  if (!origin || !host) return false;
  try { return new URL(origin).host === String(host).split(',')[0].trim(); } catch { return false; }
}

export function clientIp(headers, fallback = 'unknown') {
  const real = headers['x-real-ip'];
  if (typeof real === 'string' && real) return real.trim();
  const fwd = headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd) return fwd.split(',')[0].trim();
  return fallback;
}

export function buildEmail({ name, email, subject, message }) {
  const title = subject || 'Yeni mesaj';
  const text = `Ad: ${name}\nE-posta: ${email}\nKonu: ${title}\n\n${message}\n`;
  const html = `<div style="font-family:Arial,sans-serif;color:#23413F;max-width:600px">
<h2 style="color:#267A62;margin:0 0 12px">Portfolyodan yeni mesaj</h2>
<p style="margin:0 0 4px"><strong>Ad:</strong> ${escapeHtml(name)}</p>
<p style="margin:0 0 4px"><strong>E-posta:</strong> ${escapeHtml(email)}</p>
<p style="margin:0 0 16px"><strong>Konu:</strong> ${escapeHtml(title)}</p>
<div style="white-space:pre-wrap;background:#FFF6E5;border-radius:12px;padding:14px">${escapeHtml(message)}</div>
</div>`;
  return { subject: `[meilarem] ${title} — ${name}`.slice(0, 200), text, html };
}

export { MAX_BODY_BYTES };
