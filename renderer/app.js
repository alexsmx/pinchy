import { drawPet, BOX } from './pet.js';
import { speak, gibberish } from './voice.js';
import { Eyes } from './eyes.js';
import { Ears } from './ears.js';

const api = window.pinchy;
const ctx = document.getElementById('c').getContext('2d');
const bubble = document.getElementById('bubble'), robo = document.getElementById('robo'), cap = document.getElementById('cap');
const chatBox = document.getElementById('chat'), chatIn = document.getElementById('chatin');

let st = { mood: 'idle', moving: false, dir: 0 }, moodSince = performance.now(), speakingUntil = 0, thinking = false, cfg = {};
let bubbleTimer;

// ---- render loop
// The pet is drawn upright into an offscreen canvas, then blitted rotated so its feet stick to whichever
// screen edge it is crawling on (floor / left wall / ceiling / right wall).
const off = document.createElement('canvas'); off.width = 340; off.height = 270;
const octx = off.getContext('2d');
const SURF = { floor: [170, 268, 0], ceiling: [170, 2, Math.PI], left: [2, 135, Math.PI / 2], right: [338, 135, -Math.PI / 2] };
let drawnAt = 0;
function frame(t) {
  requestAnimationFrame(frame);
  if (t - drawnAt < (cfg.lowPower ? 1000 / 12 : 1000 / 30) - 3) return;      // pixel art does not need 60 fps
  drawnAt = t;
  drawPet(octx, { ...st, moodAge: t - moodSince, speaking: t < speakingUntil, thinking }, t);
  const [ax, ay, th] = SURF[st.surf] || SURF.floor;
  ctx.clearRect(0, 0, 340, 270);
  ctx.save(); ctx.translate(ax, ay); ctx.rotate(th); ctx.translate(-170, -268); ctx.drawImage(off, 0, 0); ctx.restore();
}
requestAnimationFrame(frame);
// the [ ] button sits above the pet's right shoulder, whichever wall it is on
const lookBtn = document.getElementById('look');
function placeLook() {
  const [ax, ay, th] = SURF[st.surf] || SURF.floor, lx = BOX.x + BOX.w - 4 - 170, ly = BOX.y - 12 - 268, c = Math.cos(th), s = Math.sin(th);
  lookBtn.style.left = (ax + lx * c - ly * s - 13) + 'px'; lookBtn.style.top = (ay + lx * s + ly * c - 11) + 'px';
  const px = BOX.x + 18 - 170;                                   // the pomodoro clock mirrors it on the left
  pomoBtn.style.left = (ax + px * c - ly * s - 22) + 'px'; pomoBtn.style.top = (ay + px * s + ly * c - 11) + 'px';
}
const pomoBtn = document.getElementById('pomo'), pomoN = document.getElementById('pomon');
function paintPomo() {
  const left = st.pomo ? Math.max(0, st.pomo.end - Date.now()) : 0;
  const sec = Math.ceil(left / 1000);
  pomoN.textContent = st.pomo ? Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0') : (st.pomoMin || 25);
  pomoBtn.classList.toggle('run', !!st.pomo); pomoBtn.classList.toggle('blink', !st.pomo && !!st.pomoBlink);
  pomoBtn.title = st.pomo ? 'Pomodoro running. Click to cancel' : 'Start a pomodoro';
}
setInterval(paintPomo, 1000);
pomoBtn.addEventListener('mousedown', (e) => e.stopPropagation());
pomoBtn.addEventListener('click', (e) => { e.stopPropagation(); api.send('pomo'); });
pomoBtn.addEventListener('dblclick', (e) => e.stopPropagation());
placeLook();
lookBtn.addEventListener('mousedown', (e) => e.stopPropagation());
lookBtn.addEventListener('click', (e) => { e.stopPropagation(); api.send('look'); });
lookBtn.addEventListener('dblclick', (e) => e.stopPropagation());

// ---- senses
const eyes = new Eyes(document.getElementById('cam'), (s) => api.send('sensors', s), (g) => api.send('gesture', g));
const ears = new Ears((s) => api.send('sensors', s), (t) => api.send('heard', t), (v) => api.send('sensors', { voice: v }), (c) => api.send('gesture', c));
function applyConfig(c) {
  cfg = c;
  eyes.setLow(!!c.lowPower);
  c.camera ? eyes.start() : eyes.stop();
  if (c.microphone) ears.start().then(() => ears.enableVoice(!!cfg.voice && !cfg.lowPower)); else if (ears.on) ears.stop();
  if (c.microphone && ears.on) ears.enableVoice(!!c.voice && !c.lowPower);
}

