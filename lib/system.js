// Watches the frontmost app (to detect "jumping around") without needing extra macOS permissions.
const { execFile } = require('child_process');

function frontApp() {
  return new Promise((resolve) => {
    execFile('/usr/bin/lsappinfo', ['front'], { timeout: 1000 }, (e, asn) => {
      if (e || !asn.trim()) return resolve(null);
      execFile('/usr/bin/lsappinfo', ['info', '-only', 'name', asn.trim()], { timeout: 1000 }, (e2, out) => {
        if (e2) return resolve(null);
        const m = out.match(/"[^"]*"="([^"]*)"/);
        resolve(m ? m[1] : null);
      });
    });
  });
}

class AppWatcher {
  constructor(ignoreNames = []) { this.current = null; this.switches = []; this.ignore = new Set(ignoreNames); }
  async poll() {
    const name = await frontApp();
    if (!name || this.ignore.has(name)) return;
    if (this.current && name !== this.current) this.switches.push(Date.now());
    this.current = name;
    const cutoff = Date.now() - 5 * 60e3;
    this.switches = this.switches.filter((t) => t > cutoff);
  }
  stats() {
    const now = Date.now();
    return {
      app: this.current,
      switchesLastMin: this.switches.filter((t) => t > now - 60e3).length,
      switchesLast5Min: this.switches.length,
    };
  }
}
module.exports = { AppWatcher };
