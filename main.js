// Pinchy — a Clawd-inspired screenmate. Main process: window, movement, tray, local server, sensors glue.
const { app, BrowserWindow, Tray, Menu, screen, ipcMain, powerMonitor, systemPreferences, session, nativeImage, shell, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFile } = require('child_process');
const { Config } = require('./lib/config');
const { createServer } = require('./lib/server');
const { AppWatcher } = require('./lib/system');
const { Usage } = require('./lib/usage');
const { Brain } = require('./lib/brain');
const llm = require('./lib/llm');

if (!app.requestSingleInstanceLock()) { app.quit(); }
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

const W = 340, H = 270;            // pet window
const PET = { cx: W / 2, w: 110, h: 90 }; // sprite box, bottom-centre of the window
let win, tray, cfg, brain, usage, watcher, bus;
let pos = { x: 0, y: 0 }, vel = { x: 0, y: 0 };
let state = { mood: 'idle', intent: 'home' };
let home = null, roamTarget = null, roamAt = 0, searchDir = 1, dragging = null, chatOpen = false;
let windows = [], llmModels = [], visModels = [], ollamaOk = false, pulling = null, sensors = {}, lastSay = null, sayBusyUntil = 0;
// crawling: the pet can walk the whole perimeter of the screen. `ps` is its position along it:
// floor (right->left), left wall (bottom->top), ceiling (left->right), right wall (top->bottom).
let surf = 'floor', ps = 0, crawlTarget = null, crawlAt = Date.now() + 25000;
const CM = 70; // keep this far from corners
let keys = { k: 999, ext: [] }, typingSince = 0, peekUntil = 0, nextPeekAt = 0, peek = false;
const petFile = () => path.join(app.getPath('userData'), 'pet.json');
const unpacked = (p) => p.replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep);

function area() { return screen.getPrimaryDisplay().workArea; }
function floorY() { const a = area(); return a.y + a.height - H; }
function clampPos() {
  if (surf !== 'floor') return;
  const a = area();
  pos.x = Math.max(a.x - 100, Math.min(a.x + a.width - W + 100, pos.x));
  pos.y = Math.max(a.y - 60, Math.min(floorY(), pos.y));
}

