# Harvionyx Flow — Windows Desktop Acceptance

Run from a regular, non-elevated interactive Windows PowerShell session under the same user as Notepad. Do not use the Codex managed shell, a service session, or `--no-sandbox`.

## Prepare and launch

```powershell
Set-Location 'C:\Users\harwi\Downloads\wispr flow\harvionyx-flow'
Remove-Item Env:HARVIONYX_TEST_USER_DATA -ErrorAction SilentlyContinue
npm.cmd run verify:acceptance-build
npm.cmd run desktop
```

Prerequisites: installed project npm dependencies; `%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe`; physical microphone, Notepad, and an interactive desktop session. The acceptance build verifies x64 Electron/helper, runtime files, production pages/preloads, and `sandbox: true`; `desktop` launches without sandbox overrides. Verify the Harvionyx window is visible before continuing. Startup markers should include `main-entered`, `app.ready`, and `app.window-created`.

In **Diagnostics**, refresh checks and confirm Electron sandbox enabled; keyboard helper present/running; shortcut registered; microphone permission and at least one input device; Whisper runtime status; and Base in the downloaded-model list. If Base is absent, use the UI's explicit Download selected model action, wait for verification, refresh, and confirm `Base · downloaded` before transcription. Keep acceptance offline after Base is present.

## Acceptance sequence

For each case, write PASS only after observing it on the physical desktop. Record failures without retrying with a reduced security configuration.

1. **Secure startup:** launch with the command above. Confirm the React window renders, diagnostics say sandbox enabled, and helper/shortcut status is accurate. No `--no-sandbox` argument is permitted.
2. **Caps Lock initially ON:** turn Caps Lock on in Notepad, verify its state by typing, return focus to Notepad, hold Caps Lock while speaking for 10+ seconds, then release. Confirm recording starts once, elapsed time advances, audio saves, and Caps Lock remains on.
3. **Caps Lock initially OFF:** repeat with Caps Lock off. Confirm it stays off before, during, and after dictation.
4. **Physical audio and saved recording:** choose the intended microphone in Harvionyx, record speech, release/stop, confirm a non-empty recording appears, and play it to verify audible speech.
5. **Local Base transcription:** verify Base still shows downloaded, select the recording in React, click Transcribe, observe progress, and compare the displayed result with the spoken words. Confirm the result remains visible and the saved recording remains available if transcription fails.
6. **Notepad insertion and clipboard:** set a known caret in Notepad, dictate a new sentence, release, and confirm text is inserted without Harvionyx stealing focus. Beforeward, place representative text (and formatted content where supported) on the clipboard; after insertion, paste elsewhere and compare content/formatting to the original. Also test Copy Text from the result and verify the pasted transcript.
7. **Stop, cancel, and recovery:** use the floating indicator's Stop and verify the recording is saved and continues through configured transcription/insertion. Repeat with Cancel and verify no completed recording is added and the microphone releases. Then record again successfully. Test a denied permission or unplugged device if practical; restore permission/device and confirm recovery.
8. **Failure preservation:** with a saved original recording and visible transcript, trigger a failed transcription/rewrite or insertion where practical. Confirm the saved audio and original transcript remain visible; errors are clear and no result is silently discarded.
9. **Shutdown and cleanup:** close the app while idle and during a recording. Confirm indicator and helper stop, the microphone is released, and no worker/helper child remains. Note whether partial audio was retained.
10. **Diagnostics export:** use Diagnostics → Export diagnostic log. Inspect the exported JSONL and confirm it contains only operational metadata: no transcript text, audio contents/paths, API keys, personal instructions, or raw exception messages.

## Test record

- Operator / date and time:
- Windows build / architecture:
- Electron version:
- Microphone / model:
- Diagnostic export path (reviewed for sensitive data):
- Overall result: **PENDING**

| Check | Result / evidence |
|---|---|
| Secure launch and sandbox | PENDING |
| Caps Lock ON: hold / release / state restored | PENDING |
| Caps Lock OFF: hold / release / state restored | PENDING |
| Microphone capture, saved playback, resource cleanup | PENDING |
| Base-model React → Electron → worker transcription | PENDING |
| Notepad insertion and clipboard preservation | PENDING |
| Stop / cancel / failure recovery and transcript preservation | PENDING |
| Shutdown cleanup | PENDING |
| Diagnostic export reviewed | PENDING |

Automated tests and mocked Windows/Electron APIs are not desktop acceptance evidence. Do not mark this checklist complete until each relevant physical test has been performed.

## Execution record — 2026-11-19 (latest desktop session)

