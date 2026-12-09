# Licensing review: is Syllorbit ready to distribute?

Audit date: 9 December 2026. Scope: the Windows x64 build, version 0.8.0, as found in `release/win-unpacked` and `python/dist/HarvionyxWhisperWorker`. The macOS tree was not reviewed.

**This is an engineering review, not legal advice.** It records what ships and what each licence says on its face. The questions marked as the owner's decision need a decision from Harvionyx, ideally with a lawyer who handles open-source licensing.

## Verdict

**Not ready for public distribution.** The installer contains GPL-licensed code in three places and currently meets none of the GPL's conditions for it: no source is offered, most licence texts are missing, and the app is described everywhere as simply "MIT". It also contains proprietary NVIDIA and Intel binaries whose redistribution terms have not been checked, and every executable is unsigned.

None of this requires changing the licence of Harvionyx's own source code. MIT is compatible with the GPL, so the source can stay MIT whichever option is chosen below. What has to change is how the *installer* is described and what accompanies it.

The component inventory and per-licence obligations are in `THIRD_PARTY_NOTICES.md`. Licence texts are in `licenses/`.

## 1. Findings that differ from the earlier review

The earlier review in `C:\workspace\FlowReview` identified `@echogarden/espeak-ng-emscripten` (GPL-3.0) and `@breezystack/lamejs` (LGPL-3.0) from lockfile metadata. Both are confirmed. Inspecting the actual files adds four things it did not find:

1. **A second copy of eSpeak NG ships inside `phonemizer`.** The package is labelled Apache-2.0, but `dist/phonemizer.cjs` contains eSpeak NG compiled with Emscripten (it exports `eSpeakNGWorker` and the `espeak_*` functions). `kokoro-js` depends on it for English speech. Removing `@echogarden/espeak-ng-emscripten` alone would not remove GPL code from the app.
2. **The PyAV wheel bundles x264 and x265 (GPL).** `avcodec-62` imports both DLLs. The FFmpeg DLLs describe themselves as "LGPL version 3 or later" and their configure line has no `--enable-gpl`, which does not match the presence of those libraries. The speech-recognition worker therefore carries a GPL combination of its own.
3. **An NVIDIA cuDNN DLL is in the installer.** `ctranslate2/cudnn64_9.dll` comes from the CTranslate2 wheel and is copied into `resources/whisper`. The GPU pack is not the only route by which NVIDIA code reaches users.
4. **Several required notices are absent from the build**, not merely hard to find: Python's licence, ONNX Runtime's licence and third-party notices, CTranslate2's MIT notice, and every licence for the 25 DLLs in `av.libs`.

## 2. The central question: does GPL-3.0 eSpeak NG bind the whole app?

### The facts

- `electron/speech-engine.cjs` starts `electron/speech-worker.cjs` as an Electron utility process: a separate operating-system process from the main app, exchanging messages with it.
- Inside that process, `speech-worker.cjs` does `await import('@echogarden/espeak-ng-emscripten')`, creates an `eSpeakNGWorker`, and calls `set_voice` and `synthesize_ipa` directly. That is an in-process function-call relationship with a WebAssembly module.
- The same process loads `kokoro-js`, which loads `phonemizer` with its embedded eSpeak NG and calls it the same way.
- Everything is delivered as one installer. The eSpeak files sit in `app.asar` and `app.asar.unpacked` beside the rest of the app.
- Both eSpeak copies are unmodified upstream builds.

### Position A: the speech worker is a combined work (the Free Software Foundation's reading)

The FSF's published view is that a program which loads a GPL library into its own address space and calls its functions forms a single work with it, whether the linking is static, dynamic, or a plug-in loaded at run time. The form of the library does not matter: a WebAssembly module imported by Node is linked into the process as much as a DLL is. On this reading:

- `speech-worker.cjs`, `kokoro-js`, `phonemizer`, `@huggingface/transformers`, `onnxruntime-node` and eSpeak NG together are one work, and that work may only be distributed under GPL-3.0 terms.
- This is achievable for most of it, since MIT and Apache-2.0 code may be included in a GPL-3.0 work.
- It is a problem for any proprietary library loaded into the same process. `onnxruntime-node` ships `DirectML.dll` (Microsoft, proprietary) in the same folder as `onnxruntime.dll`. Whether it is loaded into the speech worker when the device is set to `cpu` was not tested.

### Position B: how far the combined work extends

