// Opens the real floating bar, right-clicks it with a synthesised mouse click,
// and reports whether its menu opened and closed again on an outside click.
// Both clicks land on windows this script owns. Windows only.
// Usage: npx electron scripts/bench/bar-menu-check.cjs <shot.png>
const { app, BrowserWindow, Menu, screen } = require('electron');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { createRecordingIndicator } = require('../../electron/recording-indicator.cjs');
const { buildBarMenu } = require('../../electron/bar-menu.cjs');

const shot = process.argv[2] || '';
const log = [];
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
function ps(script) {
  return new Promise(resolve => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true }, (error, out) => resolve(String(out || '') + (error ? `ERR ${error.message}` : ''))));
}
const HEAD = "Add-Type -Namespace W -Name U -MemberDefinition '[DllImport(\"user32.dll\")] public static extern bool SetProcessDPIAware(); [DllImport(\"user32.dll\")] public static extern bool SetCursorPos(int x,int y); [DllImport(\"user32.dll\")] public static extern void mouse_event(uint f,uint x,uint y,uint d,System.UIntPtr e);'; [void][W.U]::SetProcessDPIAware();";
const move = p => `[void][W.U]::SetCursorPos(${p.x},${p.y});`;
const click = (down, up) => `[W.U]::mouse_event(${down},0,0,0,[UIntPtr]::Zero); Start-Sleep -Milliseconds 60; [W.U]::mouse_event(${up},0,0,0,[UIntPtr]::Zero);`;

app.whenReady().then(async () => {
  const picked = [];
  let menu = null;
  const indicator = createRecordingIndicator({
    BrowserWindow, screen, filePath: path.join(__dirname, '..', '..', 'dist', 'overlay.html'), preloadPath: path.join(__dirname, '..', '..', 'electron', 'indicator-preload.cjs'),
    onAction: action => {
      log.push(`action:${action}`);
      if (action !== 'menu') return;
      menu = Menu.buildFromTemplate(buildBarMenu({ mode: indicator.getMode(), language: 'en', languages: ['auto', 'en', 'hi'], microphones: [{ deviceId: 'a', label: 'Headset microphone' }, { deviceId: 'b', label: 'Webcam microphone' }], microphoneId: 'a', handlers: { start: () => picked.push('start'), hide: () => picked.push('hide') } }));
      menu.on('menu-will-show', () => log.push('menu-will-show'));
      menu.on('menu-will-close', () => log.push('menu-will-close'));
      log.push(`popup:${indicator.popupMenu(menu)}`);
    },
  });
  const { ipcMain } = require('electron');
  ipcMain.on('recording:indicator-action', (event, action) => indicator.handleAction(event.sender, action));
  const area = screen.getPrimaryDisplay().workArea;
  const helper = new BrowserWindow({ width: 320, height: 200, x: area.x + 60, y: area.y + 60, title: 'bar menu check', backgroundColor: '#223344' });
  await helper.loadURL('data:text/html,<body style="background:%23223344;color:white;font:16px sans-serif">Harvionyx bar menu check - closes by itself</body>');
  indicator.setMode('resting');
  await wait(1500);
  const bar = BrowserWindow.getAllWindows().find(win => win !== helper);
  const b = bar.getBounds();
  const start = screen.getCursorScreenPoint();
  const toPx = p => screen.dipToScreenPoint(p);
  const barPoint = toPx({ x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) });
  const hb = helper.getBounds();
  const helperPoint = toPx({ x: hb.x + 160, y: hb.y + 120 });
  log.push(`bar:${JSON.stringify(b)}`);
  await ps(`${HEAD} ${move(barPoint)}`);
  await wait(900);
  log.push(`hovered:${indicator.getHovered()} interactive:${indicator.isPointerInteractive()}`);
  // Right-click on the drag area, a little left of centre to miss the buttons.
  const b2 = bar.getBounds();
  const edge = toPx({ x: b2.x + 8, y: Math.round(b2.y + b2.height / 2) });
  await ps(`${HEAD} ${move(edge)} Start-Sleep -Milliseconds 250; ${click(8, 16)}`);
  await wait(1200);
  log.push(`after-right-click-drag-area:${log.includes('menu-will-show')}`);
  if (shot) {
    const r = toPx({ x: Math.max(area.x, b2.x - 260), y: Math.max(area.y, b2.y - 330) });
    await ps(`Add-Type -AssemblyName System.Drawing; ${HEAD} $bmp=New-Object System.Drawing.Bitmap 700,420; $g=[System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen(${r.x},${r.y},0,0,$bmp.Size); $bmp.Save('${shot.replace(/'/g, "''")}'); $g.Dispose(); $bmp.Dispose();`);
  }
  await ps(`${HEAD} ${move(helperPoint)} Start-Sleep -Milliseconds 200; ${click(2, 4)}`);
  await wait(1000);
  log.push(`closed-by-outside-click:${log.includes('menu-will-close')}`);
  // Second pass: right-click one of the buttons (not a drag area).
  const before = log.filter(item => item === 'menu-will-show').length;
  await ps(`${HEAD} ${move(barPoint)}`);
  await wait(900);
  const b3 = bar.getBounds();
  const centre = toPx({ x: Math.round(b3.x + b3.width / 2), y: Math.round(b3.y + b3.height / 2) });
  await ps(`${HEAD} ${move(centre)} Start-Sleep -Milliseconds 250; ${click(8, 16)}`);
  await wait(1200);
  log.push(`after-right-click-button:${log.filter(item => item === 'menu-will-show').length > before}`);
  try { menu?.closePopup(bar); } catch { /* ignore */ }
  await wait(300);
  await ps(`${HEAD} ${move(toPx(start))}`);
  log.push(`picked:${picked.join(',')}`);
  console.log(log.join('\n'));
  indicator.close();
  app.exit(0);
});
