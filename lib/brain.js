// Pinchy's brain: fuses sensors (camera, mic, input idle, app switches, Claude events, usage) into a mood,
// a movement intent and the occasional remark. Pure logic, no Electron APIs, so it can be simulated.
const LINES = require('./lines');

const fmtDur = (sec) => {
  if (sec == null) return 'a while';
  sec = Math.max(0, Math.round(sec));
  const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
  return h ? `${h}h ${m}m` : `${m}m`;
};
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const fill = (t, ctx) => t.replace(/\{(\w+)\}/g, (_, k) => (ctx[k] != null ? ctx[k] : ''));

class Brain {
  constructor(cfg, out) {
    this.cfg = cfg;                 // () => config object
    this.out = out;                 // { say({kind,text,llm,priority}) }
    const now = Date.now();
    this.s = { camOk: false, micOk: false, face: false, faces: 0, yaw: 0, db: -100, music: false, bpm: 0 };
    this.sys = { idleSec: 0, switchesLastMin: 0, app: null };
    this.usage = null;
    this.lastFaceAt = 0;
    this.present = true;
    this.absentSince = 0;
    this.sleeping = false;
    this.sitStart = now;
    this.snoozeUntil = 0;
    this.standup = false;
    this.leftDuringStandup = false;
    this.noisySince = 0; this.musicSince = 0; this.quietSince = now;
    this.yawSamples = [];
    this.sessions = new Map();      // session_id -> {busy, needs, since, last, project}
    this.timed = null;              // {mood, until}
    this.cool = {};                 // kind -> next allowed time
    this.lastSayAt = 0;
    this.usageFlags = {};
    this.mood = 'idle';
    this.intent = 'home';
    this.started = now;
    this.pet = Object.assign({ fullness: 70, joy: 70, born: now, cookies: 0, lastDay: '' }, (out.loadPet && out.loadPet()) || {});
    this.petTickAt = now;
    this.listenUntil = 0;
    this.muteUntil = 0;
    this.comeUntil = 0;
    this.gestureAt = {};
  }

  // ---------- time of day ----------
  clock() {
    const d = new Date(Date.now()), h = d.getHours();
    const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    return { h, time, night: h >= 23 || h < 6, morning: h >= 5 && h < 11, day: d.toDateString() };
  }

  // ---------- tamagotchi ----------
  petDecay() {
    const now = Date.now(), min = Math.min(600, (now - this.petTickAt) / 60e3);
    if (min < 1) return;
    this.petTickAt = now;
    this.pet.fullness = Math.max(0, this.pet.fullness - min * 0.2);   // empty in ~8h
    this.pet.joy = Math.max(0, this.pet.joy - min * 0.12);
    this.out.savePet && this.out.savePet(this.pet);
  }
  joy(n) { this.pet.joy = Math.max(0, Math.min(100, this.pet.joy + n)); this.out.savePet && this.out.savePet(this.pet); }
  feed() {
    if (this.sleeping || !this.present) this.wake('feed');
    if (this.pet.fullness > 92) { this.say('full', {}, { priority: true }); return; }
    this.pet.fullness = Math.min(100, this.pet.fullness + 30); this.pet.cookies++;
    this.joy(8); this.setTimed('eat', 4500); this.say('fed', {}, { priority: true });
  }
  stroke() { this.joy(6); this.setTimed('love', 3500); this.say('petted', {}, { cooldown: 25 }); }

  // ---------- camera gestures ----------
  gesture(name) {
    const now = Date.now();
    if (now - (this.gestureAt[name] || 0) < 7000 || now - (this.gestureAt.any || 0) < 2500) return;
    this.gestureAt[name] = now; this.gestureAt.any = now;
    if (this.sleeping || !this.present) this.wake('gesture');
    this.listenUntil = now + 20e3;
    const map = { wave: ['spin', 2200, 'wave'], thumbs_up: ['happy', 4000, 'thumbs_up'], thumbs_down: ['sad', 4000, 'thumbs_down'],
      victory: ['dance', 7000, 'victory'], love: ['love', 5000, 'love'], fist: ['jump', 1500, 'fist'], clap: ['jump', 1500, 'clap'], clap2: ['spin', 2200, 'clap2'], point: ['lookup', 3500, 'point'] };
    const g = map[name]; if (!g) return;
    this.setTimed(g[0], g[1]); this.joy(5);
    if (name === 'clap2') setTimeout(() => this.setTimed('dance', 5000), 2300);
    this.say(g[2], {}, { priority: true });
  }

