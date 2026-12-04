// Builds a portable Markdown document for one meeting note.

function formatDuration(seconds) {
  const total = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  return hours ? `${hours}h ${minutes}m` : minutes ? `${minutes}m ${secs}s` : `${secs}s`;
}

function stamp(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

function safeFileName(title) {
  const base = String(title || 'Meeting note').replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  return `${base || 'Meeting note'}.md`;
}

function buildMeetingMarkdown(note) {
  if (!note || typeof note.title !== 'string') throw new Error('Meeting note is unavailable');
  const lines = [`# ${note.title.trim() || 'Meeting note'}`, ''];
  const created = Date.parse(note.createdAt);
  const meta = [];
  if (Number.isFinite(created)) meta.push(`Date: ${new Date(created).toLocaleString()}`);
  if (note.durationSeconds) meta.push(`Duration: ${formatDuration(note.durationSeconds)}`);
  if (note.language) meta.push(`Language: ${note.language}`);
  if (meta.length) lines.push(meta.map(item => `- ${item}`).join('\n'), '');
  if (typeof note.summary === 'string' && note.summary.trim()) lines.push('## Summary', '', note.summary.trim(), '');
  if (typeof note.thoughts === 'string' && note.thoughts.trim()) lines.push('## My notes', '', note.thoughts.trim(), '');
  if (note.translation && typeof note.translation.text === 'string' && note.translation.text.trim()) lines.push(`## Summary (${note.translation.language})`, '', note.translation.text.trim(), '');
  if (Array.isArray(note.actions) && note.actions.length) {
    lines.push('## Action items', '');
    for (const item of note.actions) {
      if (!item || typeof item.text !== 'string') continue;
      const extra = [item.owner && `owner: ${item.owner}`, item.due && `due: ${item.due}`].filter(Boolean).join(', ');
      lines.push(`- [${item.done ? 'x' : ' '}] ${item.text}${extra ? ` (${extra})` : ''}`);
    }
    lines.push('');
  }
  if (Array.isArray(note.highlights) && note.highlights.length) {
    lines.push('## Marked moments', '', ...note.highlights.map(item => `- [${stamp(item.at)}] ${item.label || 'Marked moment'}`), '');
  }
  if (typeof note.followUp === 'string' && note.followUp.trim()) lines.push('## Follow-up email draft', '', note.followUp.trim(), '');
  if (Array.isArray(note.chat) && note.chat.length) {
    lines.push('## Questions and answers', '');
    for (const entry of note.chat) {
      if (!entry || typeof entry.question !== 'string' || typeof entry.answer !== 'string') continue;
      lines.push(`**Q:** ${entry.question.trim()}`, '', entry.answer.trim(), '');
    }
  }
  if (typeof note.transcript === 'string' && note.transcript.trim()) lines.push('## Transcript', '', note.transcript.trim(), '');
  return `${lines.join('\n').trim()}\n`;
}

module.exports = { buildMeetingMarkdown, safeFileName, formatDuration };