The GPL does not reach separate programs that merely travel together. GPL-3.0 section 5 calls this an "aggregate": separate and independent works, not by their nature extensions of the covered work, and not combined with it to form a larger program. The FSF's guidance treats programs communicating through pipes, sockets or command-line arguments as normally separate, unless they exchange complex internal data structures so intimately that they are really one program.

- **For separateness:** the speech worker is its own process. The main app sends it text and receives audio samples. The app works without it; dictation does not depend on read-aloud.
- **Against separateness:** the worker is not an independent product. It is Syllorbit's own file, written for this app, shipped in the same archive, started only by this app, and it exists to provide a headline feature. A court or the copyright holders could view it as part of one larger program.

The honest summary: it is reasonably arguable that the GPL covers the speech worker and not the rest of Syllorbit, but that argument is not settled law and the current packaging does nothing to support it. The worker is not labelled, licensed or documented as a separate GPL program.

### Position C: no combined work at all

Some lawyers argue that calling an unmodified library through its public interface does not create a derivative work under copyright law, so only the library's own files carry GPL duties. This has little court authority either way and is contrary to the stated view of the eSpeak NG licence's steward. Relying on it is the highest-risk choice.

### What is true under every position

Even on the most favourable reading, Harvionyx distributes two copies of eSpeak NG and must, for those files: ship the GPL-3.0 text, keep the notices, and provide the complete Corresponding Source or a valid written offer. **None of that happens today**, apart from the `COPYING` file that happens to sit inside one of the two packages. So the current build is out of compliance regardless of how the combined-work question is answered.

### Options — the owner must choose

**Option 1: distribute the installer under GPL-3.0-compatible terms.**
Keep the MIT `LICENSE` on Harvionyx's own source. State clearly that the compiled, packaged application is conveyed under GPL-3.0-or-later because it includes eSpeak NG. Publish the complete Corresponding Source for every release: the app's source and build scripts, plus the exact source of the GPL components.
- Effect: recipients may redistribute and modify the whole app under the GPL. Nobody, including Harvionyx, may ship this build as closed source.
- Remaining work: resolve the proprietary libraries that would sit inside a GPL work (`DirectML.dll` in the speech worker; see section 3 for the transcription worker).
- This is the lowest-risk route if the project is meant to be open source anyway.

**Option 2: isolate the GPL code in a clearly separate program.**
Make the speech worker an explicit stand-alone component: its own folder, its own GPL-3.0-or-later licence notice, its own published source, a documented message interface, and nothing proprietary loaded into it. The rest of Syllorbit stays MIT and relies on the "aggregate" argument in Position B.
- Effect: closest to the present architecture and keeps MIT on the main app.
- Risk: depends on Position B holding. Lower risk than today; not zero.

**Option 3: remove or replace eSpeak NG.**
Both copies must go: `@echogarden/espeak-ng-emscripten` and `phonemizer`. `kokoro-js` requires `phonemizer`, so this means replacing the text-to-phoneme step with a non-GPL one or dropping the Kokoro read-aloud feature (for example in favour of the voices built into Windows). After rebuilding, confirm that no eSpeak NG code remains in `app.asar`.
- Effect: removes the question entirely for the Electron side.
- Cost: real engineering work and probably a loss of voice quality or language coverage. Hindi and Punjabi pronunciation depend on eSpeak NG today.

**Option 4: make the voice feature a separately downloaded optional component.**
Do not ship the eSpeak-containing packages. Download them from their upstream publishers when the user turns the feature on, as the GPU pack does, and show the GPL notice at that point.
- Effect: Harvionyx no longer distributes the GPL code, so the source-offer duty falls away.
- Risk: the app would still be written to load that code in-process. Under Position A a program designed to run with a GPL library can still be considered a combined work once assembled, so this is best combined with Option 2's separation.

## 3. The transcription worker (`resources/whisper`)

This is a separate executable that talks to the app over standard input and output, which is the clearest kind of separation. The issues sit inside it.

**GPL: x264 and x265 in the PyAV wheel.** Verified: both DLLs are present, `avcodec-62` imports them, and x265's version resource says "GPLv2 or commercial". FFmpeg reports itself as LGPL-3.0-or-later with no `--enable-gpl`. The inconsistency could not be resolved from the wheel.
- Prudent reading: the worker contains a GPL combination. Its own code (`python/transcribe.py`, MIT) and PyAV (BSD-3-Clause) are GPL-compatible.
- Required either way: licence texts, attribution, and source or a source offer for FFmpeg 8.1.2, x264, x265, LAME and libiconv as built. Nothing is provided today.
- To resolve: ask the PyAV project how its wheels are licensed and where the build source is, or build the worker against an FFmpeg without x264 and x265. The worker only decodes audio and needs neither.

