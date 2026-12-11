// Yerel geliştirme sunucusu: `npm run dev` → http://localhost:3000
// vercel.json'daki güvenlik başlıklarını aynen uygular; böylece CSP ihlalleri
// daha yayına çıkmadan yerelde görülür. /api/contact gerçek fonksiyonu çalıştırır
// (.env içinde RESEND_API_KEY yoksa 503 döner — bu beklenen davranıştır).
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { readFileSync, existsSync } from 'node:fs';
import { join, normalize, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const PORT = Number(process.env.PORT) || 3000;

if (existsSync(join(ROOT, '.env'))) {
  for (const line of readFileSync(join(ROOT, '.env'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2];
  }
}
const { default: contact } = await import('./api/contact.js');
const config = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8'));
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp',
  '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml', '.webmanifest': 'application/manifest+json',
};
// Yalnızca yayınlanacak dosyalar sunulur (Vercel'deki gibi gizli dosyalar dışarıda kalır).
const BLOCKED = /(^|\/)(\.env|\.git|node_modules|api|tests|dev-server\.mjs|package(-lock)?\.json|vercel\.json|README\.md|\.env\.example|\.vercelignore)(\/|$)/;

function applyHeaders(res, path) {
  for (const rule of config.headers) {
    const re = new RegExp(`^${rule.source.replace(/\(\.\*\)/g, '.*')}$`);
    if (re.test(path)) for (const h of rule.headers) res.setHeader(h.key, h.value);
  }
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  let path = decodeURIComponent(url.pathname);
  applyHeaders(res, path);
  if (path === '/api/contact') return contact(req, res);
  if (path.startsWith('/api/')) { res.statusCode = 404; return res.end(); }
  if (path.endsWith('/')) path += 'index.html';
  const rel = normalize(path).replace(/^([\/])+/, '');
  const file = join(ROOT, rel);
  if (!file.startsWith(ROOT) || BLOCKED.test(rel.split(sep).join('/'))) return notFound(res);
  try {
    let f = file;
    if (!extname(f) && !(await stat(f).catch(() => null))?.isFile()) f += '.html';
    const body = await readFile(f);
    res.setHeader('Content-Type', TYPES[extname(f)] || 'application/octet-stream');
    res.end(body);
  } catch { notFound(res); }
}).listen(PORT, () => console.log(`http://localhost:${PORT}`));

async function notFound(res) {
  res.statusCode = 404;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(await readFile(join(ROOT, '404.html')));
}
