// Harvionyx Flow browser extension: options page (pairing).
const BRIDGE = 'http://127.0.0.1:47821';
const field = document.getElementById('token');
const status = document.getElementById('status');

async function test(token) {
  if (!token) return 'Paste the pairing code first.';
  let response;
  try { response = await fetch(`${BRIDGE}/v1/ping`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(5000) }); }
  catch { return 'Saved, but Harvionyx Flow is not running on this PC. Open the app and click Save and test again.'; }
  if (response.status === 401) return 'That code does not match. Copy it again from Harvionyx Flow → Settings.';
  if (!response.ok) return 'Harvionyx Flow did not accept the request. Update the app and try again.';
  return 'Connected. Select text on any page, right-click and choose Harvionyx Flow.';
}

chrome.storage.local.get('token').then(saved => { if (typeof saved.token === 'string') field.value = saved.token; });

document.getElementById('save').addEventListener('click', async () => {
  const token = field.value.trim();
  status.textContent = 'Checking…';
  await chrome.storage.local.set({ token });
  status.textContent = await test(token);
});
field.addEventListener('keydown', event => { if (event.key === 'Enter') document.getElementById('save').click(); });