// ---- main -> renderer
api.on('config', applyConfig);
api.on('wake', async () => {            // Mac woke up / lid opened / screen unlocked: the old streams are dead
  if (cfg.camera) eyes.restart('wake');
  if (cfg.microphone) { ears.stop(); await new Promise((r) => setTimeout(r, 2500)); if (cfg.microphone) { await ears.start(); ears.enableVoice(!!cfg.voice && !cfg.lowPower); } }
});
api.on('state', (s) => { if (s.mood !== st.mood) moodSince = performance.now(); st = { ...st, ...s }; document.body.className = 'surf-' + (st.surf || 'floor'); placeLook(); paintPomo(); });
api.on('land', () => { if (cfg.sounds) { const d = speak('boing' + Math.random(), 'sad', cfg.volume * 0.6); ears.selfSpeaking(d); } });
// timer sounds: a tick per second while counting, a ringing racket while the alarm is going
let lastTick = -1;
setInterval(() => {
  if (!cfg.sounds) return;
  if (st.mood === 'alarm') { const d = speak('ring ring ring ring!' + Math.random(), 'alert', cfg.volume * 1.4); ears.selfSpeaking(d); }
  else if (st.mood === 'count' && st.timer && Date.now() >= st.timer.start) {
    const n = Math.floor((Date.now() - st.timer.start) / 1000), total = (st.timer.end - st.timer.start) / 1000;
    if (n !== lastTick && (st.timer.mode === 'count' || total - n <= 10)) { lastTick = n; const d = speak('tik' + n, st.timer.mode === 'count' ? 'happy' : 'default', cfg.volume * 0.8); ears.selfSpeaking(d); }
  }
}, 250);
api.on('thinking', (v) => { thinking = v; });
api.on('say', (m) => {
  let ms = m.ms;
  if (m.sounds) { const d = speak(m.text, m.mood, m.volume); speakingUntil = performance.now() + d; ears.selfSpeaking(d); }
  robo.textContent = gibberish(m.text);
  cap.textContent = m.captions ? m.text : '';
  cap.style.display = m.captions ? '' : 'none';
  bubble.classList.add('on');
  clearTimeout(bubbleTimer); bubbleTimer = setTimeout(() => bubble.classList.remove('on'), ms);
});
api.on('chat-open', () => { chatBox.style.display = 'block'; bubble.classList.remove('on'); chatIn.value = ''; setTimeout(() => chatIn.focus(), 60); });

// ---- mouse: hover (to become clickable), poke, stroke (petting), drag, context menu
let over = false, down = null, travel = 0, travelAt = 0, lastXY = null;
const inPet = (e) => {
  const [ax, ay, th] = SURF[st.surf] || SURF.floor, dx = e.clientX - ax, dy = e.clientY - ay, c = Math.cos(-th), s = Math.sin(-th);
  const x = dx * c - dy * s + 170, y = dx * s + dy * c + 268;      // back into the upright sprite's space
  return x > BOX.x - 6 && x < BOX.x + BOX.w + 6 && y > BOX.y - 40 && y < 275;
};
window.addEventListener('mousemove', (e) => {
  const o = inPet(e) || chatBox.style.display === 'block';
  if (o !== over) { over = o; api.send('hover', o); travel = 0; }
  if (over && !down && lastXY) {
    const now = performance.now(); if (now - travelAt > 1500) travel = 0; travelAt = now;
    travel += Math.hypot(e.clientX - lastXY[0], e.clientY - lastXY[1]);
    if (travel > 320) { travel = 0; api.send('stroke'); }
  }
  lastXY = [e.clientX, e.clientY];
});
window.addEventListener('mouseleave', () => { if (over && !down) { over = false; api.send('hover', false); } });
window.addEventListener('mousedown', (e) => { if (e.button === 0 && inPet(e) && chatBox.style.display !== 'block') { down = true; api.send('drag', true); } });
window.addEventListener('mouseup', () => { if (down) { down = null; api.send('drag', false); } });
window.addEventListener('contextmenu', (e) => { e.preventDefault(); if (inPet(e)) api.send('menu'); });
window.addEventListener('dblclick', (e) => { if (inPet(e)) api.send('chat-open'); });
const closeChat = (text) => { if (chatBox.style.display !== 'block') return; chatBox.style.display = 'none'; api.send('chat', text || ''); };
chatIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') closeChat(chatIn.value.trim()); else if (e.key === 'Escape') closeChat(''); });
chatIn.addEventListener('blur', () => closeChat(''));
