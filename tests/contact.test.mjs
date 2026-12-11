import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { createHandler } from '../api/contact.js';
import { validateContact, escapeHtml, createRateLimiter, buildEmail, sameOrigin } from '../api/_lib/contact.js';

const good = { name: 'Ayşe Şahin', email: 'ayse@ornek.com', subject: 'Web sitesi', message: 'Merhaba, bir site yaptırmak istiyorum.', website: '', elapsed: 8000 };
const H = { host: 'meilarem.com', origin: 'https://meilarem.com', 'content-type': 'application/json' };

function call(handler, { method = 'POST', headers = H, body = good, raw } = {}) {
  const payload = raw ?? JSON.stringify(body);
  const req = Readable.from([Buffer.from(payload)]);
  Object.assign(req, { method, headers: { ...headers, 'content-length': String(Buffer.byteLength(payload)) }, socket: { remoteAddress: '1.2.3.4' } });
  return new Promise((resolve) => {
    const res = { statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
      end(s) { resolve({ status: this.statusCode, headers: this.headers, json: s ? JSON.parse(s) : null }); } };
    handler(req, res);
  });
}
function setup(over = {}) {
  const sent = [];
  const handler = createHandler({
    sendEmail: async (m) => { sent.push(m); }, env: { RESEND_API_KEY: 'test' },
    log: { error() {} }, allow: createRateLimiter({ max: 100 }), ...over,
  });
  return { handler, sent };
}

test('geçerli mesaj gönderilir, reply-to ziyaretçinin adresi olur', async () => {
  const { handler, sent } = setup();
  const r = await call(handler);
  assert.equal(r.status, 200);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].replyTo, 'ayse@ornek.com');
  assert.equal(sent[0].to, 'meilarem.iletisim@gmail.com');
  assert.equal(r.headers['cache-control'], 'no-store');
});

test('GET ve diğer yöntemler reddedilir', async () => {
  const { handler } = setup();
  for (const m of ['GET', 'PUT', 'DELETE']) assert.equal((await call(handler, { method: m })).status, 405);
});

test('başka siteden (origin) gelen istek reddedilir', async () => {
  const { handler, sent } = setup();
  assert.equal((await call(handler, { headers: { ...H, origin: 'https://kotu-site.com' } })).status, 403);
  const { origin, ...noOrigin } = H;
  assert.equal((await call(handler, { headers: noOrigin })).status, 403);
  assert.equal(sent.length, 0);
});

test('JSON olmayan ve bozuk gövde reddedilir', async () => {
  const { handler } = setup();
  assert.equal((await call(handler, { headers: { ...H, 'content-type': 'text/plain' } })).status, 415);
  assert.equal((await call(handler, { raw: '{bozuk' })).status, 400);
  assert.equal((await call(handler, { raw: '[1,2]' })).status, 400);
  assert.equal((await call(handler, { raw: 'null' })).status, 400);
});

test('10 KB üzeri gövde reddedilir', async () => {
  const { handler } = setup();
  assert.equal((await call(handler, { body: { ...good, message: 'a'.repeat(12000) } })).status, 413);
});

test('bot tuzağı ve çok hızlı gönderim sessizce yutulur (e-posta gitmez)', async () => {
  const { handler, sent } = setup();
  assert.equal((await call(handler, { body: { ...good, website: 'http://spam' } })).status, 200);
  assert.equal((await call(handler, { body: { ...good, elapsed: 300 } })).status, 200);
  assert.equal((await call(handler, { body: { ...good, elapsed: 'abc' } })).status, 200);
  assert.equal(sent.length, 0);
});

test('hız sınırı: 10 dakikada 5 mesajdan sonra 429', async () => {
  const { handler, sent } = setup({ allow: createRateLimiter() });
  for (let i = 0; i < 5; i++) assert.equal((await call(handler)).status, 200);
  assert.equal((await call(handler)).status, 429);
  assert.equal(sent.length, 5);
});

test('hız sınırı pencere dolunca sıfırlanır', () => {
  let t = 0; const allow = createRateLimiter({ max: 1, windowMs: 1000, now: () => t });
  assert.equal(allow('a'), true); assert.equal(allow('a'), false);
  t = 1001; assert.equal(allow('a'), true);
});

test('alan doğrulama: tür, uzunluk, e-posta biçimi', () => {
  assert.equal(validateContact({ ...good, name: 'A' }).ok, false);
  assert.equal(validateContact({ ...good, name: ['dizi'] }).ok, false);
  assert.equal(validateContact({ ...good, name: { $ne: 1 } }).ok, false);
  assert.equal(validateContact({ ...good, email: 'yok' }).ok, false);
  assert.equal(validateContact({ ...good, email: 'a@b.com>, x@y.com' }).ok, false);
  assert.equal(validateContact({ ...good, message: 'kısa' }).ok, false);
  assert.equal(validateContact({ ...good, subject: 'x'.repeat(121) }).ok, false);
  assert.equal(validateContact({ ...good, subject: undefined }).ok, true);
});

test('e-posta başlığı enjeksiyonu: satır sonları ve kontrol karakterleri temizlenir', () => {
  const v = validateContact({ ...good, name: 'Ali\r\nBcc: kurban@x.com', subject: 'Konu\nBcc: a@b.com\u0000\u202E' });
  assert.equal(v.ok, true);
  assert.ok(!/[\r\n\u0000\u202E]/.test(v.data.name + v.data.subject));
  const mail = buildEmail(v.data);
  assert.ok(!/[\r\n]/.test(mail.subject));
});

test('HTML/XSS içerik e-postada kaçışlanır', () => {
  const v = validateContact({ ...good, name: '<img src=x onerror=alert(1)>', message: '<script>alert("x")</script> merhaba' });
  const { html } = buildEmail(v.data);
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('<img src=x'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.equal(escapeHtml(`&<>"'`), '&amp;&lt;&gt;&quot;&#39;');
});

test('Türkçe karakterler bozulmadan korunur', () => {
  const v = validateContact({ ...good, message: 'çğıöşü ÇĞİÖŞÜ — merhaba!' });
  assert.ok(v.data.message.includes('çğıöşü ÇĞİÖŞÜ'));
});

test('API anahtarı yoksa 503, gönderim hatasında 502; ayrıntı sızdırılmaz', async () => {
  const a = setup({ env: {} });
  const r1 = await call(a.handler);
  assert.equal(r1.status, 503);
  const b = setup({ sendEmail: async () => { throw new Error('Resend 401 gizli-ayrinti'); } });
  const r2 = await call(b.handler);
  assert.equal(r2.status, 502);
  assert.ok(!JSON.stringify(r2.json).includes('gizli'));
});

test('origin karşılaştırması alt alan adı hilesine kanmaz', () => {
  assert.equal(sameOrigin({ origin: 'https://meilarem.com.kotu.com', host: 'meilarem.com' }), false);
  assert.equal(sameOrigin({ origin: 'null', host: 'meilarem.com' }), false);
  assert.equal(sameOrigin({ origin: 'https://meilarem.com', host: 'meilarem.com' }), true);
});