| Check | Result | Evidence / limitation |
|---|---|---|
| Secure renderer reload with CSP and built overlay | **PASS** | Reloaded the visible Harvionyx window after the CSP/overlay changes; React rendered, DevTools reported no console errors and “No Issues.” |
| Diagnostics snapshot | **PASS** | Visible panel reported Electron 40.10.6 x64, sandbox enabled, x64 helper running, CapsLock hold shortcut registered, microphone permission granted with 5 devices, Whisper 1.2.1 ready and Base downloaded. |
| Saved recording list | **PASS** | Three saved WebM recordings were visible in React. |
| Playback control | **PASS (toggle only)** | Clicked a saved recording's Play; the control changed to Pause. Clicked Pause and it returned to Play. Full playback completion and audible verification were not observed. |
| Recording cancellation | **PASS** | Started a real microphone capture; UI reached `recording` with elapsed time advancing to 5 seconds. Cancel returned to `cancelled`/capture inactive, did not add a recording, and left prior recordings/transcript visible. |
| UI → Electron → worker → React transcription | **PASS** | Clicked Transcribe on an existing saved recording with Base listed downloaded. UI displayed the detected language and actual transcript; matching history entry appeared. A cancel click arrived after this short job had already completed, so transcription cancellation is **NOT TESTED**. |
| Transcription progress presentation | **FAIL, fixed in source** | The active UI briefly rendered the worker's JSON progress object as literal text. Added a line-buffered JSON progress parser and regression tests. Build/tests pass; the updated main process could not be relaunched from this managed command session to re-observe the live status text. |
| Diagnostic export | **PASS** | Exported `C:\Users\harwi\Downloads\Harvionyx-Flow-Acceptance-2026-11-19.jsonl` (8,241 bytes, 66 JSONL events). Structural review found no transcript field, API key/token/secret fields, audio payload, or Documents/Desktop paths. |
| Secure app restart after rebuilt code | **FAIL (launch attempt)** | After closing the app to release the helper binary, `npm run desktop` exited 1 with no Electron diagnostic output and no window. A direct Electron command also returned without a window. Event Viewer access was denied by the managed environment. No sandbox workaround was used. The earlier already-running window had rendered with sandbox enabled. |
| Physical speech, >=10 seconds | **NOT TESTED** | No controlled known phrase was spoken during this acceptance pass. The observed capture test was used only to verify start/cancel state. |
| Caps Lock initially ON/OFF and state restoration | **NOT TESTED** | The UI exposes the registered helper and hold mode, but this computer-use interface cannot hold/release the physical Caps Lock key. |
| Automatic insertion into Notepad; punctuation/paragraphs/repeated dictation | **NOT TESTED** | Earlier diagnostic events showed `text.insert.success`, but the target was not confirmed as Notepad. No controlled Notepad insertion was performed in this pass. |
| Clipboard preservation before/after insertion | **NOT TESTED** | A previous blank-tab sentinel round-trip verified ordinary Notepad copy/paste; it does not verify clipboard preservation during app insertion. |
| Microphone interruption, recovery and permission denial | **NOT TESTED** | Permission was granted and five devices were listed; no permission toggle or device unplug was performed. |
| Shutdown during active recording / worker cleanup | **NOT TESTED** | App was closed only after the test recording had been cancelled and transcription had completed. No in-flight worker or capture cleanup was verified. |
| Full acceptance | **NOT PASSED** | Physical keyboard, controlled voice, Notepad insertion and clipboard preservation remain outstanding. The latest built app also needs a fresh secure interactive launch before verifying the progress fix. |

The latest validation run preserved the sandbox and dependency locks. See `IMPLEMENTATION_STATUS.md` for commands and test counts.

## User-reported dictation result — 2026-11-19

- **PASS (user-reported, ChatGPT field only):** the user dictated text into the active ChatGPT input using the new app and reported, “Yeah, it's working good.” This supports global insertion into the currently focused field. It is not an independently observed Notepad test and does not establish Caps Lock ON/OFF restoration, clipboard preservation, punctuation fidelity, or full desktop acceptance.

## Attempt record — 2026-11-19

- Desktop app/window: **not running** in the interactive Windows app inventory when this attempt began.
- Base model: **not found** in `%APPDATA%\harvionyx-flow\models\models--Systran--faster-whisper-base\snapshots` with both `config.json` and `model.bin` present.
- Physical microphone, Caps Lock, transcription, Notepad insertion, clipboard and cleanup: **not tested**.
- Reason: the documented launch requires `npm run desktop` from normal PowerShell. The Windows computer-use policy forbids automating terminal applications/commands through the UI, while the managed shell is not the requested normal desktop launch context. No insecure or alternate launch method was used.
- All acceptance rows remain **PENDING**. Run the launch commands above in normal PowerShell, then resume this checklist in the visible application.

