import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const { isTrustedAppNavigation, shouldGrantMediaPermission } = require('../electron/security-policy.cjs') as {
  isTrustedAppNavigation: (target: string, options: { appEntryPath: string; devServerUrl?: string }) => boolean;
  shouldGrantMediaPermission: (sender: object, appWindow: { isDestroyed: () => boolean; webContents: object } | null, permission: string, options?: { meetingCaptureAllowed: boolean }) => boolean;
};

describe('Electron navigation and media permission policy', () => {
  it('allows only the local production renderer entry', () => {
    const entry = 'C:\\Program Files\\Harvionyx Flow\\resources\\app\\dist\\index.html';
    expect(isTrustedAppNavigation(pathToFileURL(entry).href, { appEntryPath: entry })).toBe(true);
    expect(isTrustedAppNavigation('https://example.com/', { appEntryPath: entry })).toBe(false);
    expect(isTrustedAppNavigation(pathToFileURL('C:\\Temp\\payload.html').href, { appEntryPath: entry })).toBe(false);
  });

  it('allows the configured local development origin only', () => {
    const options = { appEntryPath: '', devServerUrl: 'http://127.0.0.1:5173' };
    expect(isTrustedAppNavigation('http://127.0.0.1:5173/settings', options)).toBe(true);
    expect(isTrustedAppNavigation('http://localhost:5173/', options)).toBe(false);
    expect(isTrustedAppNavigation('https://example.com/', options)).toBe(false);
  });

  it('grants media permission only to the live main app window', () => {
    const sender = {}, otherSender = {};
    const window = { isDestroyed: () => false, webContents: sender };
    expect(shouldGrantMediaPermission(sender, window, 'media')).toBe(true);
    expect(shouldGrantMediaPermission(otherSender, window, 'media')).toBe(false);
    expect(shouldGrantMediaPermission(sender, window, 'geolocation')).toBe(false);
    expect(shouldGrantMediaPermission(sender, { ...window, isDestroyed: () => true }, 'media')).toBe(false);
    expect(shouldGrantMediaPermission(sender, null, 'media')).toBe(false);
  });

  it('grants display capture only to the trusted app during explicit note capture', () => {
    const sender = {}, otherSender = {};
    const window = { isDestroyed: () => false, webContents: sender };
    expect(shouldGrantMediaPermission(sender, window, 'display-capture')).toBe(false);
    expect(shouldGrantMediaPermission(sender, window, 'display-capture', { meetingCaptureAllowed: true })).toBe(true);
    expect(shouldGrantMediaPermission(otherSender, window, 'display-capture', { meetingCaptureAllowed: true })).toBe(false);
    expect(shouldGrantMediaPermission(sender, { ...window, isDestroyed: () => true }, 'display-capture', { meetingCaptureAllowed: true })).toBe(false);
    expect(shouldGrantMediaPermission(sender, window, 'geolocation', { meetingCaptureAllowed: true })).toBe(false);
  });
});