// ---------------------------------------------------------------- speech
async function say(m) {
  const c = cfg.all();
  if (brain && Date.now() < brain.muteUntil && !['status', 'heard_quiet'].includes(m.kind) && !m.chat) return;
  let text = m.text;
  const wantLlm = c.llm && m.llm && llmModels.length && (m.preferLlm || Math.random() < 0.35);
  if (wantLlm) {
    const t = await llm.caption(c, m.llm, { timeoutMs: 6000 });
    if (t) text = t;
  } else if (c.llm && llmModels.length && c.language.toLowerCase() !== 'english' && text) {
    const t = await llm.caption(c, `Translate this caption to ${c.language}, keep it short: "${text}"`, { timeoutMs: 6000 });
    if (t) text = t;
  }
  if (!m.priority && Date.now() < sayBusyUntil) return;
  const ms = Math.min(11000, 2600 + text.length * 65);
  sayBusyUntil = Date.now() + ms * 0.6;
  lastSay = { text, at: Date.now() };
  send('say', { text, kind: m.kind, mood: state.mood, ms, captions: c.captions, sounds: c.sounds, volume: c.volume });
}
async function chat(text) {
  const c = cfg.all();
  if (!c.llm || !llmModels.length) return say({ kind: 'nollm', text: 'My thinking module is offline. Start Ollama and I will chat!', priority: true });
  send('thinking', true);
  const u = brain.usage || {};
  const mem = loadMem().slice(0, 6).map((x) => `- (${x.at.slice(0, 10)}) ${x.text.replace(/\s+/g, ' ').slice(0, 260)}`).join('\n');
  const ctx = `Context: it is ${brain.clock().time}. ${brain.statusText()}. Claude Code is ${brain.claudeState().busy ? 'working' : 'idle'}.${mem ? '\nNotes your human asked you to remember:\n' + mem : ''}`;
  const t = await llm.caption(c, `${ctx}\nYour human says: "${text}"`, { chat: true, timeoutMs: 20000 });
  send('thinking', false);
  say({ kind: 'chat', text: t || 'Bzzt... my brain timed out. Try again?', priority: true, chat: true });
}
// ---------------------------------------------------------------- vision: look at a screen region, answer in a copyable popup
let visionWin = null, memWin = null, shot = null, visionSeq = 0;
const memFile = () => path.join(app.getPath('userData'), 'memories.json');
const loadMem = () => { try { return JSON.parse(fs.readFileSync(memFile(), 'utf8')); } catch { return []; } };
const saveMem = (m) => { try { fs.writeFileSync(memFile(), JSON.stringify(m, null, 1)); } catch {} };
const PROMPTS = {
  reply: 'This is a screenshot of a chat conversation. Read it carefully, including who said what. Write 3 different replies I could send next, in the same language as the conversation and matching its tone: one short and casual, one warm, one more detailed. Output ONLY the three replies as a numbered list (1., 2., 3.), nothing else.',
  explain: 'Explain what is shown in this screenshot clearly and concisely. If it contains text, summarise the key points. If something looks like a problem or a question, say what I should do about it.',
  remember: 'Extract the important information from this screenshot as a compact note I can look up later: what it is about, names, dates, times, numbers, amounts, addresses, links, key facts. Keep names, addresses, quotes and numbers exactly as written, in their original language (do not translate them). Plain text, at most 8 short lines, no preamble.',
};
function setShot(file) {
  let img = nativeImage.createFromPath(file);
  if (img.isEmpty()) return false;
  const sz = img.getSize(), max = 1400;
  if (Math.max(sz.width, sz.height) > max) img = img.resize(sz.width >= sz.height ? { width: max } : { height: max });
  shot = { b64: img.toJPEG(88).toString('base64'), file };
  return true;
}
function look(mode) {
  const tmp = path.join(app.getPath('temp'), `pinchy-look-${Date.now()}.png`);
  say({ kind: 'status', text: 'Show me! Drag a box around it.', priority: true });
  brain.setTimed('lookup', 4000);
  execFile('/usr/sbin/screencapture', ['-i', '-x', tmp], () => {
    if (!fs.existsSync(tmp) || !setShot(tmp)) return say({ kind: 'status', text: 'Okay, never mind!', priority: true });
    openVision(mode);
  });
}
function openVision(mode) {
  const init = async () => {
    const models = await llm.visionModels(cfg.get('ollamaUrl'));
    const model = models.includes(cfg.get('visionModel')) ? cfg.get('visionModel') : models[0] || null;
    visionWin.webContents.send('vision-init', { img: 'data:image/jpeg;base64,' + shot.b64, model, wanted: cfg.get('visionModel'), mode: mode || null,
      screenOk: process.platform !== 'darwin' || systemPreferences.getMediaAccessStatus('screen') === 'granted' });
  };
  if (visionWin && !visionWin.isDestroyed()) { init(); visionWin.show(); visionWin.focus(); return; }
  visionWin = new BrowserWindow({ width: 500, height: 640, title: 'Pinchy looked at this', alwaysOnTop: true, backgroundColor: '#FFF6EC',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true } });
  visionWin.setMenuBarVisibility(false);
  visionWin.loadURL(`http://127.0.0.1:${cfg.get('port')}/vision.html`);
  visionWin.webContents.once('did-finish-load', () => { init(); app.focus({ steal: true }); visionWin.focus(); });
}
async function visionAsk(sender, { mode, question }) {
  if (!shot) return;
  const id = ++visionSeq, c = cfg.all();
  const models = await llm.visionModels(c.ollamaUrl);
  const model = models.includes(c.visionModel) ? c.visionModel : models[0];
  const reply = (ch, d) => { if (!sender.isDestroyed()) sender.send(ch, { id, ...d }); };
  if (!model) return reply('vision-error', { error: `No vision model found in Ollama. In a terminal run:  ollama pull ${c.visionModel}` });
  const prompt = mode === 'ask' ? `${question}\n(Answer about the screenshot. Be concise and practical.)` : PROMPTS[mode];
  brain.setTimed('think', 90000);
  say({ kind: 'status', text: 'Hmm, let me look at that...', priority: true });
  let full = '';
  try {
    full = await llm.visionStream(c, model, prompt, shot.b64, (t) => reply('vision-chunk', { text: t }));
    if (id !== visionSeq) return;
    let saved = false;
    if (mode === 'remember' && full.trim()) {
      const dir = path.join(app.getPath('userData'), 'memories'); fs.mkdirSync(dir, { recursive: true });
      const keep = path.join(dir, `${Date.now()}.jpg`); fs.writeFileSync(keep, Buffer.from(shot.b64, 'base64'));
      const mem = loadMem(); mem.unshift({ id: Date.now(), at: new Date().toISOString(), text: full.trim(), img: keep }); saveMem(mem); saved = true;
    }
    reply('vision-done', { text: full, mode, saved });
    brain.setTimed('happy', 3500); brain.joy(3);
    say({ kind: 'status', text: saved ? 'Got it. I will remember that!' : 'Here is what I think. Take a look!', priority: true });
  } catch (e) {
    reply('vision-error', { error: 'The vision model did not answer: ' + (e.message || e) });
    brain.setTimed('sad', 3000);
  }
}
function openMemories() {
  if (memWin && !memWin.isDestroyed()) { memWin.show(); memWin.focus(); memWin.webContents.send('mem-data', loadMem()); return; }
  memWin = new BrowserWindow({ width: 480, height: 600, title: "Pinchy's memories", backgroundColor: '#FFF6EC', webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true } });
  memWin.setMenuBarVisibility(false);
  memWin.loadURL(`http://127.0.0.1:${cfg.get('port')}/memories.html`);
  memWin.webContents.once('did-finish-load', () => { app.focus({ steal: true }); memWin.focus(); });
}
// Low power: slower drawing, camera checked once a second, no gesture or speech models. 'auto' = only on battery.
function lowPower() { const m = global.forcePower || cfg.get('powerMode'); return m === 'low' || (m !== 'full' && powerMonitor.isOnBatteryPower()); }
function rcfg() { return { ...cfg.all(), lowPower: lowPower() }; }
// ---- optional local brain (Ollama): what is missing, and a one-click way to get it
function brainTodo() {
  if (!cfg.get('llm')) return null;
  if (!ollamaOk) return { kind: 'ollama' };
  const need = [];
  if (!llmModels.length) need.push(cfg.get('ollamaModel'));
  if (!visModels.length) need.push(cfg.get('visionModel'));
  return need.length ? { kind: 'models', need } : null;
}
async function setupBrain() {
  const todo = brainTodo();
  if (!todo) return;
  if (todo.kind === 'ollama') {
    const local = ['/Applications/Ollama.app', path.join(os.homedir(), 'Applications', 'Ollama.app')].find((p) => fs.existsSync(p));
    if (local) { shell.openPath(local); say({ kind: 'status', text: 'Waking up Ollama. Give me a minute!', priority: true }); }
    else { shell.openExternal('https://ollama.com/download'); say({ kind: 'status', text: 'Install Ollama, open it, then come back to my menu.', priority: true }); }
    return;
  }
  if (pulling) return;
  try {
    for (const model of todo.need) {
      let last = -1; pulling = model + ' 0%';
      say({ kind: 'status', text: `Downloading ${model}. This can take a while.`, priority: true });
      await llm.pull(cfg.get('ollamaUrl'), model, (pct) => {
        pulling = `${model} ${pct}%`;
        if (pct >= last + 25 && pct < 100) { last = pct; say({ kind: 'status', text: `${model}: ${pct}%`, priority: true }); }
      });
    }
    pulling = null;
    llmModels = await llm.ollamaModels(cfg.get('ollamaUrl')); visModels = await llm.visionModels(cfg.get('ollamaUrl'));
    brain.setTimed('celebrate', 3000); say({ kind: 'status', text: 'Brain installed! I feel so smart.', priority: true });
  } catch (e) { pulling = null; say({ kind: 'status', text: 'Download failed: ' + String(e.message).slice(0, 60), priority: true }); }
}
function send(ch, data) { if (win && !win.isDestroyed()) win.webContents.send(ch, data); }

