// Run with: node --test tests/updater.node.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { filename, proof, validate, download, verifyFile, createService } = require('../electron/updater.cjs');

const keys = crypto.generateKeyPairSync('ed25519');
const data = Buffer.from('installer');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const name = filename('2.0.0', 'win32', 'x64');
const signed = proof(name, data.length, sha(data), keys.privateKey);

async function tempFolder(t, prefix = 'updates-') {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rm(folder, { recursive: true, force: true }));
  return folder;
}
const rangeStart = options => { const match = /^bytes=(\d+)-$/.exec(options?.headers?.Range || ''); return match ? Number(match[1]) : 0; };
/** A release feed that serves `bytes` and honours Range requests like GitHub does. */
function feed({ tag = 'v2.0.0', record = signed, bytes = data, release = {}, onDownload = () => {} } = {}) {
  return async (url, options) => {
    if (url.endsWith('/releases/latest')) return Response.json({ tag_name: tag, ...release });
    if (url.endsWith('.json')) return Response.json(record);
    const start = rangeStart(options);
    onDownload(start, url);
    if (start) return new Response(bytes.subarray(start), { status: 206, headers: { 'Content-Range': `bytes ${start}-${bytes.length - 1}/${bytes.length}` } });
    return new Response(bytes);
  };
}
const base = { current: '1.0.2', platform: 'win32', arch: 'x64', key: keys.publicKey, enabled: true, busy: () => false, settings: () => ({}) };

test('platform selection and strict filenames', () => {
  assert.equal(name, 'Syllorbit-2.0.0-x64-Setup.exe');
  for (const arch of ['arm64', 'x64']) assert.equal(filename('2.0.0', 'darwin', arch), `Syllorbit-2.0.0-mac-${arch}.dmg`);
  for (const version of ['../evil', '2.0', '2.0.0-beta', '02.0.0', '2.0.0/..', '']) assert.throws(() => filename(version, 'win32', 'x64'));
  assert.throws(() => filename('2.0.0', 'darwin', 'other'));
  assert.throws(() => filename('2.0.0', 'win32', 'arm64'));
  assert.throws(() => filename('2.0.0', 'linux', 'x64'));
});

test('a signature binds publisher, version, architecture, size and digest', () => {
  validate(signed, name, keys.publicKey);
  for (const patch of [{ name: 'other' }, { size: 99 }, { sha256: '0'.repeat(64) }, { signature: '' }, { signature: 7 }, { sha256: signed.sha256.toUpperCase() }]) {
    assert.throws(() => validate({ ...signed, ...patch }, name, keys.publicKey));
  }
  assert.throws(() => validate(signed, name, crypto.generateKeyPairSync('ed25519').publicKey));
  assert.throws(() => validate(signed, filename('2.0.1', 'win32', 'x64'), keys.publicKey), 'a signed older package cannot be offered as a newer version');
  assert.throws(() => validate(signed, filename('2.0.0', 'darwin', 'x64'), keys.publicKey));
  assert.throws(() => validate(null, name, keys.publicKey));
  assert.throws(() => validate(signed, name, crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey));
});

test('download verifies, rejects tampering and removes bad files', async t => {
  const folder = await tempFolder(t);
  const file = path.join(folder, name);
  for (const bytes of ['installer!', 'xxxxxxxxx']) {
    await assert.rejects(download({ file, url: 'https://example.test/file', record: signed, fetcher: async () => new Response(bytes) }));
    assert.deepEqual(await fs.readdir(folder), [], 'an oversized or altered download leaves nothing behind');
  }
  await assert.rejects(download({ file, url: 'https://example.test/file', record: signed, fetcher: async () => new Response('gone', { status: 404 }) }));
  const seen = [];
  await download({ file, url: 'https://example.test/file', record: signed, fetcher: async () => new Response(data), progress: value => seen.push(value) });
  await verifyFile(file, signed);
  assert.equal(seen.at(-1), 100);
  assert.deepEqual(await fs.readdir(folder), [name]);
  await fs.writeFile(file, 'xxxxxxxxx');
  await assert.rejects(verifyFile(file, signed));
});

