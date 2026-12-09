# Rebrand notes: Harvionyx Flow is now Syllorbit

Product name: **Syllorbit**. Attribution: **by Harvionyx**. Tagline: *Your voice, in motion.* Website: https://harvionyx.com.

## What changed

Everything a person sees: window titles, tray, menus, notifications, settings, error messages, accessibility labels, the floating bar, the browser extension's menu entry, the installer and uninstaller, Start menu and Installed Apps entries, icons and installer artwork, export and backup file names, README and release notes for 1.0.0.

## What deliberately did not change

These identifiers are internal. Renaming them would break upgrades, data access or pairing, so they keep their old names.

| Identifier | Where | Why it stays |
| --- | --- | --- |
| `appId: com.harvionyx.flow` | `electron-builder.yml` | Windows treats a new id as a different application; upgrades would install side by side. |
| package `name: harvionyx-flow` | `package.json` | Determines the default data folder name and update paths. |
| `HarvionyxKeyboardHook.exe`, `HarvionyxWhisperWorker` | native helper and Python worker | Referenced by path from the app and build scripts. |
| `HARVIONYX_*` environment variables | scripts, tests | Used by existing build and test tooling. |
| `window.flow`, IPC channel names | preload and renderer | Internal API surface. |
| Extension context-menu id `flow` | `browser-extension/background.js` | Existing paired extensions rely on it. |
| Update-check repository | `electron/main.cjs` | Points at the existing releases location. |
| Copyright line in `LICENSE` | `LICENSE` | Legitimate copyright notice. |
| Old release notes and old installers in `release/` | `release-notes/`, `release/` | Historical record. |

References to "Harvionyx Flow" that remain in code are intentional: they detect or describe the earlier installation (migration, the "Import from an earlier Harvionyx Flow installation" option, the installer's upgrade detection).

## Data migration

- Runs automatically at first start of Syllorbit, before any window opens. Implemented in `electron/data-migration.cjs`, tested in `tests/data-migration.test.ts`.
- Copies the earlier data into the Syllorbit data folder. The earlier folder is only read. It is never changed or deleted, so it is the backup.
- Versioned and idempotent: a marker records the completed migration; running it again does nothing.
- Interruption-safe: data is copied to a temporary location and moved into place only when complete; an interrupted run restarts cleanly.
- Existing users see a one-line notice, "Harvionyx Flow is now Syllorbit", with **Review setup** and **Got it**. They are not sent through setup.

## Not rebranded yet

- The `macos/` source tree (the macOS port) carries the Syllorbit name, icons and version 1.0.0, but **not** the setup wizard, the new interface, backup and restore, or the retention controls. Those were built in the Windows tree only. The Mac app keeps its existing data folder, so no migration is needed there.
- The GitHub repository was renamed from `harvionyx-flow` to `syllorbit`. GitHub redirects the old address, so update checks in installed copies of Harvionyx Flow keep working.
