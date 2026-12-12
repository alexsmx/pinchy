#!/usr/bin/env node
// Checks everything Pinchy needs and offers to download the optional Ollama models.
//   npm run setup            check, and ask before downloading models
//   npm run setup -- --yes   download without asking      --check   only report
const fs = require('fs'), path = require('path'), os = require('os'), { execFileSync, spawnSync } = require('child_process');
const { DEFAULTS } = require('../lib/config');
const yes = process.argv.includes('--yes'), checkOnly = process.argv.includes('--check');
const ok = (m) => console.log('  ✓ ' + m), warn = (m) => console.log('  ! ' + m), bad = (m) => { console.log('  ✗ ' + m); process.exitCode = 1; };
const base = process.env.OLLAMA_HOST && /^https?:/.test(process.env.OLLAMA_HOST) ? process.env.OLLAMA_HOST : DEFAULTS.ollamaUrl;
const WANT = [[DEFAULTS.ollamaModel, 'captions and chat', '1 GB'], [DEFAULTS.visionModel, 'screenshot answers', '3.2 GB']];

(async () => {
  console.log('\nRequired');
  if (process.platform !== 'darwin') bad('Pinchy is macOS only (found ' + process.platform + ').');
  else {
    let silicon = process.arch === 'arm64';
    try { silicon = silicon || execFileSync('/usr/sbin/sysctl', ['-n', 'hw.optional.arm64'], { stdio: 'pipe' }).toString().trim() === '1'; } catch {}
    silicon ? ok('macOS on Apple Silicon') : bad('Pinchy needs an Apple Silicon Mac (M1 or newer); the build and the native helper are arm64 only.');
  }
  const major = +process.versions.node.split('.')[0];
  major >= 20 ? ok('Node ' + process.versions.node) : bad('Node 20 or newer is needed (found ' + process.versions.node + ').');
  fs.existsSync(path.join(__dirname, '..', 'node_modules', 'electron')) ? ok('dependencies installed') : bad('dependencies missing: run  npm install');
  const models = ['blaze_face_short_range.tflite', 'gesture_recognizer.task', 'pose_landmarker_lite.task'];
  const missing = models.filter((m) => !fs.existsSync(path.join(__dirname, '..', 'models', m)));
  missing.length ? bad('camera models missing (' + missing.join(', ') + '): run  node scripts/fetch-model.js') : ok('camera models (MediaPipe, 14 MB)');
  const helper = path.join(__dirname, '..', 'bin', 'winlist');
  fs.existsSync(helper) ? ok('native helper bin/winlist') : bad('bin/winlist missing: run  npm run build:native  (needs Xcode command line tools)');

  console.log('\nOptional: local brain (Ollama). Without it Pinchy uses canned lines; chat and screenshot answers are off.');
  let tags = null;
  try { tags = await (await fetch(base + '/api/tags', { signal: AbortSignal.timeout(2000) })).json(); } catch {}
  if (!tags) {
    let installed = fs.existsSync('/Applications/Ollama.app');
    try { execFileSync('/usr/bin/which', ['ollama'], { stdio: 'pipe' }); installed = true; } catch {}
    warn(installed ? 'Ollama is installed but not running. Open the Ollama app (or run: ollama serve), then run this again.'
      : 'Ollama is not installed. Get it from https://ollama.com/download (or: brew install --cask ollama), open it, then run this again.');
  } else {
    ok('Ollama is running at ' + base);
    const have = (tags.models || []).map((m) => m.name);
    const need = WANT.filter(([m]) => !have.includes(m) && !have.includes(m + ':latest'));
    WANT.filter((w) => !need.includes(w)).forEach(([m, what]) => ok(`${m} (${what})`));
    need.forEach(([m, what, size]) => warn(`${m} not downloaded (${what}, ${size})`));
    if (need.length && !checkOnly) {
      let go = yes;
      if (!go && process.stdin.isTTY) {
        const rl = require('readline').createInterface({ input: process.stdin, output: process.stdout });
        go = /^y/i.test(await new Promise((r) => rl.question(`\nDownload ${need.map((n) => n[0]).join(' + ')} now? [y/N] `, r))); rl.close();
      }
      if (go) for (const [m] of need) { const r = spawnSync('ollama', ['pull', m], { stdio: 'inherit' }); if (r.status !== 0) warn('could not pull ' + m + ' (you can also do it from Pinchy\'s menu)'); }
      else console.log('  Skipped. Later: npm run setup -- --yes, or use "Download brain models" in Pinchy\'s menu.');
    }
  }
  console.log('\nOn first run Pinchy also downloads the voice model (Whisper tiny, about 40 MB) from huggingface.co.');
  console.log(process.exitCode ? '\nFix the ✗ items above, then run this again.\n' : '\nReady. Try it with  npm start , or install the app with  npm run install-app\n');
})();