test('an interrupted download resumes where it stopped', async t => {
  const folder = await tempFolder(t);
  const file = path.join(folder, name);
  const dropped = async () => new Response(new ReadableStream({
    start(controller) { controller.enqueue(data.subarray(0, 4)); },
    pull(controller) { controller.error(new Error('connection lost')); },
  }));
  await assert.rejects(download({ file, url: 'https://example.test/file', record: signed, fetcher: dropped }));
  assert.deepEqual(await fs.readdir(folder), [`${name}.part`]);
  assert.equal((await fs.readFile(`${file}.part`)).toString(), 'inst');
  const starts = [];
  await download({ file, url: 'https://example.test/file', record: signed, fetcher: feed({ onDownload: start => starts.push(start) }) });
  assert.deepEqual(starts, [4], 'only the missing bytes are requested');
  await verifyFile(file, signed);
  assert.deepEqual(await fs.readdir(folder), [name]);
});

test('a server that ignores the range restarts the download, and a bad partial file is discarded', async t => {
  const folder = await tempFolder(t);
  const file = path.join(folder, name);
  await fs.writeFile(`${file}.part`, 'inst');
  await download({ file, url: 'https://example.test/file', record: signed, fetcher: async () => new Response(data) });
  await verifyFile(file, signed);

  await fs.rm(file);
  await fs.writeFile(`${file}.part`, 'XXXX');
  await assert.rejects(download({ file, url: 'https://example.test/file', record: signed, fetcher: feed() }), 'a wrong prefix fails verification');
  assert.deepEqual(await fs.readdir(folder), [], 'and is not kept for another resume');
  await download({ file, url: 'https://example.test/file', record: signed, fetcher: feed() });
  await verifyFile(file, signed);

  await fs.rm(file);
  await fs.writeFile(`${file}.part`, 'far too many bytes for this record');
  const starts = [];
  await download({ file, url: 'https://example.test/file', record: signed, fetcher: feed({ onDownload: start => starts.push(start) }) });
  assert.deepEqual(starts, [0]);
});

test('manual download, concurrent requests, cached verification, busy guard and retry', async t => {
  const folder = await tempFolder(t);
  let count = 0, busy = true, broken = true;
  const options = { ...base, folder, busy: () => busy, settings: () => ({ autoDownload: false }), fetcher: async url => {
    if (url.includes('/latest')) return Response.json({ tag_name: 'v2.0.0', body: 'Notes' });
    if (url.endsWith('.json')) return Response.json(signed);
    count++; return new Response(broken ? 'bad' : data);
  } };
  const service = createService(options);
  assert.equal((await service.check()).stage, 'available');
  assert.equal(count, 0, 'nothing is downloaded when automatic downloads are off');
  assert.equal(service.status().notes, 'Notes');
  await service.check(true); assert.equal(service.status().stage, 'error');
  broken = false; await Promise.all([service.check(true), service.check(true)]);
  assert.equal(count, 2); assert.equal(service.status().ready, true);
  await assert.rejects(service.prepare(), /Finish/);
  busy = false; const { file } = await service.prepare();
  const restarted = createService(options); await restarted.check(); assert.equal(restarted.status().ready, true);
  assert.equal(count, 2, 'a verified file is not downloaded again');
  await fs.writeFile(file, 'bad'); await assert.rejects(service.prepare());
  assert.equal(service.status().ready, false);
});

test('Mac automatic download, offline recovery and no downgrade', async t => {
  const folder = await tempFolder(t);
  const mac = filename('2.0.0', 'darwin', 'arm64');
  const record = proof(mac, data.length, signed.sha256, keys.privateKey);
  const urls = [];
  const options = { ...base, folder, platform: 'darwin', arch: 'arm64', fetcher: feed({ record, onDownload: (_start, url) => urls.push(url) }) };
  const service = createService(options);
  assert.equal((await service.check()).ready, true);
  assert.deepEqual(urls, [`https://github.com/harwindersingh2482/syllorbit/releases/download/v2.0.0/${mac}`]);
  assert.equal(service.status().mac, true);
  const offline = createService({ ...options, fetcher: async () => { throw new Error('offline'); } });
  await offline.restore(); assert.equal(offline.status().ready, true);
  const state = await offline.check();
  assert.equal(state.ready, true, 'a verified download stays installable while offline');
  assert.equal(state.stage, 'error');
  const newer = createService({ ...options, current: '3.0.0' });
  await newer.restore(); assert.equal(newer.status().ready, false);
  assert.equal((await newer.check()).available, false);
  const same = createService({ ...options, current: '2.0.0' });
  await same.restore(); assert.equal(same.status().ready, false, 'the running version is never offered again');
});

