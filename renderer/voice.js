// Robot-speak: R2-style chirps synthesised with WebAudio, plus matching gibberish "text".
let ac;
const SYL = ['bee', 'boo', 'wip', 'zrt', 'dee', 'bwoo', 'tik', 'vrr', 'oop', 'dwee', 'pip', 'zzt', 'woo', 'bip', 'krr', 'eep'];
const hash = (s) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
const rng = (seed) => () => ((seed = Math.imul(seed ^ (seed >>> 15), 2246822507) + 0x9e3779b9 | 0) >>> 0) / 4294967296;

export function gibberish(text) {
  const r = rng(hash(text)), words = text.split(/\s+/).filter(Boolean).slice(0, 6);
  return words.map((w) => {
    let s = ''; const n = Math.max(1, Math.min(3, Math.round(w.length / 3.5)));
    for (let i = 0; i < n; i++) s += SYL[Math.floor(r() * SYL.length)] + (i < n - 1 ? '-' : '');
    const end = w.match(/[!?.,…]+$/); return s + (end ? end[0] : '');
  }).join(' ');
}

const MOODS = {
  default: [500, 1900, 1], desperate: [900, 2800, 1.5], anxious: [1000, 2600, 1.6], alert: [900, 2400, 1.4], sleep: [180, 500, 0.5], sleepy: [200, 600, 0.55],
  tired: [200, 700, 0.6], happy: [700, 2400, 1.2], celebrate: [800, 2800, 1.4], dance: [600, 2200, 1.3], love: [600, 1800, 0.9], sad: [250, 800, 0.6], judgy: [300, 1100, 0.8],
};
// returns duration in ms
export function speak(text, mood, volume = 0.35) {
  try {
    ac = ac || new AudioContext();
    if (ac.state === 'suspended') ac.resume();
    const [lo, hi, tempo] = MOODS[mood] || MOODS.default;
    const r = rng(hash(text + mood)), n = Math.max(3, Math.min(16, Math.round(text.split(/\s+/).length * 1.4)));
    const out = ac.createGain(); out.gain.value = volume * 0.5; out.connect(ac.destination);
    let t = ac.currentTime + 0.03;
    const t0 = t;
    for (let i = 0; i < n; i++) {
      const dur = (0.045 + r() * 0.11) / tempo, kind = r();
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = kind < 0.45 ? 'sine' : kind < 0.75 ? 'square' : 'triangle';
      const f1 = lo + r() * (hi - lo), f2 = lo + r() * (hi - lo);
      o.frequency.setValueAtTime(f1, t);
      if (r() < 0.65) o.frequency.exponentialRampToValueAtTime(f2, t + dur); else o.frequency.setValueAtTime(f2, t + dur / 2);
      if (mood === 'sad' || mood === 'sleep') o.frequency.exponentialRampToValueAtTime(Math.max(90, f1 * 0.5), t + dur);
      const peak = o.type === 'square' ? 0.25 : 0.6;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + 0.008); g.gain.setValueAtTime(peak, t + dur - 0.012); g.gain.linearRampToValueAtTime(0, t + dur);
      o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.01);
      t += dur + (r() < 0.2 ? 0.12 : 0.02) / tempo;
    }
    return (t - t0) * 1000 + 60;
  } catch { return 0; }
}
