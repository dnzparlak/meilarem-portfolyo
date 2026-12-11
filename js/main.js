import { SeaSound } from './sea-sound.js';

// ---------------------------------------------------------------
// Pencereler (<dialog>): Esc ile kapanma ve odak yönetimi tarayıcıdan gelir.
// Adres çubuğundaki #hakkimda, #isler… ile doğrudan açılabilir (paylaşılabilir).
// ---------------------------------------------------------------
const WINDOWS = ['hakkimda', 'isler', 'baglantilar', 'iletisim'];
let lastTrigger = null;

function openWin(id, trigger) {
  const dlg = document.getElementById(id);
  if (!dlg || !WINDOWS.includes(id)) return;
  document.querySelectorAll('dialog[open]').forEach((d) => { if (d !== dlg) d.close(); });
  if (!dlg.open) dlg.showModal();
  lastTrigger = trigger || null;
  if (location.hash !== `#${id}`) history.replaceState(null, '', `#${id}`);
}

document.querySelectorAll('[data-open]').forEach((btn) => {
  btn.addEventListener('click', () => openWin(btn.dataset.open, btn));
});

WINDOWS.forEach((id) => {
  const dlg = document.getElementById(id);
  if (!dlg) return;
  dlg.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => dlg.close()));
  // Pencerenin dışına (karartılmış alana) tıklayınca kapan.
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener('close', () => {
    if (location.hash === `#${id}`) history.replaceState(null, '', location.pathname + location.search);
    if (lastTrigger) lastTrigger.focus();
  });
});

function openFromHash() {
  const id = decodeURIComponent(location.hash.slice(1));
  if (WINDOWS.includes(id)) openWin(id);
}
window.addEventListener('hashchange', openFromHash);
openFromHash();

// ---------------------------------------------------------------
// Deniz sesi: tarayıcılar ses için kullanıcı etkileşimi şartı koyar.
// Ziyaretçi sesi kapatmadıysa ilk tıklamasında/tuşunda yumuşakça başlar;
// sekme arka plana geçince durur, geri gelince devam eder.
// ---------------------------------------------------------------
const PREF_KEY = 'denizSesi';
const sound = new SeaSound();
const btn = document.getElementById('ses');

function readPref() {
  try { return localStorage.getItem(PREF_KEY) !== 'kapali'; } catch { return true; }
}
function writePref(on) {
  try { localStorage.setItem(PREF_KEY, on ? 'acik' : 'kapali'); } catch { /* gizli mod vb. */ }
}
function render(on) {
  btn.setAttribute('aria-pressed', String(on));
  const text = on ? 'Deniz sesini kapat' : 'Deniz sesini aç';
  btn.setAttribute('aria-label', text);
  btn.title = text;
}

let wanted = readPref();
render(false);

async function setSound(on) {
  wanted = on;
  writePref(on);
  if (on) render(await sound.start());
  else { sound.stop(); render(false); }
}

btn.addEventListener('click', (e) => {
  e.stopPropagation();
  setSound(!sound.playing);
});

function firstInteraction(e) {
  window.removeEventListener('pointerdown', firstInteraction);
  window.removeEventListener('keydown', firstInteraction);
  // İlk etkileşim ses butonunun kendisiyse kararı butona bırak
  // (yoksa ses açılıp aynı tıklamayla hemen kapanırdı).
  if (e.target instanceof Element && e.target.closest('#ses')) return;
  if (wanted && !sound.playing) setSound(true);
}
window.addEventListener('pointerdown', firstInteraction);
window.addEventListener('keydown', firstInteraction);

document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (sound.playing) sound.stop(); }
  else if (wanted && sound.ctx) sound.start().then(render);
});

// ---------------------------------------------------------------
// İletişim formu
// ---------------------------------------------------------------
const form = document.getElementById('form');
const status = document.getElementById('durum');
const sendBtn = form.querySelector('.send');
const openedAt = performance.now();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function setStatus(text, kind) {
  status.textContent = text;
  status.className = `form-status ${kind || ''}`;
}

function check() {
  const f = form.elements;
  const problems = [];
  const mark = (el, bad) => el.setAttribute('aria-invalid', String(bad));
  const name = f.name.value.trim();
  const email = f.email.value.trim();
  const message = f.message.value.trim();
  mark(f.name, name.length < 2); if (name.length < 2) problems.push('adını');
  mark(f.email, !EMAIL_RE.test(email)); if (!EMAIL_RE.test(email)) problems.push('geçerli bir e-posta');
  mark(f.message, message.length < 10); if (message.length < 10) problems.push('en az 10 karakterlik bir mesaj');
  return problems;
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const problems = check();
  if (problems.length) {
    setStatus(`Lütfen ${problems.join(', ')} yaz.`, 'err');
    form.querySelector('[aria-invalid="true"]')?.focus();
    return;
  }
  const f = form.elements;
  const payload = {
    name: f.name.value.trim(),
    email: f.email.value.trim(),
    subject: f.subject.value.trim(),
    message: f.message.value.trim(),
    website: f.website.value,               // bot tuzağı
    elapsed: Math.round(performance.now() - openedAt),
  };
  sendBtn.disabled = true;
  setStatus('gönderiliyor…');
  try {
    const res = await fetch('/api/contact', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      form.reset();
      setStatus('Mesajın ulaştı, teşekkürler! En kısa sürede dönüş yapacağım.', 'ok');
    } else {
      setStatus(data.error || 'Bir sorun oldu, lütfen e-posta ile ulaş.', 'err');
    }
  } catch {
    setStatus('Bağlantı kurulamadı. İnternetini kontrol edip tekrar dene ya da e-posta at.', 'err');
  } finally {
    sendBtn.disabled = false;
  }
});