test('a verified download is kept by later checks without fetching anything twice', async t => {
  const folder = await tempFolder(t);
  let metadata = 0, downloads = 0;
  const good = feed({ onDownload: () => downloads++ });
  const service = createService({ ...base, folder, fetcher: async (url, options) => {
    if (url.endsWith('.json')) metadata++;
    return good(url, options);
  } });
  assert.equal((await service.check()).ready, true);
  const state = await service.check();
  assert.equal(state.stage, 'ready');
  assert.equal(state.ready, true);
  assert.deepEqual([metadata, downloads], [1, 1]);
  await service.prepare();
});

test('missing keys, drafts, prereleases, odd tags and the wrong publisher never download', async t => {
  const folder = await tempFolder(t);
  const other = crypto.generateKeyPairSync('ed25519').publicKey;
  const cases = [
    { key: null }, { release: { draft: true } }, { release: { prerelease: true } }, { key: other },
    { tag: 'v2.0.0-beta.1' }, { tag: 'v2.0.0/../../x' }, { tag: 'latest' },
    { record: { ...signed, size: signed.size + 1 } }, { enabled: false },
  ];
  for (const item of cases) {
    let downloads = 0;
    const service = createService({ ...base, folder, ...('key' in item ? { key: item.key } : {}), ...('enabled' in item ? { enabled: false } : {}),
      fetcher: feed({ tag: item.tag, release: item.release, record: item.record, onDownload: () => downloads++ }) });
    const state = await service.check();
    assert.equal(state.stage, 'error', JSON.stringify(Object.keys(item)));
    assert.equal(state.ready, false);
    assert.equal(downloads, 0);
    await assert.rejects(service.prepare());
  }
});

test('an older or equal release is never installed', async t => {
  const folder = await tempFolder(t);
  for (const current of ['2.0.0', '2.0.1', '10.0.0']) {
    let downloads = 0;
    const service = createService({ ...base, folder, current, fetcher: feed({ onDownload: () => downloads++ }) });
    const state = await service.check();
    assert.equal(state.available, false); assert.equal(state.stage, 'current'); assert.equal(downloads, 0);
    await assert.rejects(service.prepare());
  }
});

test('old packages are cleared out and unrelated files are left alone', async t => {
  const folder = await tempFolder(t);
  for (const stale of ['Syllorbit-1.9.0-x64-Setup.exe', 'Syllorbit-1.9.0-x64-Setup.exe.part', 'Syllorbit-1.8.0-mac-arm64.dmg', 'notes.txt']) await fs.writeFile(path.join(folder, stale), 'old');
  const service = createService({ ...base, folder, fetcher: feed() });
  assert.equal((await service.check()).ready, true);
  assert.deepEqual((await fs.readdir(folder)).sort(), [name, 'notes.txt', 'pending.json'].sort());
  const updated = createService({ ...base, folder, current: '2.0.0', fetcher: feed() });
  await updated.check();
  assert.deepEqual((await fs.readdir(folder)).sort(), ['notes.txt'], 'the installer is removed once that version is running');
});

test('release notes and sizes are bounded', async t => {
  const folder = await tempFolder(t);
  const service = createService({ ...base, folder, fetcher: feed({ release: { body: 'x'.repeat(50000), html_url: 'https://evil.example/releases' } }) });
  const state = await service.check();
  assert.ok(state.notes.length <= 4000);
  assert.equal(state.url, 'https://github.com/harwindersingh2482/syllorbit/releases/tag/v2.0.0', 'only this project\'s own release page is linked');
  assert.equal(state.size, data.length);
  const huge = createService({ ...base, folder, fetcher: async url => url.includes('/latest') ? new Response('{"tag_name":"v2.0.0","body":"' + 'x'.repeat(3 * 1024 * 1024) + '"}') : Response.json(signed) });
  assert.equal((await huge.check()).stage, 'error');
});

