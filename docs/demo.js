// Browser simulation of Pinchy for the landing page.
// pet.js and voice.js are copies of the app's renderer files (npm run docs:sync); this file fakes the senses.
import { drawPet, BOX } from './pet.js';
import { speak, gibberish } from './voice.js';

const $ = (id) => document.getElementById(id);
const stage = $('stage'), pet = $('pet'), cv = $('c'), bubble = $('bubble'), tourcap = $('tourcap');
const DPR = Math.min(2, window.devicePixelRatio || 1);
cv.width = 340 * DPR; cv.height = 270 * DPR;
const ctx = cv.getContext('2d');
const off = document.createElement('canvas'); off.width = 340 * DPR; off.height = 270 * DPR;
const octx = off.getContext('2d'); octx.setTransform(DPR, 0, 0, DPR, 0, 0);
const SURF = { floor: [170, 268, 0], ceiling: [170, 2, Math.PI], left: [2, 135, Math.PI / 2], right: [338, 135, -Math.PI / 2] };
const TOP = 26;                                   // the fake menu bar
const SG = { floor: 1, right: -1, ceiling: -1, left: 1 };                  // direction of travel along each edge when going counter-clockwise
const ORDER = ['floor', 'right', 'ceiling', 'left'];
const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const rand = (a, b) => a + Math.random() * (b - a), pick = (a) => a[Math.floor(Math.random() * a.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- state
const st = { mood: 'idle', moving: false, dir: 0, surf: 'floor', fast: false, airborne: false, bpm: 0, peek: false, timer: null, listening: false };
let W = 0, H = 0, S = 1, M = 70, u = 200, air = null, goal = null, laps = false;
let moodSince = 0, timed = null, speakingUntil = 0, bubbleUntil = 0, lastChat = 0, nextWander = 2500;
let night = false, asleep = false, away = false, pomo = null, touched = false, touring = 0, alarmTimer = 0;

function measure() {
  W = stage.clientWidth; H = stage.clientHeight; S = W < 640 ? 0.62 : 1; M = 70 * S;
  pet.style.transform = `scale(${S})`;
  u = clamp(u, lo(st.surf), hi(st.surf));
}
const len = (sf) => (sf === 'floor' || sf === 'ceiling' ? W : H);
const lo = (sf) => (sf === 'left' || sf === 'right' ? TOP + M : M);
const hi = (sf) => len(sf) - M;
window.addEventListener('resize', measure);

// ---- mood
const base = () => (away ? 'desperate' : night ? (asleep ? 'sleep' : 'sleepy') : 'idle');
function setMood(m) { if (st.mood !== m) { st.mood = m; moodSince = performance.now(); } }
function timedMood(m, ms, then) { timed = { until: performance.now() + ms, then }; st.mood = null; setMood(m); }
const STILL = ['spin', 'jump', 'alarm', 'count', 'eat', 'love', 'dance', 'celebrate', 'sleep', 'lookup', 'think', 'alert', 'happy', 'stretch', 'work'];

// ---- speech
function say(text, mood = 'default') {
  $('robo').textContent = gibberish(text); $('cap').textContent = text;
  bubble.classList.add('on');
  let d = 0;
  if (touched && $('snd').checked) d = speak(text, mood, 0.3);
  const now = performance.now();
  speakingUntil = now + (d || 900); bubbleUntil = now + Math.max(2400, text.length * 60); lastChat = now;
}
function blip(text, mood, vol = 0.25) { if (touched && $('snd').checked) speak(text, mood, vol); }

// ---- movement along the screen edge
function step(way, d) {
  const sg = SG[st.surf] * way; u += sg * d;
  if ((sg > 0 && u > hi(st.surf)) || (sg < 0 && u < lo(st.surf))) {
    const n = ORDER[(ORDER.indexOf(st.surf) + way + 4) % 4];
    st.surf = n; u = SG[n] * way > 0 ? lo(n) : hi(n);
  }
}
function goTo(surf, where) {
  const hops = (ORDER.indexOf(surf) - ORDER.indexOf(st.surf) + 4) % 4;
  goal = { surf, u: where == null ? rand(lo(surf), hi(surf)) : clamp(where, lo(surf), hi(surf)), way: hops <= 2 ? 1 : -1 };
}
function anchor() {
  if (air) return [air.x, air.y];
  return st.surf === 'floor' ? [u, H] : st.surf === 'ceiling' ? [u, TOP] : st.surf === 'left' ? [0, u] : [W, u];
}

// ---- frame
let last = performance.now(), drawnAt = 0;
function frame(t) {
  requestAnimationFrame(frame);
  if (t - drawnAt < 30) return;
  const dt = Math.min(0.06, (t - last) / 1000); last = t; drawnAt = t;

  if (timed && t > timed.until) { const th = timed.then; timed = null; setMood(base()); if (th) th(); }
  else if (!timed) setMood(base());

  st.moving = false; st.dir = 0; st.fast = false;
  if (air) {
    air.vy += 2600 * dt; air.y += air.vy * dt;
    if (air.y - BOX.h * S < TOP && air.vy < 0) air.vy = Math.abs(air.vy) * 0.3;
    if (air.y >= H) {
      air.y = H;
      if (air.vy > 300) { air.vy = -air.vy * 0.48; blip('boing' + Math.random(), 'sad', 0.2); }
      else { u = air.x; air = null; }
    }
  } else if (laps) { step(1, 300 * S * dt); st.moving = true; st.dir = 1; st.fast = true; }
  else if (goal && !STILL.includes(st.mood)) {
    if (goal.surf === st.surf) {
      const d = goal.u - u;
      if (Math.abs(d) < 2) goal = null;
      else { u += Math.sign(d) * Math.min(Math.abs(d), 80 * S * dt); st.dir = Math.sign(d) * SG[st.surf]; st.moving = true; }
    } else { step(goal.way, 110 * S * dt); st.dir = goal.way; st.moving = true; }
  }
  st.airborne = !!air;

  // idle life: wander and chatter a little
  if (!touring && !timed && !air && !away && !night && !goal && !calm && t > nextWander) {
    nextWander = t + rand(4000, 8000);
    if (st.surf !== 'floor' && Math.random() < 0.5) goTo('floor'); else goTo(st.surf);
    if (t - lastChat > 14000) say(pick(['Pinchy reporting for desk duty!', 'I live here now. Hi!', 'Try the buttons down there!', 'Clap at me. I dare you.', 'Nice wallpaper. Very sunset.']));
  }
  if (bubbleUntil && t > bubbleUntil) { bubble.classList.remove('on'); bubbleUntil = 0; }

  // place the pet's "window" so its feet touch the edge it is on
  const [AX, AY] = anchor(), sf = air ? 'floor' : st.surf, [ax, ay, th] = SURF[sf];
  pet.style.left = (AX - ax * S) + 'px'; pet.style.top = (AY - ay * S) + 'px';
  if (pet.className !== 'surf-' + sf) pet.className = 'surf-' + sf;
  const bx = sf === 'floor' || sf === 'ceiling' ? (clamp(AX, 158 * S + 4, W - 158 * S - 4) - AX) / S : 0;
  pet.style.setProperty('--bx', bx + 'px');
  const c = Math.cos(th), s = Math.sin(th);
  const at = (el, lx, ly, w, h) => { el.style.left = (ax + lx * c - ly * s - w / 2) + 'px'; el.style.top = (ay + lx * s + ly * c - h / 2) + 'px'; };
  at($('look'), BOX.x + BOX.w - 4 - 170, BOX.y - 12 - 268, 26, 22);
  at($('pomo'), BOX.x + 18 - 170, BOX.y - 12 - 268, 44, 22);
  at($('hit'), 0, -BOX.h / 2 - 2, 104, 80);

  drawPet(octx, { ...st, surf: sf, moodAge: t - moodSince, speaking: t < speakingUntil, thinking: false }, t);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.clearRect(0, 0, 340, 270);
  ctx.save(); ctx.translate(ax, ay); ctx.rotate(th); ctx.translate(-170, -268); ctx.drawImage(off, 0, 0, 340, 270); ctx.restore();
}

// ---- pomodoro pill
function paintPomo() {
  const sec = pomo ? Math.max(0, Math.ceil((pomo.end - Date.now()) / 1000)) : 0;
  $('pomon').textContent = pomo ? Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0') : '25';
  $('pomo').classList.toggle('run', !!pomo);
}
setInterval(paintPomo, 500);

// ---- a little synthesised beat for "Play music"
let mac;
function beat(seconds, bpm) {
  if (!touched || !$('snd').checked) return;
  try {
    mac = mac || new AudioContext(); if (mac.state === 'suspended') mac.resume();
    const out = mac.createGain(); out.gain.value = 0.22; out.connect(mac.destination);
    const t0 = mac.currentTime + 0.05, sp = 60 / bpm, n = Math.floor(seconds / sp), notes = [110, 110, 146.8, 130.8];
    for (let i = 0; i < n * 2; i++) {
      const t = t0 + i * sp / 2;
      if (i % 2 === 0) {                                             // kick
        const o = mac.createOscillator(), g = mac.createGain(); o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.14);
        g.gain.setValueAtTime(1, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.18); o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.2);
      }
      const b = mac.createOscillator(), bg = mac.createGain(); b.type = 'square';      // bass + blip melody
      b.frequency.value = notes[Math.floor(i / 4) % 4] * (i % 4 === 3 ? 2 : 1);
      bg.gain.setValueAtTime(0.16, t); bg.gain.exponentialRampToValueAtTime(0.001, t + sp / 2 * 0.9); b.connect(bg); bg.connect(out); b.start(t); b.stop(t + sp / 2);
    }
  } catch { /* no audio: he still dances */ }
}

