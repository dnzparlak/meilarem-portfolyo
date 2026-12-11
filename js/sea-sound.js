// Tatlı deniz sesi — tamamen tarayıcıda, Web Audio API ile üretilir.
// Hiçbir ses dosyası indirilmez (telif yok, ek yük yok).
//
// İki katman:
//  1. Kıyıya hafifçe vuran küçük dalgalar: tiz, yumuşak bir "şşş" sesi
//     birkaç saniyede bir kabarıp söner. Derin uğultu yok (korkutucu olmasın).
//  2. Ara sıra çizgi film tarzı "blop" kabarcıklar: kısa, yükselen sinüs tonları.

const VOLUME = 0.05;       // genel ses düzeyi: bilerek kısık
const FADE_IN = 2;
const FADE_OUT = 0.6;

function noiseBuffer(ctx, seconds) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  // Pembe gürültüye yakın, yumuşak bir doku (Paul Kellet filtresi, sadeleştirilmiş)
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    b0 = 0.99765 * b0 + w * 0.099;
    b1 = 0.963 * b1 + w * 0.2965;
    b2 = 0.57 * b2 + w * 1.0526;
    d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.12;
  }
  // Döngü noktasında "tık" olmasın diye uçları yumuşat.
  const fade = Math.min(2048, len >> 4);
  for (let i = 0; i < fade; i++) { const k = i / fade; d[i] *= k; d[len - 1 - i] *= k; }
  return buf;
}

export class SeaSound {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.wash = null;
    this.playing = false;
    this.timers = [];
  }

  #build() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    const ctx = new AC();
    const master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);

    // Dalga katmanı: gürültü → yüksek geçiren (uğultuyu keser) → alçak geçiren (cızırtıyı keser)
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer(ctx, 6);
    src.loop = true;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 500;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600;
    const wash = ctx.createGain(); wash.gain.value = 0;
    src.connect(hp).connect(lp).connect(wash).connect(master);
    src.start();

    this.ctx = ctx;
    this.master = master;
    this.wash = wash;
    return true;
  }

  #later(fn, ms) { this.timers.push(setTimeout(fn, ms)); }

  // Tek bir küçük dalga: 1,5 sn'de kabarır, 2,5 sn'de çekilir.
  #wave() {
    if (!this.playing) return;
    const t = this.ctx.currentTime;
    const g = this.wash.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(0.6 + Math.random() * 0.4, t + 1.5);
    g.linearRampToValueAtTime(0.08, t + 4);
    this.#later(() => this.#wave(), 4000 + Math.random() * 1500);
  }

  // Tatlı "blop": kısa, yükselen sinüs tonu (bazen iki tane art arda).
  #bubble() {
    if (!this.playing) return;
    const blop = (delay) => {
      const t = this.ctx.currentTime + delay;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      const f = 380 + Math.random() * 260;
      o.type = 'sine';
      o.frequency.setValueAtTime(f, t);
      o.frequency.exponentialRampToValueAtTime(f * 2.2, t + 0.09);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.35, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
      o.connect(g).connect(this.master);
      o.start(t);
      o.stop(t + 0.14);
    };
    blop(0);
    if (Math.random() < 0.45) blop(0.16 + Math.random() * 0.1);
    this.#later(() => this.#bubble(), 2500 + Math.random() * 4500);
  }

  async start() {
    if (!this.ctx && !this.#build()) return false;
    await this.ctx.resume();
    const g = this.master.gain;
    const t = this.ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(VOLUME, t + FADE_IN);
    if (!this.playing) {
      this.playing = true;
      this.#wave();
      this.#later(() => this.#bubble(), 1200);
    }
    return true;
  }

  stop() {
    if (!this.ctx) return;
    this.playing = false;
    this.timers.forEach(clearTimeout);
    this.timers = [];
    const g = this.master.gain;
    const t = this.ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(0, t + FADE_OUT);
    setTimeout(() => { if (!this.playing && this.ctx) this.ctx.suspend(); }, FADE_OUT * 1000 + 100);
  }
}
