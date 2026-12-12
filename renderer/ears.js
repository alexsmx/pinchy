// Microphone sense: loudness, a beat/music heuristic, and speech capture for the local Whisper worker.
// Audio is analysed in memory only; nothing is recorded to disk or sent anywhere.
const SR = 16000, FPS = 31.25; // 512-sample hops at 16 kHz

export class Ears {
  constructor(onSense, onHeard, onVoiceState, onClap) { this.onClap = onClap; this.claps = []; this.recent = []; this.onSense = onSense; this.onHeard = onHeard; this.onVoiceState = onVoiceState; this.on = false; this.voice = false; this.muteUntil = 0; this.sttBusy = false; }
  selfSpeaking(ms) { this.muteUntil = performance.now() + ms + 350; }

  async start() {
    if (this.on) return; this.on = true;
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }, video: false });
      this.ac = new AudioContext({ sampleRate: SR });
      const src = this.ac.createMediaStreamSource(this.stream);
      this.an = this.ac.createAnalyser(); this.an.fftSize = 512; this.an.smoothingTimeConstant = 0;
      src.connect(this.an);
      this.proc = this.ac.createScriptProcessor(512, 1, 1);
      const sink = this.ac.createGain(); sink.gain.value = 0;
      src.connect(this.proc); this.proc.connect(sink); sink.connect(this.ac.destination);
      this.freq = new Uint8Array(this.an.frequencyBinCount); this.prev = new Float32Array(this.an.frequencyBinCount);
      this.flux = []; this.dbs = []; this.dbSmooth = -80; this.floor = -60; this.musicScore = 0; this.bpm = 0;
      this.pre = []; this.utt = null; this.frames = 0;
      this.proc.onaudioprocess = (e) => this.frame(e.inputBuffer.getChannelData(0));
      console.log('mic on');
    } catch (e) { console.log('mic failed: ' + e.message); this.on = false; this.onSense({ micOk: false }); }
  }
  stop() {
    this.on = false;
    if (this.proc) this.proc.onaudioprocess = null;
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    if (this.ac) this.ac.close();
    this.stream = this.ac = this.proc = null;
    this.onSense({ micOk: false, music: false, db: -100 });
  }

  frame(buf) {
    const now = performance.now();
    if (now < this.muteUntil) { this.utt = null; return; }   // ignore our own beeps
    let sum = 0; for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
    const db = 10 * Math.log10(sum / buf.length + 1e-10);
    this.dbSmooth += (db - this.dbSmooth) * 0.06;
    this.clap(db, now);
    this.floor = db < this.floor ? this.floor + (db - this.floor) * 0.2 : this.floor + 0.004; // slow-rising noise floor
    // spectral flux (onset strength)
    this.an.getByteFrequencyData(this.freq);
    let fl = 0; for (let i = 1; i < this.freq.length; i++) { const d = this.freq[i] - this.prev[i]; if (d > 0) fl += d; this.prev[i] = this.freq[i]; }
    this.flux.push(fl); if (this.flux.length > 256) this.flux.shift();
    this.dbs.push(db); if (this.dbs.length > 256) this.dbs.shift();
    this.frames++;
    if (this.frames % 31 === 0) this.analyse();
    if (this.voice) this.vad(buf, db, now);
  }

  // clap = a sharp, loud, very short burst: big jump over the previous frames, gone again ~100 ms later
  clap(db, now) {
    const r = this.recent; r.push(db); if (r.length > 8) r.shift();
    if (this.pending) {
      if (++this.pending.age >= 4) {
        const p = this.pending; this.pending = null;
        if (db < p.peak - 14 && this.musicScore < 0.55) {
          this.claps = this.claps.filter((t) => p.t - t < 1000); this.claps.push(p.t);
          clearTimeout(this.clapTimer);
          if (this.claps.length >= 2) { this.claps = []; this.onClap && this.onClap('clap2'); }
          else this.clapTimer = setTimeout(() => { this.claps = []; this.onClap && this.onClap('clap'); }, 750);
        }
      } else this.pending.peak = Math.max(this.pending.peak, db);
      return;
    }
    if (r.length < 6) return;
    const before = Math.max(r[r.length - 2], r[r.length - 3], r[r.length - 4]);
    if (db > -26 && db - before > 16 && now - (this.lastClapAt || 0) > 140) { this.pending = { t: now, peak: db, age: 0 }; this.lastClapAt = now; }
  }

  analyse() {
    // periodicity of onsets in the 60–180 BPM range => probably music
    const f = this.flux, n = f.length; let score = 0, bestLag = 0;
    if (n >= 200) {
      const mean = f.reduce((a, b) => a + b, 0) / n; let v = 0; for (const x of f) v += (x - mean) ** 2;
      if (v > 1) for (let lag = 10; lag <= 31; lag++) {
        let c = 0; for (let i = lag; i < n; i++) c += (f[i] - mean) * (f[i - lag] - mean);
        const r = c / v; if (r > score) { score = r; bestLag = lag; }
      }
    }
    const active = this.dbs.filter((d) => d > this.floor + 8).length / Math.max(1, this.dbs.length);
    const hit = score > 0.2 && active > 0.55 && this.dbSmooth > -58;
    this.musicScore += ((hit ? 1 : 0) - this.musicScore) * 0.3;
    const music = this.musicScore > 0.55;
    if (bestLag && hit) this.bpm = Math.round((60 * FPS) / bestLag);
    this.onSense({ micOk: true, db: this.dbSmooth, music, bpm: music ? this.bpm : 0, beat: +score.toFixed(2) });
  }

  // ---- voice activity detection -> utterance -> worker
  vad(buf, db, now) {
    const loud = db > Math.max(this.floor + 12, -48);
    if (!this.utt) {
      this.pre.push(buf.slice()); if (this.pre.length > 10) this.pre.shift();
      if (loud) { this.hot = (this.hot || 0) + 1; if (this.hot >= 3) { this.utt = { chunks: this.pre.slice(), quiet: 0, len: this.pre.length }; this.pre = []; this.hot = 0; } } else this.hot = 0;
      return;
    }
    const u = this.utt; u.chunks.push(buf.slice()); u.len++; u.quiet = loud ? 0 : u.quiet + 1;
    if (u.quiet > 22 || u.len > 190) {            // ~0.7 s of silence or ~6 s max
      this.utt = null;
      const voiced = u.len - u.quiet;
      if (voiced < 14 || this.sttBusy || this.musicScore > 0.55) return;
      const pcm = new Float32Array(u.len * 512); u.chunks.forEach((c, i) => pcm.set(c, i * 512));
      this.transcribe(pcm);
    }
  }
  enableVoice(on) {
    this.voice = on;
    if (!on) this.onVoiceState('off'); else if (this.worker && this.sttReady) this.onVoiceState('ready');
    if (on && !this.worker) {
      this.onVoiceState('loading');
      this.worker = new Worker('/stt-worker.js', { type: 'module' });
      this.worker.onmessage = (e) => {
        const m = e.data;
        if (m.type === 'ready') { this.sttReady = true; if (this.voice) this.onVoiceState('ready'); console.log('voice ready'); }
        else if (m.type === 'error') { this.onVoiceState('error'); console.log('voice error: ' + m.error); this.sttBusy = false; }
        else if (m.type === 'text') { this.sttBusy = false; const t = (m.text || '').replace(/\[[^\]]*\]|\([^)]*\)/g, '').trim(); if (t) this.onHeard(t); }
      };
      this.worker.postMessage({ type: 'load' });
    } else if (!on) this.onVoiceState('off');
    else this.onVoiceState('ready');
  }
  transcribe(pcm) { if (!this.worker) return; this.sttBusy = true; this.worker.postMessage({ type: 'audio', pcm }, [pcm.buffer]); }
}