// ---------------------------------------------------------------- crawling
function sPose(s) {
  const a = area(), w = a.width, h = a.height, L = 2 * (w + h);
  s = ((s % L) + L) % L;
  const cl = (v, lo, hi) => Math.max(lo + CM, Math.min(hi - CM, v));
  if (s < w) return { surf: 'floor', x: cl(a.x + w - s, a.x, a.x + w) - W / 2, y: a.y + h - H };
  if (s < w + h) return { surf: 'left', x: a.x, y: cl(a.y + h - (s - w), a.y, a.y + h) - H / 2 };
  if (s < 2 * w + h) return { surf: 'ceiling', x: cl(a.x + (s - w - h), a.x, a.x + w) - W / 2, y: a.y };
  return { surf: 'right', x: a.x + w - W, y: cl(a.y + (s - 2 * w - h), a.y, a.y + h) - H / 2 };
}
function petCentre() {
  if (surf === 'ceiling') return { x: pos.x + W / 2, y: pos.y + 45 };
  if (surf === 'left') return { x: pos.x + 45, y: pos.y + H / 2 };
  if (surf === 'right') return { x: pos.x + W - 45, y: pos.y + H / 2 };
  return { x: pos.x + W / 2, y: pos.y + H - 45 };
}
function detach() {               // let go of the wall/ceiling: keeps the pet where it is on screen, then gravity takes over
  if (surf === 'floor') { crawlTarget = null; return; }
  const c = petCentre(); surf = 'floor'; crawlTarget = null; vel.y = 0;
  pos.x = c.x - W / 2; pos.y = c.y - (H - 45); clampPos();
}
function climb(frac) {            // go for a walk around the screen edge (frac: 0..1 of the perimeter, or random)
  const a = area(), L = 2 * (a.width + a.height);
  if (surf === 'floor') ps = a.x + a.width - (pos.x + W / 2);
  crawlTarget = typeof frac === 'number' ? frac * L : ps + L * (0.25 + Math.random() * 0.5);
  crawlAt = Date.now() + 60000;
}
function crawlStep(target, speed) {
  const a = area(), w = a.width, h = a.height, L = 2 * (w + h);
  const corners = [0, w, w + h, 2 * w + h];
  const off = (v, c) => { let dc = v - c; dc = ((dc % L) + L) % L; return dc > L / 2 ? dc - L : dc; };
  // a target inside a corner's dead-zone can never be reached (the pet would hop back and forth over the corner forever)
  for (const c of corners) { const dc = off(target, c); if (Math.abs(dc) < CM) { target = c + (dc >= 0 ? CM : -CM); break; } }
  let d = (((target - ps) % L) + L) % L; if (d > L / 2) d -= L;
  const step = Math.abs(d) <= speed ? d : Math.sign(d) * speed;
  ps = (((ps + step) % L) + L) % L;
  if (step) for (const c of corners) {                        // hop over the corner dead-zones
    if (Math.abs(off(ps, c)) < CM - 0.01) { ps = (((c + Math.sign(step) * CM) % L) + L) % L; break; }
  }
  const p = sPose(ps); surf = p.surf; pos.x = p.x; pos.y = p.y;
  return step;
}