function host(t, overrides = {}) {
  const app = new EventEmitter(), handlers = {}, alerts = [], installs = [], sent = [], power = new EventEmitter();
  const state = { busy: false, shown: 0, quitting: null, prefs: {}, quits: 0 };
  Object.assign(app, { getPath: () => overrides.folder, getVersion: () => overrides.current || '1.0.0', isPackaged: true, setAppUserModelId() { throw new Error('the updater must leave the taskbar identity alone'); }, quit() { state.quits++; app.emit('before-quit', { preventDefault() {} }); app.emit('will-quit'); } });
  class Notification extends EventEmitter { static isSupported() { return true; } constructor(options) { super(); this.options = options; } show() { alerts.push(this); } }
  const shell = { opened: [], revealed: [], openPath: async file => { shell.opened.push(file); return ''; }, showItemInFolder: file => shell.revealed.push(file) };
  const electron = { app, Notification, shell, powerMonitor: power, ipcMain: { handle: (channel, fn) => { handlers[channel] = fn; } } };
  const window = { isDestroyed: () => false, webContents: { send: (channel, payload) => sent.push([channel, payload]) } };
  const start = require('../electron/update-host.cjs').register(
    { ownWindow: event => event === 1, window: () => window, show: () => { state.shown++; }, settings: () => state.prefs, busy: () => state.busy, quitting: value => { state.quitting = value; }, log: () => {} },
    { electron, key: keys.publicKey, fetcher: overrides.fetcher || feed({ record: overrides.record }), platform: overrides.platform || 'win32', arch: overrides.arch || 'x64',
      execPath: overrides.execPath, home: overrides.home, launch: async (item, restart) => { installs.push(restart); } });
  return { app, handlers, alerts, installs, sent, state, shell, power, start };
}
const settle = async (check, tries = 100) => { for (let index = 0; index < tries && !check(); index++) await new Promise(resolve => setTimeout(resolve, 10)); };

test('host restricts IPC, notifies once and respects quit preferences and busy work', async t => {
  const folder = await tempFolder(t, 'host-');
  const { app, handlers, alerts, installs, sent, state } = host(t, { folder });
  for (const channel of ['status', 'check', 'download', 'install', 'guide']) assert.throws(() => handlers[`updates:${channel}`](2), /Invalid/);
  state.prefs = { installOnExit: false };
  await handlers['updates:check'](1); await handlers['updates:check'](1);
  assert.equal(alerts.length, 1, 'one desktop notification per version');
  assert.match(alerts[0].options.body, /ready|downloaded/i);
  alerts[0].emit('click'); assert.equal(state.shown, 1);
  assert.ok(sent.some(([channel, info]) => channel === 'updates:state' && info.stage === 'downloading'), 'download progress reaches the window');
  assert.equal(sent.at(-1)[1].ready, true);
  let prevented = false;
  const quit = () => app.emit('before-quit', { preventDefault: () => { prevented = true; } });
  quit(); assert.equal(prevented, false); assert.equal(installs.length, 0); assert.equal(state.quitting, true);
  state.prefs = { installOnExit: true }; state.busy = true;
  await assert.rejects(handlers['updates:install'](1), /Finish/);
  quit(); assert.equal(prevented, false, 'quitting during a recording never starts an install');
  state.busy = false; quit(); assert.equal(prevented, true);
  await settle(() => installs.length);
  assert.deepEqual(installs, [false], 'install on quit does not reopen the app');
  assert.equal(state.quitting, true);
});

test('notifications can be turned off and restart installs relaunch the app', async t => {
  const folder = await tempFolder(t, 'host-');
  const { handlers, alerts, installs, state } = host(t, { folder });
  state.prefs = { updateNotifications: false };
  await handlers['updates:check'](1);
  assert.equal(alerts.length, 0);
  assert.equal(await handlers['updates:install'](1), true);
  assert.deepEqual(installs, [true]);
  assert.equal(state.quits, 1);
  await assert.rejects(async () => handlers['updates:check'](1), /in progress/i);
});

test('a Mac outside Applications is guided instead of replaced', async t => {
  const folder = await tempFolder(t, 'host-');
  const record = proof(filename('2.0.0', 'darwin', 'arm64'), data.length, sha(data), keys.privateKey);
  const options = { folder, platform: 'darwin', arch: 'arm64', record, home: '/Users/sam' };
  const translocated = host(t, { ...options, execPath: '/private/var/folders/x/AppTranslocation/1/d/Syllorbit.app/Contents/MacOS/Syllorbit' });
  const state = await translocated.handlers['updates:check'](1);
  assert.equal(state.ready, true); assert.equal(state.autoInstall, false);
  await assert.rejects(translocated.handlers['updates:install'](1), /Applications/);
  assert.equal(translocated.installs.length, 0); assert.equal(translocated.state.quits, 0);
  let prevented = false;
  translocated.app.emit('before-quit', { preventDefault: () => { prevented = true; } });
  assert.equal(prevented, false, 'quitting is never held up when the app cannot replace itself');
  assert.equal(await translocated.handlers['updates:guide'](1), true);
  assert.equal(translocated.shell.opened.length, 1);
  assert.match(translocated.shell.opened[0], /Syllorbit-2\.0\.0-mac-arm64\.dmg$/);

  for (const execPath of ['/Applications/Syllorbit.app/Contents/MacOS/Syllorbit', '/Users/sam/Applications/Syllorbit.app/Contents/MacOS/Syllorbit']) {
    const folderB = await tempFolder(t, 'host-');
    const installed = host(t, { ...options, folder: folderB, execPath });
    assert.equal((await installed.handlers['updates:check'](1)).autoInstall, true);
    assert.equal(await installed.handlers['updates:install'](1), true);
    assert.deepEqual(installed.installs, [true]);
  }
});

