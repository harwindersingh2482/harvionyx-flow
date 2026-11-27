// Scratchpad: quick notes kept locally in scratchpad.json.
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const MAX_NOTES = 50;
const MAX_LENGTH = 200000;

function createScratchpadStore(filePath, io) {
  let queue = Promise.resolve();

  async function read() {
    let raw;
    try { raw = await io.readFile(filePath, 'utf8'); }
    catch (error) { if (error.code === 'ENOENT') return []; throw error; }
    let rows;
    try { rows = JSON.parse(raw); } catch { throw new Error('Scratchpad file is corrupt; it was left unchanged'); }
    if (!Array.isArray(rows)) throw new Error('Scratchpad has an invalid format');
    return rows.filter(row => row && typeof row.id === 'string' && typeof row.text === 'string');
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

  return Object.freeze({
    async list() {
      return (await read()).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    },
    save(note) {
      return mutate(async () => {
        if (!note || typeof note !== 'object') throw new Error('Invalid note');
        if (typeof note.text !== 'string' || note.text.length > MAX_LENGTH) throw new Error('Note is too long');
        const title = typeof note.title === 'string' ? note.title.trim().slice(0, 80) : '';
        const rows = await read();
        const now = new Date().toISOString();
        const existing = typeof note.id === 'string' ? rows.find(row => row.id === note.id) : null;
        if (existing) {
          existing.text = note.text;
          existing.title = title;
          existing.updatedAt = now;
          await write(rows);
          return existing;
        }
        if (rows.length >= MAX_NOTES) throw new Error(`The scratchpad holds up to ${MAX_NOTES} notes; delete one first`);
        const row = { id: randomUUID(), title, text: note.text, createdAt: now, updatedAt: now };
        await write([...rows, row]);
        return row;
      });
    },
    remove(id) {
      if (typeof id !== 'string' || id.length > 64) return Promise.resolve(false);
      return mutate(async () => {
        const rows = await read();
        const filtered = rows.filter(row => row.id !== id);
        if (filtered.length === rows.length) return false;
        await write(filtered);
        return true;
      });
    },
  });
}

module.exports = { createScratchpadStore, MAX_NOTES };