## Renderer blank-screen bug retest — 2026-11-19

- Captured the renderer's DevTools error from the user's blank-screen run: `Uncaught Error: Invalid recording duration` in the recording-duration effect.
- Rebuilt the timer fix and launched the secure app from the interactive desktop. The React UI rendered; diagnostics showed Electron sandbox enabled, helper running, microphone permission granted, five input devices listed, Whisper 1.2.1 ready, and Base downloaded.
- The diagnostic event log recorded two completed recording/transcription/insertion cycles (timestamps 00:37–00:38 UTC): `starting` → `recording` → `stopping` → `processing` → `completed`, followed by `text.insert.success`. The UI showed saved recordings, Base transcription history, and the returned transcript. This verifies the visible renderer and successful local path for those observed sessions; the foreground target was not confirmed as Notepad, and clipboard preservation was not tested.
- After the live retest, a restrictive renderer CSP and packaged overlay-path correction were built and passed static acceptance checks. The user-active app window was not reloaded after those last two changes; their live runtime behavior remains unverified.
- Full Windows acceptance remains **PENDING**. No Caps Lock ON/OFF restoration, deliberate permission-denied path, clipboard preservation, Notepad-specific insertion, or full shutdown cleanup acceptance is claimed.

## Packaging check — 2026-11-19

- **Packaging prerequisites:** PASS in the supplied PowerShell run. Electron 40.10.6 remains locked at the existing version and is now in `devDependencies`; electron-builder 26.18.1 and PyInstaller 6.22.3 are present.
- **Acceptance build:** PASS during `npm.cmd run package:windows`; x64 helper, Electron runtime assets, renderer CSP, packaged overlay and default sandbox checks passed.
- **Bundled Whisper worker:** PASS; PyInstaller produced the onedir worker and verified its runtime/native DLL files.
- **Installer build:** FAIL; electron-builder stopped at `getaddrinfo ENOTFOUND github.com` while obtaining its packaging dependency. No setup EXE was generated.
- **Install/uninstall/data preservation:** NOT TESTED; requires a produced installer.
- **Desktop feature acceptance:** no new physical checks were run for this packaging attempt; the keyboard/microphone/Notepad/clipboard rows above remain as previously recorded.

To retry when GitHub DNS/network access works, run from a normal PowerShell window:

```powershell
Set-Location 'C:\Users\harwi\Downloads\wispr flow\harvionyx-flow'
npm.cmd run package:windows
```

Expected setup artifact after a successful build: `release\Harvionyx-Flow-0.1.0-x64-Setup.exe`.

## Installer artifact check — 2026-11-19

- `npm.cmd run package:windows` completed successfully after `github.com` DNS/TCP connectivity was confirmed.
- **Packaging build: PASS.** Artifact: `release\Harvionyx-Flow-0.1.0-x64-Setup.exe` (173,951,648 bytes). SHA-256: `0AE0B31FF461B16072B9C50B922B39D6E2E79C4D06BF243259BB130D0D25EC`.
- Valid NSIS PE container; unsigned (`Authenticode: NotSigned`). The packaged app is x64; the NSIS setup stub reports PE machine `0x014C`.
- Required files verified in `release\win-unpacked`: `Harvionyx Flow.exe`, `resources\HarvionyxKeyboardHook.exe`, and `resources\whisper\HarvionyxWhisperWorker.exe`.
- **Clean install, first launch, model handling, settings persistence, uninstall and data preservation: NOT TESTED.** Physical acceptance rows above retain their existing statuses.

## Spoken AI command mode acceptance — 2026-11-19

- Automated checks: **PASS**, JavaScript 19 files / 57 tests; Python 5 tests; production TypeScript/Vite build and x64 keyboard helper build pass.
- New setting defaults off: enable **Enable AI command mode (Shift+Caps Lock)** in Dictate settings. Keep shortcut mode on **Hold Caps Lock** and select a saved AI provider/model.
- Expected workflow after installing the refreshed build: focus a text field; hold Shift and tap Caps Lock, then release both; dictate a request; hold Shift and tap Caps Lock again to finish. Expected: saved audio and raw local transcript remain in history, selected provider produces final requested content, and final text is inserted into the focused field. Caps Lock alone continues regular hold-to-dictate.
- The current installed installer predates this change. A refreshed package attempt in the managed execution environment failed at GitHub DNS (`getaddrinfo ENOTFOUND github.com`) after static build/worker checks passed. Rebuild from normal PowerShell when its previously verified GitHub connection is available:

