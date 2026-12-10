import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { recommendModel, MODEL_GUIDE } = require('../electron/system-profile.cjs');
const { LOCAL_MODEL_IDS } = require('../electron/local-models.cjs');
const GB = 1024 ** 3;

describe('speech model recommendation', () => {
  it('describes every model the app can run', () => {
    expect(MODEL_GUIDE.map((m: { id: string }) => m.id).sort()).toEqual([...LOCAL_MODEL_IDS].sort());
    for (const model of MODEL_GUIDE) expect(model).toMatchObject({ name: expect.any(String), sizeGb: expect.any(Number), speed: expect.any(String), needs: expect.any(String) });
  });

  it('recommends a light model on a low-memory computer', () => {
    expect(recommendModel({ memoryBytes: 4 * GB, cpuCount: 2, gpuReady: false, freeDiskBytes: 50 * GB }).recommended).toBe('base');
  });

  it('recommends the balanced model on a typical computer', () => {
    const result = recommendModel({ memoryBytes: 8 * GB, cpuCount: 8, gpuReady: false, freeDiskBytes: 50 * GB });
    expect(result.recommended).toBe('small');
    expect(result.reason).toMatch(/8 GB/);
  });

  it('recommends the most accurate model only when a ready graphics card can run it fast', () => {
    expect(recommendModel({ memoryBytes: 32 * GB, cpuCount: 16, gpuReady: true, freeDiskBytes: 50 * GB }).recommended).toBe('large-v3-turbo');
    expect(recommendModel({ memoryBytes: 32 * GB, cpuCount: 16, gpuReady: false, freeDiskBytes: 50 * GB }).recommended).toBe('small');
  });

  it('prefers a suitable model that is already downloaded and never recommends one that does not fit on disk', () => {
    expect(recommendModel({ memoryBytes: 16 * GB, cpuCount: 8, gpuReady: false, freeDiskBytes: 50 * GB, downloaded: ['medium'] }).recommended).toBe('medium');
    expect(recommendModel({ memoryBytes: 4 * GB, cpuCount: 2, gpuReady: false, freeDiskBytes: 50 * GB, downloaded: ['medium'] }).recommended).toBe('base');
    const tight = recommendModel({ memoryBytes: 16 * GB, cpuCount: 8, gpuReady: false, freeDiskBytes: 0.4 * GB });
    expect(tight.recommended).toBe('base');
    expect(tight.models.find((m: { id: string }) => m.id === 'small')).toMatchObject({ fitsDisk: false });
    expect(recommendModel({ memoryBytes: 16 * GB, cpuCount: 8, gpuReady: false, freeDiskBytes: 0.01 * GB }).recommended).toBe('');
  });

  it('marks each model as recommended, downloaded and fitting', () => {
    const result = recommendModel({ memoryBytes: 8 * GB, cpuCount: 8, gpuReady: false, freeDiskBytes: 50 * GB, downloaded: ['tiny'] });
    expect(result.models.find((m: { id: string }) => m.id === 'small')).toMatchObject({ recommended: true, downloaded: false, fitsDisk: true });
    expect(result.models.find((m: { id: string }) => m.id === 'tiny')).toMatchObject({ recommended: false, downloaded: true });
  });
});
