function configureWindowsLogin({ app, settings, platform = process.platform }) {
  if (platform !== 'win32' || typeof app?.setLoginItemSettings !== 'function') return false;
  const appPathArgument = app.isPackaged === false && typeof app.getAppPath === 'function' ? [app.getAppPath()] : [];
  app.setLoginItemSettings({
    openAtLogin: settings.launchAtLogin,
    args: settings.launchAtLogin ? [...appPathArgument, '--hidden'] : [],
  });
  return true;
}

function isHiddenStartup({ app, argv = process.argv, platform = process.platform }) {
  if (platform !== 'win32') return false;
  // Electron exposes wasOpenedAtLogin only on macOS. On Windows we set this
  // explicit argument in the per-user Run entry and detect it in argv.
  return Array.isArray(argv) && argv.includes('--hidden');
}

module.exports = { configureWindowsLogin, isHiddenStartup };