// ---------------------------------------------------------------- movement
function perchSpot() {
  // top edge of the frontmost normal window, if it has room above it and isn't basically fullscreen
  const a = area();
  const w = windows.find((x) => !/^(Pinchy|Electron)$/.test(x.app));
  if (!w || w.y - a.y < 70 || w.w > a.width * 0.92) return null;
  return { x: Math.max(a.x, Math.min(a.x + a.width - W, w.x + w.w - W - 10)), y: w.y - H + 6 };
}
function moveTick() {
  if (!win || win.isDestroyed()) return;
  const a = area(), cur = screen.getCursorScreenPoint(), fy = floorY();
  if (!home) home = { x: a.x + a.width - W - 30 };
  if (dragging) {
    pos.x = cur.x - dragging.dx; pos.y = cur.y - dragging.dy; vel = { x: 0, y: 0 };
    apply(false, 0); return;
  }
  let tx = home.x, ty = fy, speed = 3.2, fly = false;
  const intent = chatOpen || (sensors.hover && state.intent !== 'approach') ? 'stay' : state.intent;

  // ---- perimeter crawling (walls + ceiling)
  const L = 2 * (a.width + a.height), grounded = surf !== 'floor' || pos.y >= fy - 1;
  const calm = !['sleep', 'alert', 'stretch', 'spin', 'jump', 'eat', 'count', 'alarm'].includes(state.mood);
  if (process.env.PINCHY_DEBUG && Date.now() % 2000 < 34) console.log('[move]', surf, Math.round(ps), crawlTarget && Math.round(crawlTarget), state.intent, state.mood, 'grounded', grounded, 'cur', cur.x, cur.y, 'pos', Math.round(pos.x), Math.round(pos.y));
  if (intent === 'approach' || (intent === 'perch' && perchSpot())) detach();
  else if (cfg.get('crawl') && grounded && intent !== 'stay') {
    if (surf === 'floor' && (crawlTarget != null || intent === 'search')) ps = a.x + a.width - (pos.x + W / 2);
    const near = false;   // (it used to run from the cursor; removed so it is easy to catch)
    if (intent === 'search') {                       // desperate: run laps around the whole screen
      if (Math.random() < 0.004) searchDir *= -1;
      const st = crawlStep(ps + searchDir * 400, 8);
      crawlTarget = null; apply(true, -st, 8); return;
    }
    if (Date.now() > crawlAt && calm && !near) {
      crawlAt = Date.now() + (intent === 'roam' ? 20000 + Math.random() * 30000 : 90000 + Math.random() * 120000);
      const r = Math.random();
      crawlTarget = r < 0.3 ? a.x + a.width - (home.x + W / 2) : Math.random() * L;   // 30%: stroll back home
      if (surf === 'floor') ps = a.x + a.width - (pos.x + W / 2);
    }
    if (surf !== 'floor' || crawlTarget != null) {
      const sp = 2.6;
      if (crawlTarget != null && calm) {
        const st = crawlStep(crawlTarget, sp);
        if (!st) crawlTarget = null;
        apply(!!st, -st, sp); return;
      }
      if (surf !== 'floor') { apply(false, 0, 0); return; }   // hanging out up there
    }
  } else if (intent === 'stay' && surf !== 'floor') { apply(false, 0, 0); return; }

  const petC = { x: pos.x + PET.cx, y: pos.y + H - PET.h / 2 };
  const dCur = Math.hypot(cur.x - petC.x, cur.y - petC.y);

  if (intent === 'stay') { tx = pos.x; ty = pos.y; fly = true; }
  else if (intent === 'approach') {
    // hover near (not on) the cursor so it gets noticed without blocking clicks
    const side = cur.x > a.x + a.width / 2 ? -1 : 1;
    tx = cur.x + side * 170 - PET.cx; ty = cur.y - H + 40; fly = true; speed = 6;
  } else if (intent === 'search') {
    speed = 7.5;
    if (pos.x <= a.x + 10) searchDir = 1; else if (pos.x >= a.x + a.width - W - 10) searchDir = -1;
    else if (Math.random() < 0.006) searchDir *= -1;
    tx = searchDir > 0 ? a.x + a.width - W : a.x;
  } else {
    if (intent === 'perch') { const p = perchSpot(); if (p) { tx = p.x; ty = p.y; fly = true; speed = 5; } }
    if (intent === 'roam') {
      if (Date.now() > roamAt) {
        roamAt = Date.now() + 9000 + Math.random() * 16000;
        const p = Math.random() < 0.3 ? perchSpot() : null;
        roamTarget = p ? { ...p, fly: true } : (Math.random() < 0.55 ? { x: a.x + Math.random() * (a.width - W), y: fy } : null);
      }
      if (roamTarget) { tx = roamTarget.x; ty = roamTarget.y; fly = !!roamTarget.fly; speed = 2.2; }
    } else roamTarget = null;
  }
  const dx = tx - pos.x;
  const moveX = Math.abs(dx) > 2 ? Math.sign(dx) * Math.min(speed, Math.abs(dx)) : 0;
  pos.x += moveX;
  if (fly) {
    const dy = ty - pos.y; pos.y += Math.abs(dy) > 2 ? Math.sign(dy) * Math.min(speed, Math.abs(dy)) : 0; vel.y = 0;
  } else if (pos.y < fy || vel.y < 0) {
    vel.y = Math.min(vel.y + 1.4, 40); pos.y += vel.y;
    if (pos.y <= a.y - 50 && vel.y < 0) { pos.y = a.y - 50; vel.y = -vel.y * 0.35; }          // bonk on the ceiling
    if (pos.y >= fy) {
      if (vel.y > 8) { vel.y = -vel.y * 0.48; pos.y = fy - 1; send('land', true); }             // rebound
      else { vel.y = 0; pos.y = fy; }
    }
  }
  apply(Math.abs(moveX) > 0.5 || (fly && Math.abs(ty - pos.y) > 3), moveX, speed);
}
let lastSent = '';
function apply(moving, moveX, speed) {
  clampPos();
  const x = Math.round(pos.x), y = Math.round(pos.y);
  const b = win.getBounds();
  if (b.x !== x || b.y !== y) win.setBounds({ x, y, width: W, height: H });
  const airborne = surf === 'floor' && pos.y < floorY() - 2;
  const key = [state.mood, moving, Math.sign(moveX), airborne, !!dragging, state.listening, surf, peek, state.timer && state.timer.end, state.pomo && state.pomo.end, state.pomoBlink, state.pomoMin].join();
  if (key !== lastSent) {
    lastSent = key;
    send('state', { surf, peek, timer: state.timer, pomo: state.pomo, pomoBlink: state.pomoBlink, pomoMin: state.pomoMin, mood: state.mood, moving, dir: Math.sign(moveX), fast: speed > 6, airborne, dragging: !!dragging, bpm: state.bpm, listening: state.listening });
  }
}

