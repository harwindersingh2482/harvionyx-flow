'use strict';
// Connects the updater to the app: IPC for the window, desktop notifications,
// the six-hourly check, install on quit, and the small helper that swaps the
// app once it has closed.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { createService } = require('./updater.cjs');

const SIX_HOURS = 6 * 60 * 60 * 1000;
const FIRST_RETRY = 5 * 60 * 1000;
const LEGACY_INSTALLER = /^Syllorbit-\d+\.\d+\.\d+-Setup\.exe(\.part)?$/;

// Both helpers start after the app has gone, so its files are no longer in use.
// Every path reaches them through the environment and is never part of the
// command text, so a strange folder name cannot become code.
const windows = String.raw`
$ErrorActionPreference='Stop'
try {
 $parent=Get-Process -Id ([int]$env:SY_PARENT) -ErrorAction SilentlyContinue
 if ($parent -and !$parent.WaitForExit(120000)) {throw 'Syllorbit is still running'}
 if ((Get-FileHash -LiteralPath $env:SY_FILE -Algorithm SHA256).Hash -ne $env:SY_HASH) {throw 'Verification failed'}
 $p=Start-Process -FilePath $env:SY_FILE -ArgumentList '/S' -Wait -PassThru
 if ($p.ExitCode -ne 0) {throw 'Installation failed'}
 if ($env:SY_RESTART -eq 'yes') {Start-Process -FilePath $env:SY_APP}
} catch {
 if ($env:SY_RESTART -eq 'yes' -and (Test-Path -LiteralPath $env:SY_APP)) {Start-Process -FilePath $env:SY_APP}
 Add-Type -AssemblyName PresentationFramework
 [void][System.Windows.MessageBox]::Show('Syllorbit could not finish updating, so your current version was kept. Open Settings > About in Syllorbit to try again.','Syllorbit')
 exit 1
}`;

// The new app is copied next to the old one, checked, and only then swapped in.
// If anything fails the previous app is put back and the disk image is opened so
// the update can be finished by hand. Nothing here changes Gatekeeper or
// quarantine settings, and nothing asks for an administrator password.
const mac = String.raw`
set -eu
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
n=0
while kill -0 "$SY_PARENT" 2>/dev/null; do
 n=$((n+1)); [ "$n" -lt 120 ] || exit 1; sleep 1
done
app="$SY_APP"
mount=''
stage=''
backup=''
finish(){
 status=$?
 trap - EXIT
 if [ -n "$mount" ]; then hdiutil detach "$mount" -force >/dev/null 2>&1 || true; rmdir "$mount" 2>/dev/null || true; fi
 if [ "$status" != 0 ]; then
  if [ -n "$backup" ] && [ -d "$backup" ]; then
   if [ -e "$app" ]; then rm -rf "$stage/failed.app"; mv "$app" "$stage/failed.app" || true; fi
   [ -e "$app" ] || mv "$backup" "$app" || true
  fi
  if [ -n "$stage" ] && [ ! -d "$stage/previous.app" ]; then rm -rf "$stage"; fi
  [ "$SY_RESTART" != yes ] || open "$app" || true
  open "$SY_FILE" || open -R "$SY_FILE" || true
  osascript -e 'display dialog "Syllorbit could not replace itself, so your current version was kept. To finish by hand: quit Syllorbit, drag the new Syllorbit from the window that just opened into Applications, choose Replace, then reopen it." buttons {"OK"} default button "OK" with title "Syllorbit update"' >/dev/null 2>&1 || true
 elif [ -n "$stage" ]; then rm -rf "$stage"
 fi
 exit "$status"
}
trap finish EXIT
case "$app" in /Applications/Syllorbit.app|"$HOME/Applications/Syllorbit.app") ;; *) exit 1 ;; esac
[ -d "$app" ] && [ ! -L "$app" ] || exit 1
stage=$(mktemp -d "$(dirname "$app")/.syllorbit-update.XXXXXXXX")
# Work from a private copy: it is the copy that is checked and opened, and an
# image the user already has open in Finder does not get in the way.
image="$stage/update.dmg"
cp "$SY_FILE" "$image"
[ "$(shasum -a 256 "$image" | cut -c1-64)" = "$SY_HASH" ] || exit 1
mount=$(mktemp -d "${"$"}{TMPDIR:-/tmp}/syllorbit-mount.XXXXXXXX")
hdiutil attach -readonly -nobrowse -noautoopen -mountpoint "$mount" "$image" >/dev/null
src="$mount/Syllorbit.app"
[ -d "$src" ] && [ ! -L "$src" ] || exit 1
ditto "$src" "$stage/new.app"
codesign --verify --deep --strict "$stage/new.app"
[ "$(defaults read "$stage/new.app/Contents/Info" CFBundleShortVersionString)" = "$SY_VERSION" ] || exit 1
[ "$(defaults read "$stage/new.app/Contents/Info" CFBundleIdentifier)" = "$(defaults read "$app/Contents/Info" CFBundleIdentifier)" ] || exit 1
backup="$stage/previous.app"
mv "$app" "$backup"
mv "$stage/new.app" "$app"
if [ "$SY_RESTART" = yes ]; then
 open "$app"
 n=0
 until pgrep -f "$app/Contents/MacOS/" >/dev/null 2>&1; do
  n=$((n+1)); [ "$n" -lt 20 ] || exit 1; sleep 1
 done
 SY_RESTART=no
fi
`;

