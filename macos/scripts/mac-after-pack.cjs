// Runs after electron-builder assembles "Harvionyx Flow.app" and before the DMG
// is made. Apple Silicon refuses to start an app with no signature at all, so
// the whole bundle gets a free "ad hoc" signature.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') return;
  const app = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  const resources = path.join(app, 'Contents', 'Resources');
  for (const file of [path.join(resources, 'HarvionyxKeyHelper'), path.join(resources, 'whisper', 'HarvionyxWhisperWorker')]) {
    if (!fs.existsSync(file)) throw new Error(`Missing from the app: ${file}`);
    fs.chmodSync(file, 0o755);
  }
  execFileSync('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
  execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' });
  console.log(`Ad hoc signed ${app}`);
};
