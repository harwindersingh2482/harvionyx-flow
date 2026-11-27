const path = require('node:path');
const { randomUUID } = require('node:crypto');

const SUMMARY_TYPES = new Set(['concise', 'detailed', 'action-items', 'decisions', 'podcast', 'enhanced']);
const TEMPLATES = new Set(['general', 'one-on-one', 'standup', 'sales', 'interview', 'lecture']);

function cleanHighlights(value) {
  if (!Array.isArray(value) || value.length > 200) throw new Error('Invalid meeting highlights');
  return value.map(item => {
    if (!item || !Number.isFinite(item.at) || item.at < 0 || item.at > 86400 || typeof item.label !== 'string' || item.label.length > 200) throw new Error('Invalid meeting highlight');
    return { at: Math.round(item.at), label: item.label.trim() };
  });
}

function cleanActions(value) {
  if (!Array.isArray(value) || value.length > 100) throw new Error('Invalid meeting action items');
  return value.map(item => {
    if (!item || typeof item.text !== 'string' || !item.text.trim() || item.text.length > 500) throw new Error('Invalid meeting action item');
    for (const key of ['owner', 'due']) if (item[key] !== undefined && (typeof item[key] !== 'string' || item[key].length > 100)) throw new Error('Invalid meeting action item');
    const id = typeof item.id === 'string' && /^[a-z0-9-]{1,40}$/i.test(item.id) ? item.id : randomUUID().slice(0, 12);
    return { id, text: item.text.trim(), owner: (item.owner || '').trim(), due: (item.due || '').trim(), done: item.done === true };
  });
}

function cleanTranslation(value) {
  if (!value || typeof value !== 'object' || typeof value.language !== 'string' || value.language.length > 60 || typeof value.text !== 'string' || value.text.length > 30000) throw new Error('Invalid meeting translation');
  return { language: value.language.trim(), text: value.text.trim() };
}
const STATUSES = new Set(['draft', 'recording', 'processing', 'ready', 'error']);

