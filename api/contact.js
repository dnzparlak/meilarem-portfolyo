// POST /api/contact — Vercel sunucusuz fonksiyonu (Node.js).
// Gerekli ortam değişkenleri (.env.example'a bak):
//   RESEND_API_KEY      — Resend API anahtarı (zorunlu)
//   CONTACT_TO_EMAIL    — mesajların gideceği adres
//   CONTACT_FROM_EMAIL  — gönderen (Resend'de doğrulanmış alan adı ya da onboarding@resend.dev)
import {
  validateContact, looksLikeBot, createRateLimiter, sameOrigin, clientIp, buildEmail, MAX_BODY_BYTES,
} from './_lib/contact.js';

function send(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

async function readJson(req) {
  // Vercel gövdeyi önceden ayrıştırmış olabilir.
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'object') return req.body;
    if (typeof req.body === 'string') return JSON.parse(req.body);
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw Object.assign(new Error('too large'), { code: 413 });
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

async function sendWithResend({ to, from, replyTo, subject, text, html }, apiKey) {
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [to], reply_to: replyTo, subject, text, html }),
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new Error(`Resend ${r.status}`);
}

export function createHandler({
  sendEmail = sendWithResend,
  allow = createRateLimiter(),
  env = process.env,
  log = console,
} = {}) {
  return async function handler(req, res) {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return send(res, 405, { error: 'Yalnızca POST.' });
    }
    if (!sameOrigin(req.headers)) return send(res, 403, { error: 'İzin verilmeyen kaynak.' });

    const type = String(req.headers['content-type'] || '');
    if (!type.toLowerCase().startsWith('application/json')) {
      return send(res, 415, { error: 'İstek JSON olmalı.' });
    }
    const len = Number(req.headers['content-length'] || 0);
    if (len > MAX_BODY_BYTES) return send(res, 413, { error: 'Mesaj çok uzun.' });

    let body;
    try {
      body = await readJson(req);
    } catch (e) {
      if (e && e.code === 413) return send(res, 413, { error: 'Mesaj çok uzun.' });
      return send(res, 400, { error: 'Geçersiz istek.' });
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return send(res, 400, { error: 'Geçersiz istek.' });
    }

    if (!allow(clientIp(req.headers, req.socket?.remoteAddress))) {
      return send(res, 429, { error: 'Çok fazla mesaj gönderildi. Biraz sonra tekrar dene ya da e-posta at.' });
    }

    // Botlara başarı dönülür: tuzağa düştüklerini anlamasınlar.
    if (looksLikeBot(body)) return send(res, 200, { ok: true });

    const v = validateContact(body);
    if (!v.ok) return send(res, 400, { error: v.error });

    const apiKey = env.RESEND_API_KEY;
    if (!apiKey) {
      log.error('[contact] RESEND_API_KEY tanımlı değil');
      return send(res, 503, { error: 'Form şu an çalışmıyor, lütfen e-posta ile ulaş.' });
    }

    const mail = buildEmail(v.data);
    try {
      await sendEmail({
        to: env.CONTACT_TO_EMAIL || 'meilarem.iletisim@gmail.com',
        from: env.CONTACT_FROM_EMAIL || 'meilarem portfolyo <onboarding@resend.dev>',
        replyTo: v.data.email,
        ...mail,
      }, apiKey);
    } catch (e) {
      log.error('[contact] gönderim hatası:', e && e.message);
      return send(res, 502, { error: 'Mesaj gönderilemedi, lütfen e-posta ile ulaş.' });
    }
    return send(res, 200, { ok: true });
  };
}

export default createHandler();
