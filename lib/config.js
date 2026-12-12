// Persistent user config (stored in ~/Library/Application Support/Pinchy/config.json)
const fs = require('fs');
const path = require('path');

const DEFAULTS = {
  language: 'English',          // caption language (the LLM writes captions in this language)
  captions: true,
  sounds: true,
  volume: 0.35,
  camera: true,
  microphone: true,
  llm: true,
  ollamaUrl: 'http://127.0.0.1:11434',
  ollamaModel: 'qwen2.5:1.5b',
  absentAfterSec: 45,           // no face + no input for this long => "you're gone"
  sleepAfterAbsentMin: 6,       // desperate -> gives up and sleeps
  standUpAfterMin: 50,          // continuous working before stretch invite
  standUpSnoozeMin: 15,
  distractSwitchesPerMin: 7,    // app switches per minute that count as "jumping around"
  noiseDb: -30,                 // smoothed dBFS above which it's "noisy"
  chattiness: 1.0,              // multiplies remark cooldowns (higher = quieter)
  fiveHourTokenBudget: 0,       // fallback only, used if Claude's status line can't report rate limits (0 = unknown)
  voice: true,                  // local speech recognition (Whisper tiny, on-device). Say "Pinchy, dance!"
  crawl: true,                  // sometimes climbs the walls and ceiling
  powerMode: 'auto',            // 'auto' (low power on battery) | 'full' | 'low'
  keyboardCuriosity: true,      // peeks at the keyboard when you type
  watchExternalKeyboards: false,// false = only get curious when no external keyboard is plugged in (laptop typing)
  scrollFling: true,            // scrolling up tosses Pinchy into the air
  scrollInvert: false,          // flip which scroll direction counts as "up"
  visionModel: 'qwen2.5vl:3b',  // local vision model (Ollama) used for "look at this"
  pomodoroMin: 25,              // length of a pomodoro; the clock also blinks after this long without one
  port: 47777,
};

class Config {
  constructor(dir) {
    this.file = path.join(dir, 'config.json');
    this.data = { ...DEFAULTS };
    try { Object.assign(this.data, JSON.parse(fs.readFileSync(this.file, 'utf8'))); } catch {}
    this.save();
  }
  get(k) { return this.data[k]; }
  set(k, v) { this.data[k] = v; this.save(); }
  all() { return { ...this.data }; }
  save() {
    try { fs.mkdirSync(path.dirname(this.file), { recursive: true }); fs.writeFileSync(this.file, JSON.stringify(this.data, null, 2)); } catch {}
  }
}
module.exports = { Config, DEFAULTS };
