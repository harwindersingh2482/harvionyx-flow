import { describe, expect, it } from 'vitest';
import { createSilenceDetector } from './silence-detector';

describe('command recording silence detector', () => {
  it('waits for speech before timing silence', () => {
    const detector = createSilenceDetector(3000, 0.012);
    expect(detector.push(0, 1000)).toBe(false);
    expect(detector.push(0, 8000)).toBe(false);
    expect(detector.push(0.04, 9000)).toBe(false);
    expect(detector.push(0, 11999)).toBe(false);
    expect(detector.push(0, 12000)).toBe(true);
  });

  it('resets the silence timer when speech resumes', () => {
    const detector = createSilenceDetector(2000, 0.012);
    detector.push(0.03, 1000);
    expect(detector.push(0, 2500)).toBe(false);
    detector.push(0.02, 2900);
    expect(detector.push(0, 4800)).toBe(false);
    expect(detector.push(0, 4900)).toBe(true);
  });
});
