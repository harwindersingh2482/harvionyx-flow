import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const context = require('../electron/app-context.cjs') as {
  classifyApplication: (processName: unknown, title: unknown) => string;
  normaliseAppStyles: (value: unknown) => Record<string, string>;
  applyLocalStyle: (text: string, style: string) => string;
  isSelectionCopyUnsafe: (processName: unknown) => boolean;
  copiesLineWithoutSelection: (processName: unknown) => boolean;
};

describe('application context', () => {
  it('classifies apps by process name and then by window title', () => {
    expect(context.classifyApplication('Slack.exe', '')).toBe('messaging');
    expect(context.classifyApplication('OUTLOOK', '')).toBe('email');
    expect(context.classifyApplication('WINWORD.EXE', 'Report.docx')).toBe('work');
    expect(context.classifyApplication('chrome', 'Inbox (3) - Gmail')).toBe('email');
    expect(context.classifyApplication('msedge', 'Project plan - Google Docs')).toBe('work');
    expect(context.classifyApplication('chrome', 'YouTube')).toBe('other');
    expect(context.classifyApplication(null, null)).toBe('other');
  });

  it('normalises saved per-category styles with formal defaults', () => {
    expect(context.normaliseAppStyles({ messaging: 'casual', work: 'bogus' })).toEqual({ messaging: 'casual', work: 'formal', email: 'formal', other: 'formal' });
    expect(context.normaliseAppStyles(['casual'])).toEqual({ messaging: 'formal', work: 'formal', email: 'formal', other: 'formal' });
  });

  it('applies typographic styles without changing words', () => {
    expect(context.applyLocalStyle('Hello there. I am here.', 'very-casual')).toBe('hello there. i am here');
    expect(context.applyLocalStyle('See you soon.', 'casual')).toBe('See you soon');
    expect(context.applyLocalStyle('One. Two.', 'casual')).toBe('One. Two.');
    expect(context.applyLocalStyle('Great news.', 'excited')).toBe('Great news!');
    expect(context.applyLocalStyle('Dear team.', 'formal')).toBe('Dear team.');
  });

  it('never copies selections from console windows', () => {
    expect(context.isSelectionCopyUnsafe('WindowsTerminal.exe')).toBe(true);
    expect(context.isSelectionCopyUnsafe('pwsh')).toBe(true);
    expect(context.isSelectionCopyUnsafe('')).toBe(true);
    expect(context.isSelectionCopyUnsafe('notepad.exe')).toBe(false);
    expect(context.copiesLineWithoutSelection('Code.exe')).toBe(true);
    expect(context.copiesLineWithoutSelection('chrome')).toBe(false);
    expect(context.copiesLineWithoutSelection('')).toBe(false);
  });
});
