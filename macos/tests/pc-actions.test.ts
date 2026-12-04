import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
type Intent = Record<string, unknown> | null;
type Result = { handled: boolean; ok?: boolean; type?: string; message?: string };
const { createPcActions, parseAction, siteUrl } = require('../electron/pc-actions.cjs') as {
  createPcActions: (options: Record<string, unknown>) => { run: (text: string) => Promise<Result> };
  parseAction: (text: string) => Intent;
  siteUrl: (target: string) => string | null;
};

const BRAVE = 'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe';
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APPS = [
  { Name: 'Notepad', AppID: 'Microsoft.WindowsNotepad_8wekyb3d8bbwe!App' },
  { Name: 'Calculator', AppID: 'Microsoft.WindowsCalculator_8wekyb3d8bbwe!App' },
  { Name: 'Visual Studio Code', AppID: 'Microsoft.VisualStudioCode' },
  { Name: 'Spotify', AppID: 'Spotify.exe' },
  { Name: 'Uninstall Spotify', AppID: 'uninstall.exe' },
  { Name: 'Some Game', AppID: 'googleplaygames://launch/?id=com.example' },
];

function harness(installed: string[] = [BRAVE, CHROME]) {
  const openExternal = vi.fn(async (_url: string) => undefined);
  const openPath = vi.fn(async (_path: string) => '');
  const launch = vi.fn((_file: string, _args: string[]) => undefined);
  const powershell = vi.fn(async (script: string) => (script.includes('Get-StartApps') ? JSON.stringify(APPS) : ''));
  const actions = createPcActions({
    openExternal, openPath, launch, powershell,
    getPath: (name: string) => `C:\\Users\\me\\${name}`,
    exists: (file: string) => installed.includes(file),
    env: { SystemRoot: 'C:\\Windows', ProgramFiles: 'C:\\Program Files', 'ProgramFiles(x86)': 'C:\\Program Files (x86)', LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' },
  });
  return { actions, openExternal, openPath, launch, powershell };
}

describe('spoken PC actions: understanding the request', () => {
  it('reads a site and the browser it should open in', () => {
    expect(parseAction('Open YouTube in the Chrome browser.')).toEqual({ type: 'open', target: 'youtube', browser: 'chrome', hint: 'site' });
    expect(parseAction('Open Brave browser and open the YouTube into that.')).toEqual({ type: 'open', target: 'youtube', browser: 'brave', hint: 'site' });
    expect(parseAction('Open Bravebrowser, then go to github dot com')).toEqual({ type: 'open', target: 'github.com', browser: 'brave', hint: 'site' });
    expect(parseAction('Can you please open the site wikipedia.org in my default browser?')).toEqual({ type: 'open', target: 'wikipedia.org', browser: 'default', hint: 'site' });
    expect(parseAction('In Firefox, open Gmail')).toEqual({ type: 'open', target: 'gmail', browser: 'firefox', hint: 'site' });
  });

  it('reads apps, folders, settings and system controls', () => {
    expect(parseAction('Open Notepad')).toEqual({ type: 'open', target: 'notepad', browser: null, hint: null });
    expect(parseAction('launch the Spotify app please')).toEqual({ type: 'open', target: 'spotify', browser: null, hint: 'app' });
    expect(parseAction('Open the Downloads folder')).toEqual({ type: 'open', target: 'downloads', browser: null, hint: 'folder' });
    expect(parseAction('Open Brave')).toEqual({ type: 'browser', browser: 'brave' });
    expect(parseAction('open Bluetooth settings')).toEqual({ type: 'settings', page: 'bluetooth' });
    expect(parseAction('Lock my PC.')).toEqual({ type: 'system', action: 'lock' });
    expect(parseAction('Volume up')).toEqual({ type: 'system', action: 'volume-up' });
    expect(parseAction('Take a screenshot')).toEqual({ type: 'system', action: 'screenshot' });
  });

  it('reads searches that name where to search', () => {
    expect(parseAction('Search for lo-fi music on YouTube')).toEqual({ type: 'search', engine: 'youtube', query: 'lo-fi music', browser: null });
    expect(parseAction('Play Despacito on YouTube in Brave')).toEqual({ type: 'play', engine: 'youtube', query: 'despacito', browser: 'brave' });
    expect(parseAction('Play the song Shape of You')).toEqual({ type: 'play', engine: 'youtube', query: 'shape of you', browser: null });
    expect(parseAction('Put on some lo-fi beats on Spotify')).toEqual({ type: 'play', engine: 'spotify', query: 'lo-fi beats', browser: null });
    expect(parseAction('Play this song')).toEqual({ type: 'system', action: 'play-pause' });
    expect(parseAction('Play with the wording of this sentence')).toBeNull();
    expect(parseAction('Play around with a friendlier tone')).toBeNull();
    expect(parseAction('Open Chrome and search for best laptops')).toEqual({ type: 'search', engine: 'google', query: 'best laptops', browser: 'chrome' });
  });

  it('leaves writing requests and questions to the AI', () => {
    for (const request of [
      'Write an email to Priya about the delayed shipment',
      'Search for the capital of France',
      'What is the weather in Delhi today?',
      'Start the message with a short apology and then explain the delay to the customer in two friendly paragraphs that mention the refund',
      'Explain how to open a bank account',
      'Make this sound more professional',
      'Open this site in the default browser',
      'Write a note about living on the edge',
    ]) expect(parseAction(request), request).toBeNull();
  });

  it('only turns real web addresses into links', () => {
    expect(siteUrl('you tube')).toBe('https://www.youtube.com/');
    expect(siteUrl('git hub.com')).toBe('https://github.com/');
    expect(siteUrl('example.org/docs')).toBe('https://example.org/docs');
    expect(siteUrl('file:///c:/windows/system32/calc.exe')).toBeNull();
    expect(siteUrl('javascript:alert(1)')).toBeNull();
    expect(siteUrl('calc.exe & del')).toBeNull();
  });
});

describe('spoken PC actions: carrying them out', () => {
  it('opens a site in the browser that was named', async () => {
    const { actions, launch, openExternal } = harness();
    await expect(actions.run('Open YouTube in Brave browser')).resolves.toEqual({ handled: true, ok: true, type: 'open', message: 'Opened youtube.com in Brave' });
    expect(launch).toHaveBeenCalledWith(BRAVE, ['https://www.youtube.com/']);
    await actions.run('Open Brave browser and open the YouTube into that');
    expect(launch).toHaveBeenLastCalledWith(BRAVE, ['https://www.youtube.com/']);
    await actions.run('open github.com in chrome');
    expect(launch).toHaveBeenLastCalledWith(CHROME, ['https://github.com/']);
    expect(openExternal).not.toHaveBeenCalled();
  });

  it('uses the default browser when none is named', async () => {
    const { actions, launch, openExternal } = harness();
    await expect(actions.run('Open YouTube')).resolves.toMatchObject({ handled: true, ok: true, message: 'Opened youtube.com' });
    await actions.run('open example.org in the default browser');
    expect(openExternal.mock.calls.map(call => call[0])).toEqual(['https://www.youtube.com/', 'https://example.org/']);
    expect(launch).not.toHaveBeenCalled();
  });

  it('says so when the named browser is not installed, and opens nothing', async () => {
    const { actions, launch, openExternal } = harness([CHROME]);
    await expect(actions.run('Open YouTube in Brave')).resolves.toEqual({ handled: true, ok: false, type: 'open', message: 'Brave is not installed on this PC' });
    expect(launch).not.toHaveBeenCalled();
    expect(openExternal).not.toHaveBeenCalled();
  });

  it('starts installed apps through the Windows app list', async () => {
    const { actions, launch, powershell } = harness();
    await expect(actions.run('Open Notepad')).resolves.toMatchObject({ handled: true, ok: true, message: 'Opened Notepad' });
    expect(launch).toHaveBeenLastCalledWith('C:\\Windows\\explorer.exe', ['shell:AppsFolder\\Microsoft.WindowsNotepad_8wekyb3d8bbwe!App']);
    await actions.run('open VS Code');
    expect(launch).toHaveBeenLastCalledWith('C:\\Windows\\explorer.exe', ['shell:AppsFolder\\Microsoft.VisualStudioCode']);
    // An installed app wins over the website of the same name; the uninstaller is never picked.
    await actions.run('open Spotify');
    expect(launch).toHaveBeenLastCalledWith('C:\\Windows\\explorer.exe', ['shell:AppsFolder\\Spotify.exe']);
    expect(powershell).toHaveBeenCalledTimes(1);
  });

  it('builds search links with the spoken words safely encoded', async () => {
    const { actions, launch, openExternal } = harness();
    await actions.run('Search for cats & dogs on YouTube');
    expect(openExternal).toHaveBeenLastCalledWith('https://www.youtube.com/results?search_query=cats%20%26%20dogs');
    await actions.run('Open Chrome and search for best laptops');
    expect(launch).toHaveBeenLastCalledWith(CHROME, ['https://www.google.com/search?q=best%20laptops']);
  });

  it('opens folders, settings pages and system controls from fixed lists', async () => {
    const { actions, launch, openExternal, openPath, powershell } = harness();
    await expect(actions.run('Open the Downloads folder')).resolves.toMatchObject({ ok: true, message: 'Opened the downloads folder' });
    expect(openPath).toHaveBeenCalledWith('C:\\Users\\me\\downloads');
    await actions.run('open bluetooth settings');
    expect(openExternal).toHaveBeenLastCalledWith('ms-settings:bluetooth');
    await actions.run('lock the computer');
    expect(launch).toHaveBeenLastCalledWith('C:\\Windows\\System32\\rundll32.exe', ['user32.dll,LockWorkStation']);
    await actions.run('mute');
    expect(powershell.mock.calls.at(-1)?.[0]).toMatch(/SendKeys\(\[char\]173\)/);
  });

  it('never passes spoken words to a shell or program', async () => {
    const { actions, launch, openExternal, powershell } = harness();
    await expect(actions.run('Open calc.exe; Remove-Item C:\\ -Recurse')).resolves.toEqual({ handled: false });
    await expect(actions.run('Run powershell -Command shutdown /s')).resolves.toEqual({ handled: false });
    await expect(actions.run('Open something that is not installed')).resolves.toEqual({ handled: false });
    expect(launch).not.toHaveBeenCalled();
    expect(openExternal).not.toHaveBeenCalled();
    for (const call of powershell.mock.calls) expect(call[0]).not.toMatch(/shutdown|Remove-Item|not installed/);
  });

  it('plays a song by opening the first YouTube result, or the results when it cannot be found', async () => {
    const page = 'x"videoRenderer":{"videoId":"abcDEF12345","thumbnail"';
    const make = (fetchText: unknown) => {
      const openExternal = vi.fn(async (_url: string) => undefined); const launch = vi.fn();
      const actions = createPcActions({ openExternal, launch, fetchText, openPath: async () => '', getPath: () => '', exists: (file: string) => file === BRAVE, powershell: async () => '[]', env: { SystemRoot: 'C:\\Windows', ProgramFiles: 'C:\\Program Files' } });
      return { actions, openExternal, launch };
    };
    const found = make(vi.fn(async (url: string) => { expect(url).toBe('https://www.youtube.com/results?search_query=shape%20of%20you'); return page; }));
    await expect(found.actions.run('Play Shape of You')).resolves.toMatchObject({ handled: true, ok: true, type: 'play', message: 'Playing “shape of you” on YouTube' });
    expect(found.openExternal).toHaveBeenCalledWith('https://www.youtube.com/watch?v=abcDEF12345');
    await found.actions.run('Play Shape of You in Brave');
    expect(found.launch).toHaveBeenLastCalledWith(BRAVE, ['https://www.youtube.com/watch?v=abcDEF12345']);
    for (const fetchText of [vi.fn(async () => { throw new Error('offline'); }), vi.fn(async () => '"videoId":"<script>"'), undefined]) {
      const missing = make(fetchText);
      await expect(missing.actions.run('Play Shape of You')).resolves.toMatchObject({ ok: true, message: 'Opened YouTube results for “shape of you”' });
      expect(missing.openExternal).toHaveBeenCalledWith('https://www.youtube.com/results?search_query=shape%20of%20you');
    }
  });

  it('asks before shutting down, restarting or sleeping, and does nothing until confirmed', async () => {
    const { actions, launch, powershell } = harness();
    const power = (actions as unknown as { power: (action: string) => Promise<void> }).power;
    for (const [spoken, action] of [['Shut down the computer', 'shutdown'], ['Shutdown', 'shutdown'], ['Restart my PC please', 'restart'], ['Put the laptop to sleep', 'sleep']]) {
      const result = await actions.run(spoken) as Result & { confirm?: { action: string; accept: string } };
      expect(result).toMatchObject({ handled: true, ok: true, type: 'power', confirm: { action } });
    }
    expect(launch).not.toHaveBeenCalled();
    expect(powershell).not.toHaveBeenCalled();
    await power('shutdown');
    expect(launch).toHaveBeenLastCalledWith('C:\\Windows\\System32\\shutdown.exe', ['/s', '/t', '0']);
    await power('restart');
    expect(launch).toHaveBeenLastCalledWith('C:\\Windows\\System32\\shutdown.exe', ['/r', '/t', '0']);
    await power('sleep');
    expect(powershell.mock.calls.at(-1)?.[0]).toMatch(/SetSuspendState\('Suspend'/);
    await expect(power('format')).rejects.toThrow();
    for (const request of ['Turn off the lights', 'I could not sleep last night', 'Restart the paragraph with a stronger opening', 'Write about how to shut down a server safely']) expect(parseAction(request), request).toBeNull();
  });

  it('hands anything that is not an action back to the AI writer', async () => {
    const { actions, launch, openExternal, powershell } = harness();
    await expect(actions.run('Write a thank-you note to the team')).resolves.toEqual({ handled: false });
    expect(launch).not.toHaveBeenCalled();
    expect(openExternal).not.toHaveBeenCalled();
    expect(powershell).not.toHaveBeenCalled();
  });
});
