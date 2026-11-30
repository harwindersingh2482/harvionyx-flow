import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { configureWindowsLogin, isHiddenStartup, shouldShowOnSecondInstance } = require('../electron/windows-startup.cjs') as {
  configureWindowsLogin: (input: Record<string, unknown>) => boolean;
  isHiddenStartup: (input: Record<string, unknown>) => boolean;
  shouldShowOnSecondInstance: (argv: unknown) => boolean;
};

describe('Windows background startup', () => {
  it('configures normal-user sign-in launch with the hidden argument and disables it cleanly', () => {
    const setLoginItemSettings = vi.fn();
    const app = { isPackaged: true, setLoginItemSettings };
    expect(configureWindowsLogin({ app, settings: { launchAtLogin: true }, platform: 'win32' })).toBe(true);
    expect(setLoginItemSettings).toHaveBeenLastCalledWith({ openAtLogin: true, args: ['--hidden'] });
    configureWindowsLogin({ app, settings: { launchAtLogin: false }, platform: 'win32' });
    expect(setLoginItemSettings).toHaveBeenLastCalledWith({ openAtLogin: false, args: [] });
  });

  it('never registers a development run to start at sign-in, and removes its entry', () => {
    const setLoginItemSettings = vi.fn();
    configureWindowsLogin({ app: { isPackaged: false, getAppPath: () => 'C:\Harvionyx', setLoginItemSettings }, settings: { launchAtLogin: true }, platform: 'win32' });
    expect(setLoginItemSettings).toHaveBeenCalledWith({ openAtLogin: false, args: [] });
  });

  it('keeps the window hidden when the sign-in entry starts a second copy', () => {
    expect(shouldShowOnSecondInstance(['app.exe', '--hidden'])).toBe(false);
    expect(shouldShowOnSecondInstance(['app.exe'])).toBe(true);
    expect(shouldShowOnSecondInstance(undefined)).toBe(true);
  });

  it('does not configure Windows login startup on other platforms', () => {
    const setLoginItemSettings = vi.fn();
    expect(configureWindowsLogin({ app: { setLoginItemSettings }, settings: { launchAtLogin: true }, platform: 'linux' })).toBe(false);
    expect(setLoginItemSettings).not.toHaveBeenCalled();
  });

  it('recognizes only the explicit Windows login argument because Electron has no Windows wasOpenedAtLogin flag', () => {
    expect(isHiddenStartup({ app: { getLoginItemSettings: () => ({ wasOpenedAtLogin: false }) }, argv: ['app.exe', '--hidden'], platform: 'win32' })).toBe(true);
    expect(isHiddenStartup({ app: { getLoginItemSettings: () => ({ wasOpenedAtLogin: true }) }, argv: ['app.exe'], platform: 'win32' })).toBe(false);
    expect(isHiddenStartup({ app: { getLoginItemSettings: () => ({ wasOpenedAtLogin: true }) }, argv: ['app.exe'], platform: 'linux' })).toBe(false);
  });
});