function createMeetingNotesStore(filePath, io) {
  let queue = Promise.resolve();

  async function read() {
    let raw;
    try { raw = await io.readFile(filePath, 'utf8'); }
    catch (error) { if (error.code === 'ENOENT') return []; throw error; }
    let rows;
    try { rows = JSON.parse(raw); } catch { throw new Error('Meeting notes file is corrupt; it was left unchanged'); }
    if (!Array.isArray(rows)) throw new Error('Meeting notes file has an invalid format');
    return rows.filter(row => row && typeof row.id === 'string' && typeof row.title === 'string').slice(-500);
  }

  async function write(rows) {
    await io.mkdir(path.dirname(filePath), { recursive: true });
    const temp = `${filePath}.${process.pid}.tmp`;
    await io.writeFile(temp, JSON.stringify(rows), { encoding: 'utf8' });
    await io.rename(temp, filePath);
  }

  function mutate(action) {
    const result = queue.then(action);
    queue = result.catch(() => undefined);
    return result;
  }

  function validateText(value, name, max = 100000) {
    if (typeof value !== 'string' || value.length > max) throw new Error(`Invalid meeting ${name}`);
    return value;
  }

  return Object.freeze({
    async list(query = '') {
      const needle = query.trim().toLocaleLowerCase();
      return (await read()).slice().reverse().filter(note => !needle || [note.title, note.thoughts, note.transcript, note.summary].some(value => String(value || '').toLocaleLowerCase().includes(needle)));
    },
    async get(id) { return (await read()).find(note => note.id === id) || null; },
    create(title = 'New meeting note') {
      return mutate(async () => {
        if (typeof title !== 'string' || !title.trim() || title.trim().length > 200) throw new Error('Meeting title must be 1–200 characters');
        const now = new Date().toISOString();
        const note = { id: randomUUID(), title: title.trim(), createdAt: now, updatedAt: now, status: 'draft', durationSeconds: 0, recordingPath: '', model: '', language: '', transcript: '', thoughts: '', summary: '', summaryType: 'concise', chat: [], template: 'general', highlights: [], actions: [], followUp: '', translation: null, audioDeleted: false };
        const rows = await read(); await write([...rows, note].slice(-500)); return note;
      });
    },
    update(id, patch) {
      if (typeof id !== 'string' || id.length > 64 || !patch || typeof patch !== 'object' || Array.isArray(patch)) return Promise.reject(new Error('Invalid meeting note update'));
      const allowed = new Set(['title', 'thoughts', 'transcript', 'recordingPath', 'durationSeconds', 'model', 'language', 'status', 'template', 'highlights', 'actions', 'followUp', 'translation', 'audioDeleted']);
      if (Object.keys(patch).some(key => !allowed.has(key))) return Promise.reject(new Error('Unsupported meeting note field'));
      if ('title' in patch && (typeof patch.title !== 'string' || !patch.title.trim() || patch.title.trim().length > 200)) return Promise.reject(new Error('Meeting title must be 1–200 characters'));
      for (const key of ['thoughts', 'transcript']) if (key in patch) validateText(patch[key], key);
      if ('recordingPath' in patch && (typeof patch.recordingPath !== 'string' || patch.recordingPath.length > 2048 || (patch.recordingPath && !path.isAbsolute(patch.recordingPath)))) return Promise.reject(new Error('Invalid meeting audio path'));
      if ('durationSeconds' in patch && (!Number.isInteger(patch.durationSeconds) || patch.durationSeconds < 0 || patch.durationSeconds > 86400)) return Promise.reject(new Error('Invalid meeting duration'));
      if ('status' in patch && !STATUSES.has(patch.status)) return Promise.reject(new Error('Invalid meeting status'));
      if ('template' in patch && !TEMPLATES.has(patch.template)) return Promise.reject(new Error('Invalid meeting template'));
      if ('audioDeleted' in patch && typeof patch.audioDeleted !== 'boolean') return Promise.reject(new Error('Invalid meeting audio flag'));
      try {
        if ('followUp' in patch) validateText(patch.followUp, 'follow-up', 30000);
        if ('highlights' in patch) patch = { ...patch, highlights: cleanHighlights(patch.highlights) };
        if ('actions' in patch) patch = { ...patch, actions: cleanActions(patch.actions) };
        if ('translation' in patch) patch = { ...patch, translation: patch.translation === null ? null : cleanTranslation(patch.translation) };
      } catch (error) { return Promise.reject(error); }
      return mutate(async () => {
        const rows = await read(); const index = rows.findIndex(note => note.id === id);
        if (index < 0) throw new Error('Meeting note was not found');
        rows[index] = { ...rows[index], ...patch, title: patch.title?.trim() || rows[index].title, updatedAt: new Date().toISOString() };
        await write(rows); return rows[index];
      });
    },
    setSummary(id, text, type) {
      if (typeof text !== 'string' || !text.trim() || text.length > 30000 || !SUMMARY_TYPES.has(type)) return Promise.reject(new Error('Invalid meeting summary'));
      return mutate(async () => {
        const rows = await read(); const note = rows.find(item => item.id === id);
        if (!note) throw new Error('Meeting note was not found');
        note.summary = text.trim(); note.summaryType = type; note.status = 'ready'; note.updatedAt = new Date().toISOString();
        await write(rows); return note;
      });
    },
    appendChat(id, entry) {
      if (!entry || typeof entry.question !== 'string' || !entry.question.trim() || entry.question.length > 2000 || typeof entry.answer !== 'string' || !entry.answer.trim() || entry.answer.length > 30000) return Promise.reject(new Error('Invalid meeting question or answer'));
      return mutate(async () => {
        const rows = await read(); const note = rows.find(item => item.id === id);
        if (!note) throw new Error('Meeting note was not found');
        note.chat = [...(Array.isArray(note.chat) ? note.chat : []), { question: entry.question.trim(), answer: entry.answer.trim(), createdAt: new Date().toISOString() }].slice(-100);
        note.updatedAt = new Date().toISOString(); await write(rows); return note.chat.at(-1);
      });
    },
    // Notes left "recording" or "processing" by a crash or forced quit can never
    // finish on their own; surface them for retry instead of spinning forever.
    recoverInterrupted() {
      return mutate(async () => {
        const rows = await read();
        let count = 0;
        for (const note of rows) {
          if (note.status === 'recording' || note.status === 'processing') {
            note.status = note.recordingPath ? 'error' : 'draft';
            note.updatedAt = new Date().toISOString();
            count += 1;
          }
        }
        if (count) await write(rows);
        return count;
      });
    },
    remove(id) {
      if (typeof id !== 'string' || id.length > 64) return Promise.resolve(false);
      return mutate(async () => { const rows = await read(); const next = rows.filter(note => note.id !== id); if (next.length === rows.length) return false; await write(next); return true; });
    },
  });
}

module.exports = { SUMMARY_TYPES, STATUSES, TEMPLATES, createMeetingNotesStore, cleanActions };