**Proprietary code in the same worker.** If the worker is a GPL work because of x264 and x265, these sit awkwardly inside it, and they need checking on their own terms in any case:
- `ctranslate2/cudnn64_9.dll`: NVIDIA cuDNN 9.10.2.21. No licence in the wheel. Redistribution rights UNVERIFIED.
- `ctranslate2/libiomp5md.dll` and the Intel MKL code linked into `ctranslate2.dll`. No licence in the wheel. Redistribution rights UNVERIFIED.
- Microsoft Visual C++ runtime DLLs. Redistributable under Microsoft's terms; Python's own licence file adds a condition to pass on terms protecting that code.

**Missing permissive notices.** Python's `LICENSE.txt`, ONNX Runtime's `LICENSE` and `ThirdPartyNotices.txt`, and CTranslate2's MIT notice are not in the bundle. Copies of all but CTranslate2's are in `licenses/`; the CTranslate2 wheel contains no licence file to copy.

## 4. LGPL components

| Component | Replaceable by the user? | Notice and licence text shipped? | Source offered? |
|---|---|---|---|
| `@breezystack/lamejs` (declared LGPL-3.0) | Yes in substance: a separate file in `app.asar`, loaded by dynamic import | No | No |
| libvips in `@img/sharp-win32-x64` (LGPL-3.0-or-later) | Yes: separate DLLs on disk | No (only the Apache text ships) | No |
| FFmpeg, LAME, libiconv in `av.libs` | Yes: separate DLLs on disk | No | No |

The LGPL does not put the rest of the app under copyleft when the library stays separate and replaceable, which is the case for all three. The gaps are the same each time: say the library is used, ship the LGPL and GPL texts, and give the source or a written offer.

Two smaller points:
- `lamejs` declares LGPL-3.0 while the original LAME is LGPL-2.0-or-later. The package ships no LGPL text and its `LICENSE` file is only a usage note. Shipping both LGPL texts in `licenses/texts/` covers either reading.
- `sharp` is pulled in by `@huggingface/transformers` and is not called by Syllorbit's own code. If it can be left out of the build without breaking the voice feature, the libvips obligations disappear. This was not tested.

## 5. Runtime downloads

- **Whisper models:** all eight repositories in `python/model_catalog.py` are tagged MIT on Hugging Face as of the audit date. This is the uploader's statement, checked through the Hugging Face API, not a verified chain back to OpenAI's original release. Harvionyx does not redistribute the models.
- **Kokoro weights:** `onnx-community/Kokoro-82M-v1.0-ONNX`, tagged Apache-2.0. Same caveat.
- **GPU pack:** downloaded from PyPI only when the user asks. The NVIDIA libraries are proprietary. The app does not show NVIDIA's terms or ask for acceptance first; whether NVIDIA's licences require that of an application that automates the download was not checked.

The download code takes "the newest matching version" for the GPU pack and whatever the Hugging Face repositories currently hold. Licences on those could change after this audit.

## 6. Items of unknown provenance

- **`tests/fixtures/known-speech.wav`** (318,602 bytes; also at `macos/tests/fixtures/known-speech.wav`). A voice recording committed to the Git history. Nothing in the repository records who the speaker is, whether it is a synthetic voice, or under what terms it may be shared. It is not in the installer (`tests/` is outside the electron-builder file list), but it would be published with the source repository. A person's recorded voice is personal data as well as a possible copyright matter.
- **`tests/fixtures/real-six-sentences.json`**: the name suggests real dictation samples. Contents were not reviewed for personal data.
- **`elevate.exe`**: added to `resources/` by electron-builder with no licence file.
- **Icons and brand images** (`build/icon.ico`, `dist/assets/harvionyx-*.png`, browser-extension icons): assumed to be Harvionyx's own work. Not verified; if any were produced with third-party tools or assets, their terms apply.

## 7. Unsigned binaries

Checked with `Get-AuthenticodeSignature` on the 0.8.0 build. Not signed:

- `Harvionyx-Flow-0.8.0-Setup.exe` and `Harvionyx-Flow-0.8.0-x64-Setup.exe`
- the main application executable
- `resources/whisper/HarvionyxWhisperWorker.exe`
- `resources/HarvionyxKeyboardHook.exe`
- `resources/elevate.exe`

