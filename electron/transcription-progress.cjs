function createTranscriptionProgressParser(onMessage) {
  let pending = '';
  const emitLine = line => {
    const value = line.trim();
    if (!value) return;
    try {
      const parsed = JSON.parse(value);
      if (typeof parsed.progress === 'string') onMessage(parsed.progress.slice(0, 240));
      else onMessage(value.slice(0, 240));
    } catch {
      onMessage(value.slice(0, 240));
    }
  };
  return {
    push(chunk) {
      pending += String(chunk);
      const lines = pending.split(/\r?\n/);
      pending = lines.pop() || '';
      lines.forEach(emitLine);
      if (pending.length > 1000) {
        emitLine(pending.slice(-1000));
        pending = '';
      }
    },
    flush() {
      emitLine(pending);
      pending = '';
    },
  };
}

module.exports = { createTranscriptionProgressParser };
