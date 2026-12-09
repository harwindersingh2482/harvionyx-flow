import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error CommonJS module without types
import { pickInstaller, createUpdateInstaller } from '../electron/update-install.cjs';

const bytes = Buffer.alloc(2 * 1024 * 1024, 7);
const sha = createHash('sha256').update(bytes).digest('hex');
const base = 'https://github.com/harwindersingh2482/syllorbit/releases/download/v1.2.0/';
const release = (over: object = {}) => ({ tag_name: 'v1.2.0', assets: [{ name: 'Syllorbit-1.2.0-Setup.exe', browser_download_url: `${base}Syllorbit-1.2.0-Setup.exe`, size: bytes.length, digest: `sha256:${sha}`, ...over }] });
const fetcher = (body: Buffer) => async () => new Response(new Uint8Array(body));

describe('update installer', () => {
  it('picks only this project\'s installer asset', () => {
    expect(pickInstaller(release())).toMatchObject({ version: '1.2.0', sha256: sha, size: bytes.length });
    expect(pickInstaller(release({ browser_download_url: 'https://example.com/Syllorbit-1.2.0-Setup.exe' }))).toBeNull();
    expect(pickInstaller(release({ name: 'Other.exe' }))).toBeNull();
    expect(pickInstaller({ tag_name: 'nightly', assets: [] })).toBeNull();
  });
  it('keeps a download that matches the published size and digest', async () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'syl-upd-'));
    let told = '';
    const installer = createUpdateInstaller({ folder, fetcher: fetcher(bytes), onReady: (v: string) => { told = v; } });
    const ready = await installer.download(pickInstaller(release()));
    expect(readFileSync(ready.path).length).toBe(bytes.length);
    expect(told).toBe('1.2.0');
    expect(installer.ready()?.version).toBe('1.2.0');
  });
  it('rejects a download whose content does not match', async () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'syl-upd-'));
    const installer = createUpdateInstaller({ folder, fetcher: fetcher(Buffer.alloc(bytes.length, 9)) });
    await expect(installer.download(pickInstaller(release()))).rejects.toThrow(/did not match/);
    expect(installer.ready()).toBeNull();
    expect(existsSync(path.join(folder, 'Syllorbit-1.2.0-Setup.exe'))).toBe(false);
  });
});