// ---- things the visitor (or the tour) can do
let camReset = 0;
const camtxt = (s, awayNow = false) => {
  $('camtxt').textContent = 'camera: ' + s; $('camtile').classList.toggle('away', awayNow);
  clearTimeout(camReset); if (!awayNow && s !== "you're here") camReset = setTimeout(() => { if (!away) camtxt("you're here"); }, 2200);
};
function wake() { if (night && asleep) asleep = false; }
const A = {
  clap() { wake(); camtxt('clap!'); timedMood('jump', 900); say(pick(['Eep! A clap! You startled me!', 'Whoa! What was that?', 'Clap detected. Jump executed!']), 'alert'); },
  clap2() { wake(); camtxt('clap clap!'); st.bpm = 124; timedMood('spin', 1700, () => timedMood('dance', 3600)); say(pick(['Double clap! Spin and dance!', 'Applause? For me? Watch this!']), 'happy'); },
  wave() { wake(); camtxt('you waved'); timedMood('spin', 1900); say(pick(['Hi hi hi! I see you waving!', 'A wave! Watch my trick!']), 'happy'); },
  toss() {
    if (air) { air.vy = -820; return; }
    const [AX, AY] = anchor(); goal = null;
    air = { x: clamp(AX, M, W - M), y: clamp(AY, TOP + BOX.h * S + 30, H), vy: -900 }; st.surf = 'floor';
    say(pick(['Wheeee!', 'Whoa whoa whoa!', 'I can fly! Briefly!']), 'happy');
  },
  type() {
    st.peek = true; $('editor').classList.add('typing'); say(pick(['Ooh. What are you typing?', 'Clickety clack! So many keys.']));
    clearTimeout(A.type.t); A.type.t = setTimeout(() => { st.peek = false; $('editor').classList.remove('typing'); }, 5200);
  },
  music() { wake(); st.bpm = 120; beat(7.5, 120); timedMood('dance', 7600); say(pick(['Ooh, music! This is my jam!', 'Beat detected. Initiating dance protocol!']), 'dance'); },
  away(force) {
    away = force === undefined ? !away : force; laps = away; goal = null;
    $('awaybtn').textContent = away ? 'Come back' : 'Walk away'; $('awaybtn').classList.toggle('on', away);
    if (away) { timed = null; camtxt('nobody there', true); say(pick(['Human? HUMAN?!', 'You vanished! I am not okay!', 'Wait... where did you go?']), 'desperate'); }
    else { camtxt("you're here"); timedMood('celebrate', 2600); say(pick(['THERE you are!', 'You are back! I totally was not worried!']), 'celebrate'); }
  },
  night(force) {
    night = force === undefined ? !night : force; asleep = false;
    stage.classList.toggle('night', night); $('clock').textContent = night ? 'Tue 23:48' : 'Tue 10:42';
    $('nightbtn').textContent = night ? 'Make it day' : 'Make it night'; $('nightbtn').classList.toggle('on', night);
    if (night) { say('Yaaawn. It is late. Go to bed, human.', 'sleepy'); clearTimeout(A.night.t); A.night.t = setTimeout(() => { if (night) asleep = true; }, 5000); }
    else { timedMood('happy', 1500); say('Good morning! Systems online.', 'happy'); }
  },
  count() {
    wake(); clearTimeout(alarmTimer); clearInterval(A.count.i);
    const start = Date.now() + 300, total = 5; st.timer = { start, end: start + total * 1000, mode: 'count' };
    say('Counting to five. Ready?'); timedMood('count', total * 1000 + 350, () => A.alarm());
    let n = 0; A.count.i = setInterval(() => { if (++n > total || st.mood !== 'count') return clearInterval(A.count.i); blip('tik' + n, 'happy', 0.28); }, 1000);
  },
  alarm() {
    say('FIVE! Time is up! Click me to stop!', 'alert'); timedMood('alarm', 4200, () => { st.timer = null; });
    let k = 0; const ring = () => { if (st.mood !== 'alarm' || ++k > 5) return; blip('ring ring ring ring!' + k, 'alert', 0.4); alarmTimer = setTimeout(ring, 750); }; ring();
  },
  pomo() {
    pomo = pomo ? null : { end: Date.now() + 25 * 60e3 }; paintPomo();
    if (pomo) { timedMood('happy', 1200); say('Pomodoro started. 25 minutes of focus!', 'happy'); } else say('Pomodoro cancelled.');
  },
  async look() {
    wake(); const my = ++A.look.n; $('popup').hidden = true;
    const sel = $('sel'), sr = stage.getBoundingClientRect(), mr = $('msg').getBoundingClientRect();
    say('Show me! Drag a box around it.'); timedMood('lookup', 2600);
    Object.assign(sel.style, { left: (mr.left - sr.left - 8) + 'px', top: (mr.top - sr.top - 8) + 'px', width: '0px', height: '0px' }); sel.classList.add('on');
    await sleep(350); if (my !== A.look.n) return;
    Object.assign(sel.style, { width: (mr.width + 16) + 'px', height: (mr.height + 16) + 'px' });
    await sleep(1300); if (my !== A.look.n) return;
    sel.classList.remove('on'); timedMood('think', 1500); say('Hmm. Let me think...');
    await sleep(1500); if (my !== A.look.n) return;
    $('popup').hidden = false; timedMood('happy', 1200); say('Here is what I would say!', 'happy');
  },
  cookie() { wake(); timedMood('eat', 3400, () => timedMood('love', 2400)); say('COOKIE! Nom nom nom.', 'happy'); },
  climb() { wake(); const to = st.surf === 'ceiling' ? 'floor' : 'ceiling'; goTo(to, W * rand(0.35, 0.65)); goal.way = 1; say(to === 'ceiling' ? 'Going up! The view is better there.' : 'Coming back down!'); },
  claude() {
    wake(); say('Claude is working. I am supervising.');
    timedMood('work', 4200, () => { timedMood('celebrate', 2600); say('Claude finished the task! High claw!', 'celebrate'); });
  },
  sit() { wake(); timedMood('stretch', 4200); say('You have been sitting for 50 minutes. Up! Stretch! Now!', 'alert'); },
};
A.look.n = 0;