test('a Mac shutting down or logging out is not interrupted by an install', async t => {
  const folder = await tempFolder(t, 'host-');
  const record = proof(filename('2.0.0', 'darwin', 'x64'), data.length, sha(data), keys.privateKey);
  const mac = host(t, { folder, platform: 'darwin', arch: 'x64', record, home: '/Users/sam', execPath: '/Applications/Syllorbit.app/Contents/MacOS/Syllorbit' });
  await mac.handlers['updates:check'](1);
  mac.power.emit('shutdown');
  let prevented = false;
  mac.app.emit('before-quit', { preventDefault: () => { prevented = true; } });
  assert.equal(prevented, false); assert.equal(mac.installs.length, 0);
});

test('helper scripts take paths from the environment, never from the command text', () => {
  const { windows, mac } = require('../electron/update-host.cjs');
  assert.match(windows, /\$env:SY_FILE/); assert.match(windows, /Get-FileHash/); assert.match(windows, /'\/S'/);
  assert.match(mac, /cp "\$SY_FILE" "\$image"\n\[ "\$\(shasum -a 256 "\$image"/); assert.match(mac, /codesign --verify --deep --strict/);
  assert.match(mac, /\/Applications\/Syllorbit\.app\|"\$HOME\/Applications\/Syllorbit\.app"/);
  assert.doesNotMatch(mac, /spctl\s+--master-disable|xattr\s+-[a-z]*d[a-z]*\s+com\.apple\.quarantine|xattr\s+-c/, 'Gatekeeper and quarantine are never switched off');
  assert.doesNotMatch(mac, /sudo|osascript[^\n]*administrator privileges/);
});

test('the renderer may change every update preference, and both apps share one updater', async () => {
  const here = path.resolve(__dirname, '..');
  const root = path.basename(here) === 'macos' ? path.dirname(here) : here;
  for (const tree of ['', 'macos']) {
    const preload = await fs.readFile(path.join(root, tree, 'electron/preload.cjs'), 'utf8');
    const allowed = /updateSettings:patch=>.*?\.some\(key=>!\[(.*?)\]\.includes\(key\)\)/s.exec(preload)[1];
    for (const key of ['checkForUpdates', 'autoDownload', 'installOnExit', 'updateNotifications']) assert.ok(allowed.includes(`'${key}'`), `${tree || 'windows'} preload allows ${key}`);
    const { DEFAULTS } = require(path.join(root, tree, 'electron/settings-store.cjs'));
    for (const key of ['checkForUpdates', 'autoDownload', 'installOnExit', 'updateNotifications']) assert.equal(DEFAULTS[key], true);
  }
  for (const file of ['electron/updater.cjs', 'electron/update-host.cjs']) {
    assert.equal(await fs.readFile(path.join(root, file), 'utf8'), await fs.readFile(path.join(root, 'macos', file), 'utf8'), `${file} is the same in both apps`);
  }
});

test('the Windows install helper is started so that it outlives the app', () => {
  const { launchPlan, windows, mac } = require('../electron/update-host.cjs');
  const plan = launchPlan(false, 'C:\\Windows');
  const decode = args => Buffer.from(args[args.indexOf('-EncodedCommand') + 1], 'base64').toString('utf16le');
  // A detached PowerShell has no console and exits without running its script.
  assert.equal(plan.detached, false);
  assert.equal(plan.exe, require('node:path').join('C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'));
  assert.match(decode(plan.args), /Start-Process -FilePath \$env:SY_SHELL -WindowStyle Hidden -ArgumentList \$env:SY_ARGS/);
  assert.equal(plan.env.SY_SHELL, plan.exe);
  assert.equal(decode(plan.env.SY_ARGS.split(' ')), windows);
  // Nothing from a release or a file name reaches a command line.
  assert.doesNotMatch(plan.env.SY_ARGS, /[^A-Za-z0-9+/= -]/);
  const unix = launchPlan(true);
  assert.deepEqual([unix.exe, unix.args, unix.detached], ['/bin/sh', ['-c', mac], true]);
});