// ---------------------------------------------------------------- tray
function buildMenu() {
  const c = cfg.all(), u = usage.snapshot(c.fiveHourTokenBudget), cl = brain.claudeState(), p = brain.pet;
  const toggle = (label, key) => ({ label, type: 'checkbox', checked: !!c[key], click: (i) => { cfg.set(key, i.checked); send('config', rcfg()); } });
  const usageLabel = u.pct5h != null
    ? `Claude 5h: ${Math.round(u.pct5h)}% used${u.pctWeek != null ? ` · week ${Math.round(u.pctWeek)}%` : ''}`
    : `Claude: ${(u.tokens5h / 1000).toFixed(0)}k tokens in last 5h (open a Claude session for %)`;
  return Menu.buildFromTemplate([
    { label: `Pinchy is ${state.mood}${brain.present ? '' : ' (you are away)'}`, enabled: false },
    { label: `Tummy ${Math.round(p.fullness)}% · Joy ${Math.round(p.joy)}% · ${p.cookies} cookies eaten`, enabled: false },
    { label: `Sitting for ${Math.round(brain.sitMinutes())} min · ${watcher.stats().switchesLastMin} app switches/min`, enabled: false },
    { label: usageLabel, enabled: false },
    { label: `Claude sessions: ${cl.sessions}${cl.busy ? ' (working)' : ''}${cl.needs ? ' (needs you!)' : ''}`, enabled: false },
    { label: `Senses: camera ${sensors.camOk ? 'on' : 'off'} · mic ${sensors.micOk ? 'on' : 'off'} · voice ${sensors.voice || 'off'} · brain ${llmModels.length ? (llmModels.includes(c.ollamaModel) ? c.ollamaModel : llmModels[0]) : 'offline'}`, enabled: false },
    ...(pulling ? [{ label: `Downloading ${pulling}…`, enabled: false }]
      : brainTodo() ? [{ label: brainTodo().kind === 'ollama' ? '⚠ Brain offline: get / start Ollama (optional)…' : `⚠ Download brain models (${brainTodo().need.join(', ')})…`, click: setupBrain }] : []),
    { type: 'separator' },
    { label: 'Look at something on screen…', click: () => look() },
    { label: "Pinchy's memories…", click: openMemories },
    { label: 'Feed a cookie 🍪', click: () => brain.feed() },
    { label: 'Do a trick', click: () => { brain.setTimed('spin', 2200); brain.say('heard_trick', {}, { priority: true }); } },
    { label: 'Go for a climb', click: () => climb() },
    { label: brain.pomo ? 'Cancel pomodoro' : `Start pomodoro (${cfg.get('pomodoroMin')} min)`, click: () => brain.togglePomo() },
    { label: 'Count to 10', click: () => brain.startTimer(10, '10 seconds', 'count') },
    { label: 'Timer…', submenu: [1, 5, 10, 25].map((m) => ({ label: `${m} min`, click: () => brain.startTimer(m * 60, `${m} minute${m > 1 ? 's' : ''}`) })) },
    { label: 'Talk to Pinchy…', click: openChat },
    { label: 'I took a break (reset sit timer)', click: () => brain.tookBreak() },
    { type: 'separator' },
    { label: `Power: ${lowPower() ? 'low' : 'full'}${c.powerMode === 'auto' ? ' (auto)' : ''}`, submenu: [['auto', 'Automatic (low on battery)'], ['full', 'Always full'], ['low', 'Always low power']].map(([v, label]) => (
      { label, type: 'radio', checked: (c.powerMode || 'auto') === v, click: () => { cfg.set('powerMode', v); send('config', rcfg()); } })) },
    toggle('Camera (presence + gestures)', 'camera'),
    toggle('Microphone (noise, music)', 'microphone'),
    toggle('Voice commands ("Pinchy, …")', 'voice'),
    toggle('Climb walls and ceiling', 'crawl'),
    toggle('Curious about typing', 'keyboardCuriosity'),
    toggle('Scroll tosses Pinchy', 'scrollFling'),
    toggle('Sounds', 'sounds'),
    toggle('Captions', 'captions'),
    toggle('Local LLM brain (Ollama)', 'llm'),
    { type: 'separator' },
    { label: 'Connect to Claude Code (install hooks)', click: () => runHooks([]) },
    { label: 'Disconnect from Claude Code', click: () => runHooks(['--uninstall']) },
    { label: 'Show what Pinchy sees (camera check)', click: () => {
      const pv = new BrowserWindow({ width: 500, height: 350, title: 'What Pinchy sees', alwaysOnTop: true, webPreferences: { contextIsolation: true } });
      pv.setMenuBarVisibility(false); pv.loadURL(`http://127.0.0.1:${cfg.get('port')}/preview.html`);
    } },
    { label: 'Open settings file', click: () => shell.openPath(cfg.file) },
    { label: 'Start at login', type: 'checkbox', checked: app.getLoginItemSettings().openAtLogin, click: (i) => app.setLoginItemSettings({ openAtLogin: i.checked }) },
    { type: 'separator' },
    { label: 'Quit Pinchy', click: () => app.quit() },
  ]);
}
function runHooks(args) {
  execFile(process.execPath, [path.join(__dirname, 'scripts', 'install-hooks.js'), ...args], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', PINCHY_PORT: String(cfg.get('port')) } },
    (e, out) => say({ kind: 'status', text: e ? 'Could not update Claude settings.' : (args.length ? 'Disconnected from Claude Code.' : 'Connected to Claude Code! New sessions will report to me.'), priority: true }));
}
function openChat() {
  chatOpen = true;
  win.setFocusable(true); win.setIgnoreMouseEvents(false); win.show(); win.focus();
  send('chat-open', true);
}
function closeChat() { chatOpen = false; win.setFocusable(false); win.setIgnoreMouseEvents(true, { forward: true }); }

