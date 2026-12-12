#!/usr/bin/env node
// Connects Claude Code to Pinchy by adding async hooks + a status line forwarder to ~/.claude/settings.json.
// Safe: makes a timestamped backup, only touches entries tagged with "pinchy", `--uninstall` removes them.
const fs = require('fs'), path = require('path'), os = require('os');
const PORT = process.env.PINCHY_PORT || 47777;
const dir = path.join(os.homedir(), '.claude'), file = path.join(dir, 'settings.json');
const slScript = path.join(dir, 'pinchy-statusline.sh');
const uninstall = process.argv.includes('--uninstall');
const EVENTS = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'Notification', 'Stop', 'StopFailure', 'SubagentStop', 'SessionEnd'];
const CMD = `curl -s -m 2 -X POST -H 'Content-Type: application/json' --data-binary @- http://127.0.0.1:${PORT}/claude/hook >/dev/null 2>&1 || true # pinchy`;

let s = {};
try { s = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (fs.existsSync(file)) { console.error('settings.json is not valid JSON; not touching it.'); process.exit(1); } }
if (fs.existsSync(file)) fs.copyFileSync(file, file + '.pinchy-backup-' + Date.now());

s.hooks = s.hooks || {};
for (const ev of Object.keys(s.hooks)) {
  s.hooks[ev] = (s.hooks[ev] || []).map((g) => ({ ...g, hooks: (g.hooks || []).filter((h) => !/# pinchy$/.test(h.command || '')) })).filter((g) => g.hooks.length);
  if (!s.hooks[ev].length) delete s.hooks[ev];
}
const oursSL = s.statusLine && /pinchy-statusline/.test(s.statusLine.command || '');
if (uninstall) {
  if (oursSL) delete s.statusLine;
  try { fs.unlinkSync(slScript); } catch {}
  if (!Object.keys(s.hooks).length) delete s.hooks;
} else {
  for (const ev of EVENTS) (s.hooks[ev] = s.hooks[ev] || []).push({ hooks: [{ type: 'command', command: CMD, async: true }] });
  if (!s.statusLine || oursSL) {
    // The status line is the only local source of real subscription limits (rate_limits.five_hour / seven_day).
    fs.writeFileSync(slScript, `#!/bin/sh
# Pinchy: forwards Claude Code status (incl. subscription rate limits) to the screenmate, then prints a tiny status line.
input=$(cat)
printf '%s' "$input" | curl -s -m 1 -X POST -H 'Content-Type: application/json' --data-binary @- http://127.0.0.1:${PORT}/claude/status >/dev/null 2>&1 &
printf '%s' "$input" | /usr/bin/python3 -c '
import sys, json
try:
    d = json.load(sys.stdin)
except Exception:
    d = {}
parts = ["\\U0001F980 " + (d.get("model") or {}).get("display_name", "Claude")]
rl = d.get("rate_limits") or {}
if (rl.get("five_hour") or {}).get("used_percentage") is not None: parts.append("5h %d%%" % round(rl["five_hour"]["used_percentage"]))
if (rl.get("seven_day") or {}).get("used_percentage") is not None: parts.append("7d %d%%" % round(rl["seven_day"]["used_percentage"]))
cw = d.get("context_window") or {}
if cw.get("used_percentage") is not None: parts.append("ctx %d%%" % round(cw["used_percentage"]))
print(" \\u00b7 ".join(parts))
' 2>/dev/null || echo "🦀"
`, { mode: 0o755 });
    s.statusLine = { type: 'command', command: slScript };
  } else {
    console.log('You already have a custom statusLine; left it alone. To give Pinchy your subscription limits, add this line to your status line script:');
    console.log(`  printf '%s' "$input" | curl -s -m 1 -X POST --data-binary @- http://127.0.0.1:${PORT}/claude/status >/dev/null 2>&1 &`);
  }
}
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(file, JSON.stringify(s, null, 2) + '\n');
console.log(uninstall ? 'Pinchy hooks removed.' : 'Pinchy hooks installed in ' + file);
