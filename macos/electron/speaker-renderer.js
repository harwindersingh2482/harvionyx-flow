// Plays speech pieces one after another without gaps or overlaps.
(() => {
  let context = null;
  let token = 0;
  let nextTime = 0;
  let ending = false;
  const playing = new Set();

  function clear() {
    for (const source of playing) { source.onended = null; try { source.stop(); } catch { /* not started */ } }
    playing.clear();
    nextTime = 0;
    ending = false;
  }

  function enqueue(command) {
    const samples = command.samples instanceof Float32Array ? command.samples : new Float32Array(command.samples || []);
    if (!samples.length) return;
    if (command.token !== token) { clear(); token = command.token; }
    if (!context) context = new AudioContext();
    if (context.state === 'suspended' && !paused) void context.resume();
    const buffer = context.createBuffer(1, samples.length, Number(command.sampleRate) || 24000);
    buffer.copyToChannel(samples, 0);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    const startAt = Math.max(context.currentTime + 0.06, nextTime);
    nextTime = startAt + buffer.duration + Math.max(0, Math.min(1, Number(command.gap) || 0));
    const mine = token;
    playing.add(source);
    source.onended = () => {
      playing.delete(source);
      if (mine !== token) return;
      window.speaker.emit('chunk-ended', mine);
      if (ending && playing.size === 0) { ending = false; window.speaker.emit('drained', mine); }
    };
    source.start(startAt);
  }

  let paused = false;
  window.speaker.onCommand(command => {
    if (!command || typeof command !== 'object') return;
    if (command.type === 'enqueue') enqueue(command);
    else if (command.type === 'end') { if (command.token !== token) return; if (playing.size === 0) window.speaker.emit('drained', token); else ending = true; }
    else if (command.type === 'pause') { paused = true; if (context) void context.suspend(); }
    else if (command.type === 'resume') { paused = false; if (context) void context.resume(); }
    else if (command.type === 'stop') { clear(); token = 0; paused = false; if (context && context.state === 'suspended') void context.resume(); }
  });
})();