// ---------------------------------------------------------------- boot
app.whenReady().then(async () => {
  if (app.dock) app.dock.hide();
  cfg = new Config(app.getPath('userData'));
  if (cfg.get('voice') === undefined) cfg.set('voice', true);
  if (cfg.get('absentAfterSec') === 25) cfg.set('absentAfterSec', 45);   // old default was too jumpy
  usage = new Usage();
  watcher = new AppWatcher(['Pinchy', 'Electron']);
  brain = new Brain(() => cfg.all(), {
    say, chat, look: (mode) => look(mode),
    loadPet: () => { try { return JSON.parse(fs.readFileSync(petFile(), 'utf8')); } catch { return null; } },
    savePet: (p) => { try { fs.writeFileSync(petFile(), JSON.stringify(p)); } catch {} },
  });

  let port = cfg.get('port');
  ({ bus } = createServer(__dirname, port));
  bus.on('hook', (ev) => brain.claude(ev));
  bus.on('status', (s) => usage.fromStatus(s));
  bus.on('debug', (d) => { if (d.power !== undefined) { global.forcePower = d.power; send('config', rcfg()); } if (d.noscroll != null) global.noScroll = d.noscroll; if (d.pomoBlink) brain.lastPomoAt = Date.now() - 26 * 60e3; if (d.vision && setShot(d.vision)) { openVision(); if (d.ask) setTimeout(() => visionAsk({ isDestroyed: () => false, send: (ch, x) => { if (ch !== 'vision-chunk') console.log('[vision]', ch, JSON.stringify(x).slice(0, 900)); if (visionWin && !visionWin.isDestroyed()) visionWin.webContents.send(ch, x); } }, { mode: d.ask, question: d.q }), 1500); } if (d.climb != null) climb(d.climb); if (d.peek) { peekUntil = Date.now() + 8000; peek = true; setTimeout(() => { peek = false; }, 8000); } });

  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === 'media'));
  session.defaultSession.setPermissionCheckHandler((_wc, perm) => perm === 'media');

  const a = area();
  pos = { x: a.x + a.width - W - 30, y: a.y + 80 };
  win = new BrowserWindow({
    x: pos.x, y: pos.y, width: W, height: H, transparent: true, frame: false, resizable: false, movable: false,
    hasShadow: false, skipTaskbar: true, focusable: false, alwaysOnTop: true, show: false, fullscreenable: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false, contextIsolation: true },
  });
  win.setAlwaysOnTop(true, 'floating');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.setIgnoreMouseEvents(true, { forward: true });
  win.loadURL(`http://127.0.0.1:${port}/`);
  win.once('ready-to-show', async () => {
    win.showInactive();
    setTimeout(() => brain.say('hello', {}, { priority: true }), 1500);
    // ask macOS for camera/mic without blocking the pet from appearing
    const c = cfg.all();
    send('config', { ...c, camera: false, microphone: false });
    if (process.platform === 'darwin') {
      try { if (c.camera) await systemPreferences.askForMediaAccess('camera'); if (c.microphone) await systemPreferences.askForMediaAccess('microphone'); } catch {}
    }
    send('config', rcfg());
  });
  win.webContents.on('console-message', (e) => { if (process.env.PINCHY_DEBUG) console.log('[renderer]', e.message); });

  tray = new Tray(nativeImage.createEmpty());
  tray.setTitle('🦀');
  tray.setToolTip('Pinchy');
  tray.on('click', () => tray.popUpContextMenu(buildMenu()));
  tray.on('right-click', () => tray.popUpContextMenu(buildMenu()));

  // renderer -> main
  ipcMain.on('sensors', (_e, s) => { sensors = { ...sensors, ...s }; brain.sensors(s); if (process.env.PINCHY_DEBUG && s.camOk) console.log('[cam]', s.body ? 'body' : '-', s.face ? 'face' : '-', s.motion ? 'motion' : '-', s.hand ? 'hand' : '-'); });
  ipcMain.on('gesture', (_e, g) => brain.gesture(g));
  ipcMain.on('heard', (_e, t) => { if (process.env.PINCHY_DEBUG) console.log('[heard]', t); brain.heard(t); });
  ipcMain.on('hover', (_e, over) => { sensors.hover = over; if (!chatOpen && !dragging) win.setIgnoreMouseEvents(!over, { forward: true }); });
  ipcMain.on('look', () => look());
  ipcMain.on('pomo', () => brain.togglePomo());
  ipcMain.on('vision-ask', (e, d) => visionAsk(e.sender, d));
  ipcMain.on('vision-new', () => look());
  ipcMain.on('copy', (_e, t) => { clipboard.writeText(String(t || '')); say({ kind: 'status', text: 'Copied!', priority: true }); });
  ipcMain.on('open-screen-settings', () => shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture'));
  ipcMain.on('mem-list', (e) => e.sender.send('mem-data', loadMem()));
  ipcMain.on('mem-delete', (e, id) => { const all = loadMem(), gone = all.find((x) => x.id === id); if (gone && gone.img) { try { fs.unlinkSync(gone.img); } catch {} } const mem = all.filter((x) => x.id !== id); saveMem(mem); e.sender.send('mem-data', mem); });
  ipcMain.on('poke', () => brain.poke());
  ipcMain.on('stroke', () => brain.stroke());
  ipcMain.on('menu', () => Menu.prototype.popup.call(buildMenu(), { window: win }));
  ipcMain.on('drag', (_e, on) => {
    if (on) { detach(); const c = screen.getCursorScreenPoint(); dragging = { dx: c.x - pos.x, dy: c.y - pos.y, moved: false, from: { ...pos } }; }
    else if (dragging) {
      const moved = Math.hypot(pos.x - dragging.from.x, pos.y - dragging.from.y) > 8;
      dragging = null;
      if (moved) { home = { x: pos.x }; brain.say('dropped', {}, { cooldown: 20 }); } else brain.poke();
    }
  });
  ipcMain.on('chat', (_e, text) => { closeChat(); if (text) { brain.listenUntil = Date.now() + 20e3; brain.heard(text); } });
  ipcMain.on('chat-open', openChat);

  // loops
  setInterval(moveTick, 33);
  setInterval(() => {
    brain.system({ idleSec: powerMonitor.getSystemIdleTime(), ...watcher.stats() });
    brain.setUsage(usage.snapshot(cfg.get('fiveHourTokenBudget')));
    const s = brain.tick();
    state = s;
  }, 1000);
  setInterval(() => watcher.poll(), 2000);
  const winlist = unpacked(path.join(__dirname, 'bin', 'winlist'));
  setInterval(() => {
    execFile(winlist, { timeout: 1500 }, (e, out) => { if (!e) { try { windows = JSON.parse(out); } catch {} } });
  }, 2500);
  // typing watcher: timing of key presses only (never the keys themselves)
  const startKeys = () => {
    const kp = require('child_process').spawn(winlist, ['keys'], { stdio: ['ignore', 'pipe', 'ignore'] });
    let buf = '';
    kp.stdout.on('data', (d) => {
      buf += d; const lines = buf.split('\n'); buf = lines.pop();
      try { keys = JSON.parse(lines[lines.length - 1]); } catch { return; }
      const now = Date.now(), c = cfg.all();
      if (keys.k < 1.0) { if (!typingSince) typingSince = now; } else if (keys.k > 2.5) typingSince = 0;
      const laptop = c.watchExternalKeyboards || !(keys.ext && keys.ext.length);
      if (c.keyboardCuriosity && laptop && typingSince && now - typingSince > 1500 && now > nextPeekAt) {
        peekUntil = now + 7000 + Math.random() * 7000; nextPeekAt = peekUntil + 40000 + Math.random() * 80000;
        if (Math.random() < 0.35) brain.say('typing', {}, { cooldown: 900 });
      }
      peek = now < peekUntil && (keys.k < 2.0 || !!process.env.PINCHY_DEBUG);
      // scroll fling: get carried up by the scroll, then fall and bounce
      const sc = -(keys.scroll || 0) * (c.scrollInvert ? -1 : 1);
      if (process.env.PINCHY_DEBUG && keys.scroll) console.log('[scroll]', keys.scroll);
      if (c.scrollFling && !global.noScroll && !dragging && !chatOpen && state.intent !== 'approach') {
        if (sc > 6) { detach(); vel.y = Math.max(-38, Math.min(vel.y, 0) - Math.min(30, 5 + sc * 0.12)); pos.y -= 2; crawlAt = Math.max(crawlAt, now + 8000); }
        else if (sc < -40 && surf !== 'floor') detach();          // a hard scroll down shakes it off the wall
      }
    });
    kp.on('exit', () => setTimeout(startKeys, 5000));
    app.on('before-quit', () => kp.kill());
  };
  startKeys();
  const slow = async () => { usage.scanLocal(); const base = cfg.get('ollamaUrl');
    if (!cfg.get('llm')) { llmModels = []; return; }
    ollamaOk = await llm.ollamaUp(base);
    llmModels = ollamaOk ? await llm.ollamaModels(base) : []; visModels = ollamaOk ? await llm.visionModels(base) : [];
    // tell a new user once that the optional brain is missing, and where to fix it
    if (!cfg.get('brainHintShown') && brainTodo()) { cfg.set('brainHintShown', true); setTimeout(() => say({ kind: 'status', text: ollamaOk ? 'My brain models are missing. Open my menu to download them!' : 'I can think and see with Ollama (optional). Check my menu!', priority: true }), 9000); }
  };
  slow(); setInterval(slow, 60e3);
  powerMonitor.on('resume', () => { brain.petTickAt = Date.now(); send('wake'); });
  powerMonitor.on('unlock-screen', () => send('wake'));
  powerMonitor.on('on-battery', () => send('config', rcfg()));
  powerMonitor.on('on-ac', () => send('config', rcfg()));
});
app.on('window-all-closed', () => { if (!win || win.isDestroyed()) app.quit(); });
