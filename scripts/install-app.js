// Copies the built app to /Applications (or ~/Applications if that is not writable) and launches it.
const fs = require('fs'), path = require('path'), os = require('os'), { execFileSync } = require('child_process');
const dist = path.join(__dirname, '..', 'dist');
const dir = fs.readdirSync(dist).find((d) => d.startsWith('mac') && fs.existsSync(path.join(dist, d, 'Pinchy.app')));
if (!dir) { console.error('Build not found. Run: npm run dist'); process.exit(1); }
const src = path.join(dist, dir, 'Pinchy.app');
let destDir = '/Applications';
try { fs.accessSync(destDir, fs.constants.W_OK); } catch { destDir = path.join(os.homedir(), 'Applications'); fs.mkdirSync(destDir, { recursive: true }); }
const dest = path.join(destDir, 'Pinchy.app');
try { execFileSync('/usr/bin/pkill', ['-f', 'Pinchy.app/Contents/MacOS/Pinchy']); } catch {}
fs.rmSync(dest, { recursive: true, force: true });
execFileSync('/usr/bin/ditto', [src, dest]);
// Sign with a real certificate from the keychain when there is one: macOS ties camera / mic / screen-recording
// permission to the signature, and an ad-hoc signature changes on every build, which silently voids the permission.
// Override with PINCHY_SIGN_ID=<name or hash>, or PINCHY_SIGN_ID=- to force ad-hoc.
let id = process.env.PINCHY_SIGN_ID;
if (!id) {
  try { const m = execFileSync('/usr/bin/security', ['find-identity', '-v', '-p', 'codesigning']).toString().match(/^\s*\d+\) ([0-9A-F]{40}) /m); id = m && m[1]; } catch {}
}
let signed = 'ad-hoc';
if (id && id !== '-') {
  try { execFileSync('/usr/bin/codesign', ['--force', '--deep', '-s', id, dest], { stdio: 'pipe' }); signed = 'certificate ' + id.slice(0, 8) + '…'; }
  catch (e) { console.log('Signing with the keychain certificate failed, using ad-hoc instead:', String(e.stderr || e.message).trim().split('\n')[0]); }
}
if (signed === 'ad-hoc') execFileSync('/usr/bin/codesign', ['--force', '--deep', '-s', '-', dest]);
console.log('Signed:', signed, signed === 'ad-hoc' ? '(macOS will ask for camera/mic/screen permission again after each rebuild)' : '(permissions survive rebuilds)');
try { execFileSync('/usr/bin/xattr', ['-dr', 'com.apple.quarantine', dest]); } catch {}
console.log('Installed', dest);
if (!process.argv.includes('--no-open')) execFileSync('/usr/bin/open', [dest]);