function poke() {
  if (st.mood === 'alarm') { clearTimeout(alarmTimer); timed = null; st.timer = null; say('Okay okay, alarm off.'); return; }
  wake(); timedMood('happy', 1100); say(pick(['Hee! That tickles.', 'Yes? You clicked?', 'Boop received.']), 'happy');
}

// ---- wiring
const REPLIES = ['Yes! Friday at 7 works. See you there 🍜', "I'm in. Want me to book a table?", 'Can we make it 7:30? I will come straight from work.'];
for (const r of REPLIES) {
  const d = document.createElement('div'); d.className = 'reply'; const s = document.createElement('span'); s.textContent = r;
  const b = document.createElement('button'); b.textContent = 'Copy';
  b.addEventListener('click', () => { navigator.clipboard && navigator.clipboard.writeText(r).catch(() => {}); b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy'; }, 1400); });
  d.append(s, b); $('replies').append(d);
}
document.addEventListener('pointerdown', () => { touched = true; }, { capture: true });
document.addEventListener('keydown', () => { touched = true; }, { capture: true });
for (const b of document.querySelectorAll('[data-act]')) b.addEventListener('click', () => { stopTour(); A[b.dataset.act](); });
$('hit').addEventListener('click', () => { stopTour(); poke(); });
$('look').addEventListener('click', () => { stopTour(); A.look(); });
$('pomo').addEventListener('click', () => { stopTour(); A.pomo(); });
$('pclose').addEventListener('click', () => { $('popup').hidden = true; });
stage.addEventListener('wheel', (e) => { if (e.deltaY < -4 && !air) { A.toss(); } }, { passive: true });
$('copy').addEventListener('click', () => {
  const t = $('cmds').textContent.split('\n').map((l) => l.replace(/\s+#.*$/, '')).join('\n');
  navigator.clipboard && navigator.clipboard.writeText(t).catch(() => {}); $('copy').textContent = 'Copied'; setTimeout(() => { $('copy').textContent = 'Copy'; }, 1400);
});

// ---- guided tour
function cap(text) { tourcap.textContent = text || ''; tourcap.classList.toggle('on', !!text); }
function stopTour() { if (!touring) return; touring = 0; cap(''); $('tour').textContent = '▶ Play the tour'; }
async function tour() {
  if (touring) return stopTour();
  const my = touring = Date.now(); $('tour').textContent = '■ Stop the tour';
  const on = () => touring === my;
  const beatOf = async (text, fn, ms) => { if (!on()) return; cap(text); fn(); await sleep(ms); };
  A.night(false); A.away(false); $('popup').hidden = true; pomo = null; goTo('floor', W * 0.3);
  await beatOf('Meet Pinchy. He lives on your desktop.', () => say('Systems online. Hello, human!', 'happy'), 3200);
  await beatOf('Scroll, and he goes flying.', A.toss, 2600);
  await beatOf('He hears you clap.', A.clap, 2300);
  await beatOf('Clap twice for a show.', A.clap2, 5600);
  await beatOf('He watches you type.', A.type, 4200);
  await beatOf('He takes orders: "Pinchy, count to five."', A.count, 8200);
  if (on()) poke();
  await beatOf('He keeps you focused.', A.pomo, 2800);
  await beatOf('He can look at your screen and suggest a reply.', A.look, 7200);
  if (on()) $('popup').hidden = true;
  await beatOf('Walk away, and he panics.', () => A.away(true), 6500);
  await beatOf('Come back, and all is forgiven.', () => A.away(false), 3400);
  await beatOf('He follows your Claude Code sessions.', A.claude, 7000);
  await beatOf('He climbs the walls.', A.climb, 6500);
  await beatOf('He dances to your music.', A.music, 7800);
  await beatOf('And at night, he gets sleepy.', () => { goTo('floor', W * 0.5); A.night(true); }, 7000);
  if (on()) { A.night(false); pomo = null; cap('100% local. No account, no cloud.'); await sleep(3500); }
  if (on()) stopTour();
}
$('tour').addEventListener('click', tour);

measure(); u = W * 0.28;
requestAnimationFrame(frame);
setTimeout(() => say('Hi! Press play, or poke me.', 'happy'), 900);
window.__pinchy = { A, tour, st };       // handy for testing from the console
