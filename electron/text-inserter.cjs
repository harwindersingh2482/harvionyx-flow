function createTextInserter({ clipboard, sendPaste, sendCopy = null, wait = ms => new Promise(resolve => setTimeout(resolve, ms)), restoreDelayMs = 500, copyTimeoutMs = 600, copyPollMs = 30 }) {
  let queue = Promise.resolve();

  function snapshotClipboard() {
    const formats = clipboard.availableFormats();
    return formats.map(format => [format, Buffer.from(clipboard.readBuffer(format))]);
  }

  function restoreClipboard(snapshot) {
    clipboard.clear();
    for (const [format, buffer] of snapshot) clipboard.writeBuffer(format, buffer);
  }

  async function perform(text, checkTarget) {
    if (typeof text !== 'string' || !text.trim() || text.length > 1000000) throw new Error('Invalid text for insertion');
    if(checkTarget)await checkTarget(performCapture);
    const snapshot = snapshotClipboard();
    let operationError;
    try {
      clipboard.writeText(text);
      await sendPaste();
      await wait(restoreDelayMs);
    } catch (error) {
      operationError = error;
    }
    let restoreError;
    try {
      restoreClipboard(snapshot);
    } catch (error) {
      restoreError = error;
    }
    if (restoreError) throw new Error(`Text insertion finished but clipboard restoration failed: ${restoreError.message}`);
    if (operationError) throw operationError;
    return { inserted: true };
  }

  // Copies the current selection of the foreground application without
  // permanently changing the user's clipboard. Returns '' when nothing is
  // selected (the clipboard stays empty after Ctrl+C).
  async function performCapture({ lineCopyEditor = false } = {}) {
    if (typeof sendCopy !== 'function') return '';
    const snapshot = snapshotClipboard();
    let text = '';
    try {
      clipboard.clear();
      await sendCopy();
      for (let waited = 0; waited <= copyTimeoutMs; waited += copyPollMs) {
        const value = clipboard.readText();
        if (value) { text = value; break; }
        await wait(copyPollMs);
      }
    } catch {
      text = '';
    }
    try { restoreClipboard(snapshot); } catch { /* best effort; the selection text is still returned */ }
    // Editors such as VS Code copy the whole current line when nothing is
    // selected. There a lone line ending in a newline is treated as "no
    // selection" so the AI result is not pasted as a duplicate line. In other
    // apps the same shape is a real selection (a triple-clicked paragraph).
    if (lineCopyEditor && /^[^\n]*\r?\n$/.test(text)) return '';
    if (!text.trim() || text.length > 100000) return '';
    return text;
  }

  function enqueue(action) {
    const result = queue.then(action);
    queue = result.catch(() => undefined);
    return result;
  }

  return Object.freeze({
    insert: (text, checkTarget) => enqueue(() => perform(text, checkTarget)),
    captureSelection: options => enqueue(() => performCapture(options)),
  });
}

// Older Windows helpers return only the process and title.
function sameDestination(expected, current) {
  return Boolean(expected?.process && current && expected.process === current.process &&
    expected.title === current.title && (!expected.windowId || expected.windowId === current.windowId) &&
    (!expected.fieldId || expected.fieldId === current.fieldId));
}

module.exports = { createTextInserter, sameDestination };