/**
 * How the install helper is started. On Windows a PowerShell that Node starts detached has no console and exits
 * without running anything, and one started normally is closed together with the app. So a short-lived PowerShell
 * starts the real helper with Start-Process, which leaves it running after Syllorbit quits.
 */
function launchPlan(isMac, systemRoot = process.env.SystemRoot || 'C:\\Windows') {
  if (isMac) return { exe: '/bin/sh', args: ['-c', mac], env: {}, detached: true };
  const exe = path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const encode = script => ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')];
  const starter = "$ErrorActionPreference='Stop'; Start-Process -FilePath $env:SY_SHELL -WindowStyle Hidden -ArgumentList $env:SY_ARGS";
  return { exe, args: encode(starter), env: { SY_SHELL: exe, SY_ARGS: encode(windows).join(' ') }, detached: false };
}

function launch(item, restart, isMac, version) {
  const plan = launchPlan(isMac);
  const env = {
    ...process.env, ...plan.env, SY_PARENT: String(process.pid), SY_FILE: item.file, SY_HASH: item.record.sha256, SY_VERSION: version,
    SY_APP: isMac ? path.resolve(process.execPath, '../../..') : process.execPath, SY_RESTART: restart ? 'yes' : 'no',
  };
  return new Promise((resolve, reject) => {
    const child = spawn(plan.exe, plan.args, { env, cwd: path.dirname(item.file), detached: plan.detached, stdio: 'ignore', windowsHide: true });
    child.once('error', reject);
    if (plan.detached) { child.once('spawn', () => { child.unref(); resolve(); }); return; }
    const timer = setTimeout(() => { child.kill(); reject(new Error('The installer could not be started.')); }, 30000);
    child.once('exit', code => { clearTimeout(timer); if (code === 0) resolve(); else reject(new Error('The installer could not be started.')); });
  });
}

/** macOS can only replace an app that sits in Applications; anywhere else (a disk image, Downloads, a translocated copy) is guided. */
function macCanReplaceItself(execPath, home) {
  const bundle = path.posix.resolve(String(execPath), '../../..');
  return bundle === '/Applications/Syllorbit.app' || bundle === path.posix.join(String(home), 'Applications/Syllorbit.app');
}

