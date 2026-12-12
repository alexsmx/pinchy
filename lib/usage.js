// Claude subscription usage.
// Primary source: rate_limits from Claude Code's status line (forwarded to us), which carries the real
// five_hour / seven_day percentages for Pro/Max plans. Fallback: sum tokens from local transcripts.
const fs = require('fs');
const path = require('path');
const os = require('os');

class Usage {
  constructor() { this.rate = null; this.rateAt = 0; this.context = null; this.local = { tokens5h: 0, outputTokens5h: 0 }; this.lastScan = 0; }

  fromStatus(s) {
    if (s.rate_limits && (s.rate_limits.five_hour || s.rate_limits.seven_day)) { this.rate = s.rate_limits; this.rateAt = Date.now(); }
    if (s.context_window) this.context = { used: s.context_window.used_percentage, model: s.model && s.model.display_name };
  }

  scanLocal() {
    if (Date.now() - this.lastScan < 60e3) return;
    this.lastScan = Date.now();
    const root = path.join(os.homedir(), '.claude', 'projects');
    const since = Date.now() - 5 * 3600e3;
    const seen = new Set();
    let total = 0, out = 0;
    let dirs = [];
    try { dirs = fs.readdirSync(root); } catch { return; }
    for (const d of dirs) {
      let files = [];
      try { files = fs.readdirSync(path.join(root, d)).filter((f) => f.endsWith('.jsonl')); } catch { continue; }
      for (const f of files) {
        const fp = path.join(root, d, f);
        try { if (fs.statSync(fp).mtimeMs < since) continue; } catch { continue; }
        let text = '';
        try { text = fs.readFileSync(fp, 'utf8'); } catch { continue; }
        for (const line of text.split('\n')) {
          if (!line.includes('"usage"')) continue;
          try {
            const j = JSON.parse(line);
            const u = j.message && j.message.usage;
            if (!u || !j.timestamp || Date.parse(j.timestamp) < since) continue;
            const key = (j.message.id || '') + (j.requestId || '');
            if (seen.has(key)) continue;
            seen.add(key);
            total += (u.input_tokens || 0) + (u.output_tokens || 0) + (u.cache_creation_input_tokens || 0);
            out += u.output_tokens || 0;
          } catch {}
        }
      }
    }
    this.local = { tokens5h: total, outputTokens5h: out };
  }

  snapshot(budget) {
    const fresh = this.rate && Date.now() - this.rateAt < 6 * 3600e3;
    const fiveH = fresh && this.rate.five_hour ? this.rate.five_hour : null;
    const week = fresh && this.rate.seven_day ? this.rate.seven_day : null;
    let pct5h = fiveH ? fiveH.used_percentage : null;
    let source = fiveH ? 'claude-statusline' : 'local-transcripts';
    if (pct5h == null && budget > 0) pct5h = Math.min(100, (this.local.tokens5h / budget) * 100);
    return {
      source,
      pct5h, resets5h: fiveH ? fiveH.resets_at : null,
      pctWeek: week ? week.used_percentage : null, resetsWeek: week ? week.resets_at : null,
      tokens5h: this.local.tokens5h, outputTokens5h: this.local.outputTokens5h,
      context: this.context,
    };
  }
}
module.exports = { Usage };