```powershell
Set-Location 'C:\Users\harwi\Downloads\wispr flow\harvionyx-flow'
npm.cmd run package:windows
```

- Physical hotkey, real provider generation, focused-field insertion, Caps Lock ON/OFF restoration, and clean install of the refreshed package: **NOT TESTED**.

## Refreshed AI command installer artifact — 2026-11-19

- User-side normal PowerShell run reached the NSIS target; the pasted log omitted the final process result. Artifact and blockmap were subsequently verified with updated timestamps.
- Refreshed setup artifact: `release\Harvionyx-Flow-0.1.0-x64-Setup.exe` (173,951,872 bytes), SHA-256 `284400AA94F77D27871222111EDFE1F529A479988C154DF4B27DE5DA5BBB4DC6`, unsigned.
- New unpacked `app.asar` contains the AI command mode UI and handler strings, confirming the new feature is bundled.
- Physical acceptance and installation/upgrade of this refreshed artifact remain **NOT TESTED**.

## Separate-page branding UI — 2026-11-19

- JavaScript/UI regression tests: **PASS**, 20 files / 60 tests. Python suite: **PASS**, 5 tests. Acceptance build: **PASS** (native helper, TypeScript/Vite, CSP, runtime assets and default sandbox).
- The UI now uses separate Dictate, Recordings, History, Settings, and Diagnostics pages. Appearance, language, vocabulary, local model, and AI provider controls are all in Settings.
- Light theme uses white, black, and gray. Dark theme uses near-black with cobalt accents. Provided horizontal and voice logos are used in the sidebar and dictate panel.
- React/jsdom navigation tests passed. Live Electron visual test and user-side install are **NOT TESTED**.
- To generate a refreshed installer in normal PowerShell after GitHub connectivity is available:

```powershell
Set-Location 'C:\Users\harwi\Downloads\wispr flow\harvionyx-flow'
npm.cmd run package:windows
```

- The existing installed version will retain its current UI until the refreshed Setup.exe is built and installed.

### Branding regression check (2026-11-19)

After the latest branding update, confirm the centered H/microphone mark appears in the Dictate card, the supplied full wordmark is aligned in the sidebar, the window and taskbar use the new mark, and the shortcut/Start-menu icon matches it. The UI build has passed; installed-shell icon appearance remains NOT TESTED until a refreshed installer is built and installed.

### Windows icon contrast check (2026-11-19)

The supplied black mark needs an opaque white tile to remain visible on Windows dark surfaces. The corrected `build/icon.ico` now has a white backing. Install an updated Setup.exe, then verify the app icon in Start/search and the taskbar. The build verifier checks that the icon and both favicons have opaque corners. Physical shell verification is still NOT TESTED.

### Application icon artwork update (2026-11-19)

Use the user-supplied `Flowing Voice H Emblem.png` for the Windows app icon and favicon only. The in-app company wordmark and Dictate mark are intentionally unchanged. The generated ICO has an opaque white backing and seven sizes. Install a freshly built Setup.exe to inspect it in Start/search and the taskbar; the updated installed icon is not yet physically verified.

### User-supplied final app icon set (2026-11-19)

The supplied `Harvionyx.ico` is now the application icon. Light/dark 1024px icon art is resized for the corresponding favicon variants. The app's sidebar and Dictate marks are unchanged. A fresh Setup.exe is required to see the new icon in Windows shell surfaces; physical shell verification is NOT TESTED.

### AI command silence and emoji check (2026-11-19)

1. In Settings, choose the AI command auto-stop timeout (default 3 seconds; available 2/3/5 seconds or manual).
2. Enable AI command mode on Dictate and select a saved provider. Focus a test text field, tap Shift+Caps Lock, speak a request such as “Write a short thank-you note and finish with a red heart,” then stop speaking. After the configured silence, confirm it saves/transcribes, rewrites, and inserts without a second shortcut. Manual Shift+Caps stop and Cancel should still work.
3. To test local emoji replacements, transcribe or dictate “red heart”, “laughing face”, or “thumbs up”. Expected: ❤️, 😂, 👍. Confirm ordinary “I love this” remains words. Toggle **Convert spoken emoji phrases** off and repeat.
4. Acceptance status: simulated phrase and silence detector tests PASS; physical mic silence detection and real provider-to-Notepad command remain NOT TESTED in this run. User confirmed Medium is installed; this run did not redownload it.