function register({ ownWindow, window, show, settings, busy, quitting, log = () => {} }, deps = {}) {
  const { app, ipcMain, Notification, shell, powerMonitor } = deps.electron || require('electron');
  const platform = deps.platform || process.platform;
  const isMac = platform === 'darwin';
  if (platform === 'win32') app.setAppUserModelId('com.harvionyx.flow');
  let key = deps.key;
  if (!key) { try { key = crypto.createPublicKey(fs.readFileSync(path.join(__dirname, 'update-public.pem'))); } catch { log('update.no_key', 'warn', {}); } }
  const autoInstall = !isMac || macCanReplaceItself(deps.execPath || process.execPath, deps.home || os.homedir());
  const userData = app.getPath('userData');

  let guidedVersion = '', notified = '', timer, failures = 0, lastPoll = 0;
  let installing = false, exiting = false, shuttingDown = false;

  const changed = state => {
    try { const win = window(); if (win && !win.isDestroyed()) win.webContents.send('updates:state', state); } catch { /* The window is closing. */ }
    if (!['available', 'ready'].includes(state.stage) || settings().updateNotifications === false) return;
    const id = `${state.latest}:${state.stage}`;
    if (notified === id) return;
    notified = id;
    try {
      if (!Notification.isSupported()) return;
      const body = state.stage === 'ready'
        ? (state.autoInstall ? 'The update is downloaded and verified. Restart Syllorbit to install it.' : 'The update is downloaded and verified. Open Syllorbit to finish installing it.')
        : 'A new version is available. Open Syllorbit to download it.';
      const alert = new Notification({ title: `Syllorbit ${state.latest} is ${state.stage === 'ready' ? 'ready' : 'available'}`, body });
      alert.on('click', show);
      alert.show();
    } catch { /* The in-app banner still shows the update. */ }
  };

  const service = createService({
    folder: path.join(userData, 'verified-updates'), current: app.getVersion(), platform, arch: deps.arch || process.arch,
    key, fetcher: deps.fetcher, enabled: app.isPackaged && !process.env.HARVIONYX_TEST_USER_DATA, busy, settings, autoInstall, changed, log,
  });

  async function poll() {
    clearTimeout(timer);
    let delay = SIX_HOURS;
    lastPoll = Date.now();
    if (settings().checkForUpdates !== false && !installing && !exiting) {
      const state = await service.check();
      if (state.stage === 'error') delay = Math.min(SIX_HOURS, FIRST_RETRY * 2 ** Math.min(failures++, 7));
      else failures = 0;
    }
    timer = setTimeout(poll, delay);
    timer.unref();
  }

  /** Installers left behind by versions before 1.1.0, which kept them in a different folder. */
  async function removeLegacyDownloads() {
    const folder = path.join(userData, 'updates');
    try {
      for (const name of await fs.promises.readdir(folder)) if (LEGACY_INSTALLER.test(name)) await fs.promises.rm(path.join(folder, name), { force: true }).catch(() => {});
      await fs.promises.rmdir(folder).catch(() => {});
    } catch { /* Nothing was left behind. */ }
  }

  async function install(restart) {
    if (installing) throw new Error('An update is already being installed.');
    if (!autoInstall) throw new Error('Move Syllorbit into your Applications folder to let it update itself, or use the guided install.');
    installing = true;
    try {
      const item = await service.prepare();
      await (deps.launch || launch)(item, restart, isMac, item.latest);
      log('update.install_started', 'info', { version: item.latest, restart });
      exiting = true;
      quitting(true);
      app.quit();
      return true;
    } finally { installing = false; }
  }

  /** Opens the verified package so it can be installed by hand. */
  async function guide() {
    const item = await service.prepare();
    guidedVersion = item.latest;
    if (!isMac) { shell.showItemInFolder(item.file); return true; }
    const error = await shell.openPath(item.file);
    if (error) { shell.showItemInFolder(item.file); throw new Error('macOS could not open the disk image. It is selected in Finder; open it from there.'); }
    return true;
  }

  async function reveal() {
    const item = await service.prepare();
    shell.showItemInFolder(item.file);
    return true;
  }

  const channels = { status: () => service.status(), check: () => service.check(), download: () => service.check(true), install: () => install(true), guide, reveal };
  for (const [channel, handler] of Object.entries(channels)) {
    ipcMain.handle(`updates:${channel}`, event => {
      if (!ownWindow(event)) throw new Error('Invalid update request');
      if ((installing || exiting) && channel !== 'status') throw new Error('An update is in progress.');
      return handler();
    });
  }

  const watchPower = () => {
    try {
      // Shutting down or logging out must never be held up by an install.
      powerMonitor?.on('shutdown', () => { shuttingDown = true; });
      powerMonitor?.on('resume', () => { if (lastPoll && Date.now() - lastPoll > SIX_HOURS) void poll(); });
    } catch { /* Power events are optional. */ }
  };
  if (typeof app.isReady !== 'function' || app.isReady()) watchPower(); else app.once('ready', watchPower);

  app.on('before-quit', event => {
    if (exiting) return;
    if (installing) { event.preventDefault(); return; }
    const state = service.status();
    const installNow = autoInstall && !shuttingDown && state.ready && guidedVersion !== state.latest && settings().installOnExit !== false && !busy();
    if (!installNow) { quitting(true); return; }
    event.preventDefault();
    quitting(false);
    void install(false).catch(error => {
      log('update.install_on_quit_failed', 'warn', { message: String(error?.message || error).slice(0, 200) });
      if (busy()) { show(); return; }
      exiting = true;
      quitting(true);
      app.quit();
    });
  });
  app.on('will-quit', () => clearTimeout(timer));

  return () => {
    void removeLegacyDownloads();
    void service.restore().finally(() => { timer = setTimeout(poll, 4000); timer.unref(); });
  };
}

module.exports = { launchPlan, register, windows, mac, macCanReplaceItself };
