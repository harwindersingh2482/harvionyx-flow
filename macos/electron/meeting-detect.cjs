// Spots a video meeting in the foreground window so Syllorbit can offer to take
// notes. Only the process name and window title are looked at, locally.
const RULES = [
  { app: 'Zoom', test: (proc, title) => proc === 'zoom' && /zoom meeting|zoom webinar|meeting$/i.test(title) },
  { app: 'Teams', test: (proc, title) => /^(ms-teams|teams)$/.test(proc) && /meeting|call with|\| call|in a call/i.test(title) },
  { app: 'Webex', test: (proc, title) => /^(webex|ciscocollabhost|webexmta|atmgr)$/.test(proc) || (/webex/i.test(title) && /meeting/i.test(title)) },
  { app: 'Google Meet', test: (proc, title) => /^(chrome|msedge|firefox|brave|opera|vivaldi|arc)$/.test(proc) && /(^meet\s*[-–]|google meet|meet\.google\.com)/i.test(title) && !/landing|home/i.test(title) },
  { app: 'Slack huddle', test: (proc, title) => proc === 'slack' && /huddle/i.test(title) },
];

function detectMeeting(foreground) {
  if (!foreground || typeof foreground.process !== 'string') return null;
  const proc = foreground.process.toLocaleLowerCase().replace(/\.exe$/, '');
  const title = typeof foreground.title === 'string' ? foreground.title : '';
  const rule = RULES.find(item => item.test(proc, title));
  return rule ? { app: rule.app, title: title.slice(0, 120) } : null;
}

function createMeetingDetector({ getForeground, notify, onAccept, isBusy = () => false, setIntervalFn = setInterval, clearIntervalFn = clearInterval, now = () => Date.now(), intervalMs = 6000, quietMs = 30 * 60 * 1000 }) {
  let timer = null;
  let running = false;
  const lastPrompt = new Map();

  async function check() {
    if (running || isBusy()) return null;
    running = true;
    try {
      const found = detectMeeting(await getForeground());
      if (!found) return null;
      const key = `${found.app}:${found.title}`;
      if (lastPrompt.has(key) && now() - lastPrompt.get(key) < quietMs) return null;
      lastPrompt.set(key, now());
      if (lastPrompt.size > 50) lastPrompt.delete(lastPrompt.keys().next().value);
      notify({ title: /meet|huddle/i.test(found.app) ? `${found.app} detected` : `${found.app} meeting detected`, body: 'Take notes with Syllorbit? Click to start.', found, onClick: () => onAccept(found) });
      return found;
    } catch { return null; }
    finally { running = false; }
  }

  return Object.freeze({
    setEnabled(enabled) {
      if (enabled && !timer) { timer = setIntervalFn(() => void check(), intervalMs); timer?.unref?.(); }
      else if (!enabled && timer) { clearIntervalFn(timer); timer = null; }
    },
    isEnabled: () => Boolean(timer),
    check,
  });
}

module.exports = { detectMeeting, createMeetingDetector };
