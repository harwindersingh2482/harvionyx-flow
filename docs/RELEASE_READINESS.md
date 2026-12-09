# Release readiness: Syllorbit 1.0.0

Date: 9 December 2026.

## Verdict

**Ready for internal testing. Not ready for public distribution.**

Two things block a public release, and neither is a code defect:

1. **Third-party licence obligations.** The packaged build contains GPL components (eSpeak NG in two places, x264 and x265 inside PyAV) and NVIDIA and Intel runtime libraries whose redistribution terms have not been met. See `docs/LICENSING_REVIEW.md`. These need a decision from Harvionyx.
2. **Unsigned binaries.** Windows SmartScreen will warn on the installer. Signing needs a certificate.

Nothing has been published, committed or pushed. No existing release was overwritten.

## Test results

All results below are from runs on 9 December 2026 on Windows 11.

| Check | Result |
| --- | --- |
| Unit and component tests (`npm test`) | 152 files, 1,304 tests, all passed |
| Type check (`npx tsc --noEmit`) | Clean |
| Python worker tests (`python -m unittest discover -s python -p "test*.py"`) | 21 tests, all passed |
| Production build (`npm run build`) | Succeeds |
| Acceptance build check (`npm run verify:acceptance-build`) | Passes |
| Setup wizard, fresh profile, real app | All ten steps reached in order; finishing writes `onboarding.json` with status `complete`; no console errors. Run in light and dark. |
| Migration from an earlier Harvionyx Flow folder | Covered by `tests/data-migration.test.ts` and checked in the app on a copied test profile |
| Windows installer | See "Installer" below |

### Not tested

- **Trial dictation and model download inside the wizard.** The screens were reached and render correctly, but speaking into a microphone and downloading a model were not automated.
- **Installing the new installer over a real Harvionyx Flow install.** Migration was tested with test folders, not by running the installer on a machine with the old version installed.
- **macOS on a real Mac.** The Mac tree's 617 tests pass and its interface builds on Windows; the DMG is built by GitHub Actions and has not been run by hand on a Mac.
- **The older end-to-end scripts** (`tests/electron-cdp.e2e.cjs`, `tests/electron.e2e.cjs`) were not updated or re-run.
- **Screenshots of the installer pages.** Not captured.

### One acceptance rule was adjusted

`scripts/verify-acceptance-build.ps1` checks that the app icon and favicons have an opaque tile behind the mark by sampling one pixel near the top edge. The Syllorbit brand-kit icons have a tile with a slightly larger transparent margin than the old icon, so the sample point moved from 4% down to 10% (icon) and 15% (favicons). The rule itself, an opaque tile behind the mark, is unchanged and still enforced.

## Screenshots

Real captures from the running app, not mock-ups.

- Before: `docs/screenshots/before/`
- After: `docs/screenshots/after/` — every wizard step, Home, each page and each Settings category in light and dark (`light-*`, `dark-*`), and the floating bar states (`bar-*`).

The floating bar's hover, recording, command and processing states were set directly on the real overlay window for the capture, since they otherwise need live audio.

## Build instructions

Requirements: Windows 10 or 11 x64, Node.js 20 or later (built here with 24.17), Python 3.11 with the worker's dependencies, and the .NET Framework C# compiler that ships with Windows (`csc.exe`).

```powershell
npm install
```

```powershell
npm test
```

```powershell
npm run package:windows
```

The installer is written to `release\`. To run the app from source with a throwaway profile, set `HARVIONYX_TEST_USER_DATA` to an empty folder first so your real data is not touched.

## Rollback

Migration only reads the earlier `harvionyx-flow` data folder. It is never modified or deleted.

1. Uninstall Syllorbit. The uninstaller leaves your data in place (`deleteAppDataOnUninstall: false`).
2. Install the previous Harvionyx Flow installer.
3. It opens with the data it had before the upgrade.

Anything dictated in Syllorbit after the upgrade lives in the `Syllorbit` data folder and will not appear in the old app. To carry it back, export a backup from Settings, Data Management before uninstalling.

To undo the source changes, restore the project folder from the copy taken before this work. The project is not a git repository, so there is no commit to revert to.

## Remaining issues

| Issue | Impact |
| --- | --- |
| Licence obligations unresolved | Blocks public distribution |
| Unsigned installer and executables | SmartScreen warning |
| Wispr Flow import not implemented | Shown as unavailable in the app. No verified export format was available |
| macOS build has the new name only | The Mac app is called Syllorbit but has the earlier interface: no setup wizard, backup and restore, or retention controls |
| Home page not restructured | It shows readiness, the shortcut and microphone count, but has no separate recent-activity list or quick-access row |
| Internal names kept | `com.harvionyx.flow`, `HarvionyxKeyboardHook.exe`, `HarvionyxWhisperWorker` and `HARVIONYX_*` variables stay, so upgrades keep working. Listed in `docs/REBRAND_NOTES.md` |
| No application lock, no encryption at rest | Stated in Settings; only API keys are encrypted |
| `known-speech.wav` provenance | Unconfirmed, see the licensing review |