Third-party DLLs from Microsoft, the Python Software Foundation, NVIDIA and Intel keep their own valid signatures. Most others (FFmpeg, libvips, CTranslate2, Chromium's `ffmpeg.dll`) are unsigned as shipped upstream.

This is not a licence problem, but it matters for release. Windows SmartScreen will warn on an unsigned installer, and the app installs a global keyboard hook, which security software treats with suspicion when unsigned. Also, if the GPL route is taken, nothing in signing may stop users from running modified versions.

## 8. Statements that are currently inaccurate

These are in files this review was told not to edit. They need correcting by the owner once a route is chosen.

- `README.md` line 151 says the project is MIT and "you can use, change and share it freely, including commercially". True of Harvionyx's source. Not true of the installer, which contains GPL, LGPL and proprietary components with their own conditions.
- `package.json` declares `"license": "MIT"` for the package that becomes the installer.
- The NSIS installer shows no licence page (`electron-builder.yml` has no `license` setting) and installs no notices file.
- The app has no "open-source licences" screen.

## 9. What could not be verified

- Whether any of the installers in `release/` (19 versions, 0.1.0 to 0.8.0) has already been published. `electron/update-check.cjs` points at GitHub Releases for `harwindersingh2482/syllorbit`, so a release channel exists. If any build containing eSpeak NG was distributed, the missing source offer already applies to it.
- The exact eSpeak NG source revision behind either compiled copy.
- The source and build scripts behind the 25 DLLs in `av.libs`, and why FFmpeg reports LGPL while linking x264 and x265.
- Redistribution terms for the cuDNN loader DLL, Intel OpenMP, Intel MKL, `DirectML.dll` and the Microsoft C++ runtime.
- Licences of the individual codec libraries in `av.libs` other than x265; the wheel includes no licence files for them.
- The licence of the Silero VAD model file inside faster-whisper; no notice accompanies it.
- Whether `DirectML.dll` is actually loaded into the speech worker.
- Provenance of the Hugging Face model repositories beyond their own licence tags.
- The macOS build.

## 10. Must resolve before public release

Blocking:

- [ ] **Decide the eSpeak NG route** (section 2, options 1 to 4) and record the decision.
- [ ] **Provide Corresponding Source for both eSpeak NG copies**, or remove both. Identify the exact upstream revisions first.
- [ ] **Resolve x264 and x265 in the transcription worker**: get PyAV's licensing position in writing, or rebuild without them; then ship the texts and source offer that the result requires.
- [ ] **Confirm the right to redistribute `cudnn64_9.dll`, `libiomp5md.dll` and Intel MKL**, or exclude them from the build and confirm the worker still runs on CPU.
- [ ] **Ship the notices.** Add `THIRD_PARTY_NOTICES.md` and the `licenses/` folder to the installed app in a readable location (an `extraResources` entry in `electron-builder.yml`), and confirm `LICENSE.electron.txt` and `LICENSES.chromium.html` remain beside the executable.
- [ ] **Add the missing texts to the worker bundle**: Python licence, ONNX Runtime licence and third-party notices, CTranslate2 MIT notice, FFmpeg and codec licences.
- [ ] **Add LGPL notices and source links** for lamejs, libvips and the `av.libs` libraries.
- [ ] **Correct the public description** in `README.md`, the installer and the app so it no longer says the distributed app is simply MIT.
- [ ] **Establish the provenance of `known-speech.wav`** or replace it with a recording Harvionyx clearly owns, before the repository is made public. Removing it from the working tree does not remove it from Git history.
- [ ] **Find out whether earlier installers were published** and, if so, bring those releases into compliance or withdraw them.
- [ ] **Sign the installer and executables.**

Should resolve:

- [ ] Show the licence, or a link to the notices, in the installer and in an in-app "Licences" screen.
- [ ] Show NVIDIA's terms before the GPU pack downloads.
- [ ] Pin the GPU pack and model downloads to specific versions so their licences are known at release time.
- [ ] Check `DirectML.dll` and Microsoft C++ runtime redistribution terms.
- [ ] Test whether `sharp` can be dropped from the build.
- [ ] Regenerate `THIRD_PARTY_NOTICES.md` and `licenses/` for every release; versions in this audit are those of 0.8.0.
- [ ] Repeat this review for the macOS build.
- [ ] Have a lawyer review the chosen route before the first public release.