  // ---------- pomodoro (runs quietly in the background; the little clock button shows the minutes left)
  togglePomo() {
    const now = Date.now(), min = this.cfg().pomodoroMin || 25;
    if (this.sleeping || !this.present) this.wake('pomo');
    if (this.pomo) { this.pomo = null; this.lastPomoAt = now; this.say('pomo_cancel', {}, { priority: true }); return; }
    this.pomo = { start: now, end: now + min * 60e3, min };
    this.say('pomo_start', { min }, { priority: true });
  }

  // ---------- timers
  static parseDuration(text) {
    const W = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, 'forty five': 45, fifty: 50, sixty: 60, ninety: 90, half: 0.5 };
    const m = text.match(/(\d+(?:\.\d+)?|forty five|[a-z]+)\s*(seconds?|secs?|minutes?|mins?|hours?)\b/) || text.match(/\b(?:to|for|in)\s+(\d+|forty five|[a-z]+)\b()/);
    if (!m) return null;
    const n = isNaN(+m[1]) ? W[m[1]] : +m[1];
    if (!n) return null;
    const u = m[2] || 'seconds', mult = /^h/.test(u) ? 3600 : /^m/.test(u) ? 60 : 1;
    const sec = Math.round(n * mult);
    return sec > 0 && sec <= 6 * 3600 ? { sec, label: `${n} ${mult === 3600 ? 'hour' : mult === 60 ? 'minute' : 'second'}${n === 1 ? '' : 's'}` } : null;
  }
  startTimer(sec, label, mode = 'timer') {
    const now = Date.now(), lead = mode === 'count' ? 1200 : 0;
    this.timer = { start: now + lead, end: now + sec * 1000 + lead, mode, label, n: sec };
    this.napUntil = 0; this.timed = null;
    this.say(mode === 'count' ? 'count_set' : 'timer_set', { dur: label, n: sec }, { priority: true });
  }
  startNap(sec, label) {
    this.timer = null; this.timed = null;
    this.say('nap_set', { dur: label }, { priority: true });
    this.napUntil = Date.now() + sec * 1000 + 2500; this.napLabel = label; this.napAnnounce = true;
  }

  // ---------- voice ----------
  heard(raw) {
    const now = Date.now();
    const text = String(raw || '').toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!text || text.length < 2) return false;
    const named = /\b(pinchy|pinchie|pinchi|pinche|pinch|pincher|pinky|peachy|preachy|preach it|pinch it|pinch me|pinchy's|beachy|pingy|binchy|pitchy|punchy|finchy|peachie|hey crab|little crab|crabby|hey robot)\b/.test(text);
    if (!named && now > this.listenUntil) return false;
    this.listenUntil = now + 20e3;
    if (this.sleeping || !this.present) this.wake('voice');
    const has = (re) => re.test(text);
    const P = { priority: true };
    const dur = Brain.parseDuration(text);
    if (has(/\b(pomodoro|pomodoros|focus time|focus session|start focus)\b/)) { if (has(/\b(cancel|stop)\b/) ? this.pomo : !this.pomo) this.togglePomo(); }
    else if (has(/\b(cancel|stop|never ?mind)\b/) && this.pomo && !this.timer) this.togglePomo();
    else if (has(/\b(cancel|stop|never ?mind)\b/) && (this.timer || this.napUntil > now)) { this.timer = null; this.napUntil = 0; this.napAnnounce = false; this.say('timer_cancel', {}, P); }
    else if (this.out.look && has(/\b(remember this|memorize this|save this)\b/)) this.out.look('remember');
    else if (this.out.look && has(/\b(look at (this|that|my screen)|take a look|screenshot|what do you see|check this|see this|help me (reply|answer))\b/)) this.out.look();
    else if (dur && has(/\b(sleep|nap|rest)\b/)) this.startNap(dur.sec, dur.label);
    else if (dur && has(/\bcount\b/)) this.startTimer(dur.sec, dur.label, 'count');
    else if (dur && has(/\b(timer|time me|alarm|remind|wake me|countdown|tell me (in|when))\b/)) this.startTimer(dur.sec, dur.label, 'timer');
    else if (has(/\b(quiet|shut up|silence|be quiet|mute)\b/)) { this.say('heard_quiet', { min: 30 }, P); this.muteUntil = now + 30 * 60e3; }
    else if (has(/\b(cookie|cookies|eat|feed|food|hungry|snack)\b/)) this.feed();
    else if (has(/\b(dance|dancing|party)\b/)) { this.setTimed('dance', 9000); this.say('heard_dance', {}, P); }
    else if (has(/\b(spin|jump|trick|flip|twirl)\b/)) { this.setTimed('spin', 2200); this.say('heard_trick', {}, P); }
    else if (has(/\b(come here|come|over here)\b/)) { this.comeUntil = now + 15e3; this.say('heard_come', {}, P); }
    else if (has(/\b(go away|go home|move|shoo|out of the way)\b/)) { this.comeUntil = 0; this.fleeUntil = now + 4000; this.say('heard_home', {}, P); }
    else if (has(/\b(what time|the time)\b/)) this.say('time', { time: this.clock().time }, P);
    else if (has(/\b(usage|tokens|token|status|limit|how much)\b/)) this.out.say({ kind: 'status', text: this.statusText(), priority: true });
    else if (has(/\b(good night|goodnight|go to sleep|sleep)\b/)) { this.say('goodnight', {}, P); this.napUntil = now + 10 * 60e3; }
    else if (has(/\b(break|stretch|stood up)\b/)) this.tookBreak();
    else if (has(/\b(good boy|good job|love you|good crab|cute)\b/)) { this.setTimed('love', 4000); this.joy(8); this.say('love', {}, P); }
    else if (has(/^(hey |hi |hello |yo |ok |okay )?\w+$/) || has(/\b(hello|hi|hey|good morning)\b/) && text.split(' ').length <= 3) { this.setTimed('spin', 2200); this.say('heard_hello', {}, P); }
    else { this.setTimed('think', 6000); this.out.chat ? this.out.chat(String(raw).trim()) : this.say('heard_what', { text }, P); }
    return true;
  }

  // ---------- inputs ----------
  sensors(s) {
    Object.assign(this.s, s);
    const now = Date.now();
    if (this.s.camOk && (this.s.body || this.s.motion || this.s.hand)) this.lastFaceAt = now;   // any sign of life in the camera
    if (this.s.camOk && (this.s.face || this.s.body || this.s.hand)) this.lastPersonAt = now;
    if (this.s.camOk && this.s.face) {
      this.lastFaceAt = now;
      this.yawSamples.push({ t: now, away: Math.abs(this.s.yaw) > 0.45 });
    }
    this.yawSamples = this.yawSamples.filter((y) => y.t > now - 90e3);
  }
  system(sys) { Object.assign(this.sys, sys); }
  setUsage(u) { this.usage = u; }

  claude(ev) {
    const now = Date.now();
    const id = ev.session_id || 'default';
    const name = ev.hook_event_name;
    const project = ev.cwd ? ev.cwd.split('/').filter(Boolean).pop() : '';
    let ses = this.sessions.get(id);
    if (!ses) { ses = { busy: false, needs: false, since: 0, last: now, project, longAt: 0 }; this.sessions.set(id, ses); }
    ses.last = now; ses.project = project || ses.project;
    const short = (t, n) => String(t || '').replace(/\s+/g, ' ').slice(0, n);
    switch (name) {
      case 'SessionStart':
        if (ev.source === 'startup') this.say('claude_hello', {}, { cooldown: 600 });
        break;
      case 'UserPromptSubmit':
        ses.busy = true; ses.needs = false; ses.since = now; ses.longAt = 0;
        this.say('claude_start', { prompt: short(ev.prompt, 200), project }, { cooldown: 240, useLlm: true });
        break;
      case 'PreToolUse': case 'PostToolUse': case 'SubagentStop':
        if (!ses.busy) { ses.busy = true; ses.since = now; }
        ses.needs = false; ses.tool = ev.tool_name || ses.tool;
        break;
      case 'Notification':
        if (/permission|elicitation_dialog/.test(ev.notification_type || '') || /permission|approval/i.test(ev.message || '')) {
          ses.needs = true; this.say('claude_needs', {}, { cooldown: 20, priority: true });
        } else if (ev.notification_type === 'idle_prompt') {
          ses.busy = false; this.say('claude_needs', {}, { cooldown: 120 });
        }
        break;
      case 'Stop':
        if (ses.busy && now - ses.since > 20e3) {
          this.setTimed('celebrate', 5000);
          this.say('claude_done', { project, msg: short(ev.last_assistant_message, 160) }, { cooldown: 30, priority: true, useLlm: !!ev.last_assistant_message });
        }
        ses.busy = false; ses.needs = false;
        break;
      case 'StopFailure':
        ses.busy = false; ses.needs = false; this.say('claude_error', {}, { cooldown: 60, priority: true });
        break;
      case 'SessionEnd':
        this.sessions.delete(id);
        break;
    }
  }

  poke() {
    if (this.timed && this.timed.mood === 'alarm' && Date.now() < this.timed.until) { this.timed = null; return; }
    if (this.standup) {
      const min = this.cfg().standUpSnoozeMin;
      this.standup = false; this.snoozeUntil = Date.now() + min * 60e3;
      this.say('snooze', { min }, { priority: true });
      return;
    }
    if (this.sleeping || !this.present) { this.wake('poke'); return; }
    this.setTimed('happy', 2500);
    const st = this.statusText();
    this.out.say({ kind: 'status', text: st || pick(LINES.poke.lines), priority: true });
  }
  tookBreak() { this.sitStart = Date.now(); this.standup = false; this.snoozeUntil = 0; this.say('goodbreak', {}, { priority: true }); }

  // ---------- helpers ----------
  setTimed(mood, ms) { this.timed = { mood, until: Date.now() + ms }; }
  say(kind, ctx = {}, opt = {}) {
    const now = Date.now();
    const chat = Math.max(0.2, this.cfg().chattiness || 1);
    if (this.cool[kind] && now < this.cool[kind]) return false;
    if (!opt.priority && now - this.lastSayAt < 12e3 * chat) return false;
    this.cool[kind] = now + (opt.cooldown || 0) * 1000 * (opt.priority ? 1 : chat);
    this.lastSayAt = now;
    const def = LINES[kind];
    this.out.say({
      kind,
      text: fill(pick(def.lines), ctx),
      llm: opt.useLlm !== false && def.llm ? fill(def.llm, ctx) : null,
      preferLlm: !!opt.useLlm,
      priority: !!opt.priority,
    });
    return true;
  }
  claudeState() {
    const now = Date.now();
    let busy = false, needs = false, since = 0;
    for (const [id, s] of this.sessions) {
      if (now - s.last > 15 * 60e3) { s.busy = false; s.needs = false; }
      if (now - s.last > 6 * 3600e3) this.sessions.delete(id);
      if (s.needs) needs = true;
      if (s.busy) { busy = true; since = since ? Math.min(since, s.since) : s.since; }
    }
    return { busy, needs, since, sessions: this.sessions.size };
  }
  sitMinutes() { return this.present ? (Date.now() - this.sitStart) / 60e3 : 0; }
  statusText() {
    const u = this.usage, parts = [];
    if (u && u.pct5h != null) {
      let t = `5h Claude window ${Math.round(u.pct5h)}% used`;
      if (u.resets5h) t += `, resets in ${fmtDur(u.resets5h - Date.now() / 1000)}`;
      parts.push(t);
      if (u.pctWeek != null) parts.push(`week ${Math.round(u.pctWeek)}%`);
    } else if (u && u.tokens5h) parts.push(`${(u.tokens5h / 1000).toFixed(0)}k Claude tokens in the last 5h`);
    parts.push(`sitting for ${Math.round(this.sitMinutes())} min`);
    parts.push(`tummy ${Math.round(this.pet.fullness)}%, joy ${Math.round(this.pet.joy)}%`);
    return parts.join(' · ');
  }
  wake(how) {
    const awaySec = this.absentSince ? (Date.now() - this.absentSince) / 1000 : 0;
    const wasSleeping = this.sleeping;
    this.present = true; this.sleeping = false; this.absentSince = 0;
    if (awaySec >= 120) this.sitStart = Date.now();
    this.setTimed('happy', 5000);
    if (this.leftDuringStandup && awaySec >= 120) { this.say('goodbreak', {}, { priority: true }); this.standup = false; }
    else if (wasSleeping) this.say('wakeup', {}, { priority: true });
    else this.say('welcome', { min: Math.max(1, Math.round(awaySec / 60)) }, { priority: true, useLlm: awaySec > 180 });
    this.leftDuringStandup = false;
  }

  // ---------- main tick (call ~1/sec) ----------
  tick() {
    const now = Date.now(), c = this.cfg(), s = this.s, sys = this.sys;
    const camActive = c.camera && s.camOk;
    const absentAfter = c.absentAfterSec;
    const faceRecent = camActive && now - this.lastFaceAt < absentAfter * 1000;
    // If the camera hasn't actually seen a person for a while although you're clearly here (you're out of its view),
    // don't trust it: fall back to the patient keyboard/mouse-only rule instead of crying wolf.
    const camBlind = camActive && now - (this.lastPersonAt || 0) > 4 * 60e3;
    const inputRecent = sys.idleSec < (camActive && !camBlind ? absentAfter : Math.max(absentAfter, 150));
    const present = faceRecent || inputRecent || now - this.started < 8000;

    if (this.present && !present) {
      this.present = false; this.absentSince = now - absentAfter * 1000; this.sleeping = false;
      if (this.standup) { this.leftDuringStandup = true; this.say('gostretch', {}, { priority: true }); }
      else this.say('gone', {}, { priority: true });
    } else if (!this.present && present) {
      this.wake('sensor');
    }

    const cl = this.claudeState();
    const ck = this.clock();
    this.petDecay();
    let mood = 'idle', intent = 'home';
    if (this.pomo && now >= this.pomo.end) {
      const pm = this.pomo; this.pomo = null; this.lastPomoAt = now; this.sleeping = false; this.napUntil = 0;
      this.setTimed('alarm', 8000); this.say('pomo_done', { min: pm.min }, { priority: true });
    }
    this.pomoBlink = !this.pomo && this.present && now - (this.lastPomoAt || this.started) > (c.pomodoroMin || 25) * 60e3;
    if (this.pomoBlink && sys.idleSec < 60) this.say('pomo_nudge', { min: c.pomodoroMin || 25 }, { cooldown: (c.pomodoroMin || 25) * 60 });
    if (this.timer && now >= this.timer.end) {
      const tm = this.timer; this.timer = null; this.sleeping = false;
      this.setTimed('alarm', 8000); this.say('timer_done', { dur: tm.label }, { priority: true });
    }
    if (this.napUntil && now < this.napUntil && !(this.timed && now < this.timed.until)) return this.set('sleep', 'home');
    if (this.napUntil && now >= this.napUntil) {
      this.napUntil = 0;
      if (this.napAnnounce) { this.napAnnounce = false; this.setTimed('happy', 4000); this.say('nap_done', { dur: this.napLabel }, { priority: true }); }
    }
    if (this.timed && now < this.timed.until && this.timed.mood === 'alarm') return this.set('alarm', 'home');
    if (this.timer && !(this.timed && now < this.timed.until)) return this.set('count', 'home');

    if (!this.present) {
      const awayMin = (now - this.absentSince) / 60e3;
      if (this.leftDuringStandup) { mood = awayMin > 1 ? 'sleep' : 'happy'; }
      else if (awayMin >= (ck.night ? 1 : c.sleepAfterAbsentMin)) {
        if (!this.sleeping) { this.sleeping = true; this.say('sleep', {}, { priority: true }); }
        mood = 'sleep';
      } else {
        mood = 'desperate'; intent = 'search';
        this.say('desperate', { min: Math.max(1, Math.round(awayMin)) }, { cooldown: 40, useLlm: Math.random() < 0.5 });
      }
      if (cl.needs && mood !== 'sleep') mood = 'alert';
      return this.set(mood, intent);
    }

    // --- present ---
    if (ck.morning && this.pet.lastDay !== ck.day && now - this.started > 5000) {
      if (this.say('morning', {}, { priority: true })) { this.pet.lastDay = ck.day; this.out.savePet && this.out.savePet(this.pet); }
    } else if (!ck.morning && this.pet.lastDay !== ck.day && ck.h >= 11) this.pet.lastDay = ck.day;
    if (ck.night && sys.idleSec < 60) this.say('night', { time: ck.time }, { cooldown: 1500, useLlm: true });
    if (this.pet.fullness < 25) this.say('hungry', {}, { cooldown: 1200 });
    else if (this.pet.joy < 20) this.say('lonely', {}, { cooldown: 2400 });
    // stand-up invitation
    const sitMin = (now - this.sitStart) / 60e3;
    if (!this.standup && sitMin >= c.standUpAfterMin && now > this.snoozeUntil) this.standup = true;
    if (this.standup) this.say('standup', { min: Math.round(sitMin) }, { cooldown: 75, priority: true, useLlm: Math.random() < 0.4 });

    // sound
    const micActive = c.microphone && s.micOk;
    if (micActive && s.music) { if (!this.musicSince) this.musicSince = now; } else this.musicSince = 0;
    if (micActive && !s.music && s.db > c.noiseDb) { if (!this.noisySince) this.noisySince = now; this.quietSince = 0; }
    else { if (!this.quietSince) this.quietSince = now; if (now - this.quietSince > 4000) this.noisySince = 0; }
    const dancing = this.musicSince && now - this.musicSince > 3000;
    const anxious = this.noisySince && now - this.noisySince > 8000;
    if (dancing) this.say('music', {}, { cooldown: 600 });
    if (anxious) this.say('noisy', {}, { cooldown: 240 });

    // distraction
    if (sys.switchesLastMin >= c.distractSwitchesPerMin && sys.idleSec < 30) {
      if (this.say('jumpy', { n: sys.switchesLastMin, app: sys.app || 'something' }, { cooldown: 300, useLlm: true })) this.setTimed('judgy', 8000);
    }
    if (camActive && this.yawSamples.length > 40) {
      const away = this.yawSamples.filter((y) => y.away).length / this.yawSamples.length;
      if (away > 0.7 && this.say('lookaway', {}, { cooldown: 900 })) this.setTimed('judgy', 6000);
    }
    if (camActive && s.faces > 1) this.say('visitor', {}, { cooldown: 1800 });

    // claude
    if (cl.busy && cl.since) {
      const min = Math.floor((now - cl.since) / 60e3);
      if (min >= 10 && min % 10 === 0) this.say('claude_long', { min }, { cooldown: 540 });
    }

    // usage
    this.usageRemarks();

    const timed = this.timed && now < this.timed.until ? this.timed.mood : null;
    if (cl.needs) mood = 'alert';
    else if (this.standup) { mood = 'stretch'; intent = 'approach'; }
    else if (timed) mood = timed;
    else if (anxious) mood = 'anxious';
    else if (dancing) mood = 'dance';
    else if (cl.busy) mood = 'work';
    else if (this.usage && this.usage.pct5h >= 90) mood = 'tired';
    else if (this.pet.fullness < 25) mood = 'hungry';
    else if (ck.night) mood = 'sleepy';
    else if (sys.idleSec > 20) { mood = 'idle'; intent = 'roam'; }
    else if (!cl.busy && sys.idleSec > 6) intent = 'roam';
    if (mood === 'work') intent = 'perch';
    if (this.comeUntil && now < this.comeUntil && !this.standup) intent = 'approach';
    if (this.fleeUntil && now < this.fleeUntil) intent = 'home';
    return this.set(mood, intent);
  }

  usageRemarks() {
    const u = this.usage; if (!u) return;
    const win = u.resets5h || 'x';
    if (this.usageFlags.win !== win) this.usageFlags = { win, week: this.usageFlags.week };
    if (u.pct5h != null) {
      const ctx = { pct: Math.round(u.pct5h), left: Math.max(0, 100 - Math.round(u.pct5h)), reset: u.resets5h ? fmtDur(u.resets5h - Date.now() / 1000) : 'a while' };
      for (const th of [90, 75, 50]) {
        if (u.pct5h >= th) {
          if (!this.usageFlags[th]) { if (this.say('usage_' + th, ctx, { priority: th >= 75 })) { this.usageFlags[90] = th >= 90 || this.usageFlags[90]; this.usageFlags[75] = th >= 75 || this.usageFlags[75]; this.usageFlags[50] = true; } }
          break;
        }
      }
    }
    if (u.pctWeek != null && u.pctWeek >= 80 && this.usageFlags.week !== u.resetsWeek) {
      if (this.say('week_80', { pct: Math.round(u.pctWeek) }, {})) this.usageFlags.week = u.resetsWeek;
    }
  }

  set(mood, intent) { this.mood = mood; this.intent = intent; return { mood, intent, bpm: this.s.bpm || 0, pomo: this.pomo ? { end: this.pomo.end } : null, pomoBlink: !!this.pomoBlink, pomoMin: this.cfg().pomodoroMin || 25, timer: this.timer ? { start: this.timer.start, end: this.timer.end, mode: this.timer.mode } : null, listening: Date.now() < this.listenUntil, muted: Date.now() < this.muteUntil }; }
}
module.exports = { Brain, fmtDur };
