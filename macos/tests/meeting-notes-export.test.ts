import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const exporter = require('../electron/meeting-notes-export.cjs') as {
  buildMeetingMarkdown: (note: unknown) => string;
  safeFileName: (title: unknown) => string;
  formatDuration: (seconds: number) => string;
};

describe('meeting note Markdown export', () => {
  it('formats durations and safe file names', () => {
    expect(exporter.formatDuration(0)).toBe('0s');
    expect(exporter.formatDuration(75)).toBe('1m 15s');
    expect(exporter.formatDuration(3720)).toBe('1h 2m');
    expect(exporter.safeFileName('Q3: plan/review?')).toBe('Q3 plan review.md');
    expect(exporter.safeFileName('')).toBe('Meeting note.md');
  });

  it('builds a document with summary, personal notes, chat and transcript', () => {
    const markdown = exporter.buildMeetingMarkdown({
      title: 'Project sync', createdAt: '2026-01-02T10:00:00.000Z', durationSeconds: 90, language: 'en',
      summary: '- Launch next week', thoughts: 'Ask Maya.', chat: [{ question: 'Who owns it?', answer: 'Maya.' }, { bad: true }],
      transcript: '[00:00] We will review the launch plan.',
    });
    expect(markdown.startsWith('# Project sync\n')).toBe(true);
    expect(markdown).toContain('- Duration: 1m 30s');
    expect(markdown).toContain('- Language: en');
    expect(markdown).toContain('## Summary\n\n- Launch next week');
    expect(markdown).toContain('## My notes\n\nAsk Maya.');
    expect(markdown).toContain('**Q:** Who owns it?\n\nMaya.');
    expect(markdown).toContain('## Transcript\n\n[00:00] We will review the launch plan.');
    expect(markdown.endsWith('\n')).toBe(true);
  });

  it('omits empty sections and rejects missing notes', () => {
    expect(exporter.buildMeetingMarkdown({ title: '  ', createdAt: 'nope', summary: '', transcript: '' })).toBe('# Meeting note\n');
    expect(() => exporter.buildMeetingMarkdown(null)).toThrow(/unavailable/);
  });
});
