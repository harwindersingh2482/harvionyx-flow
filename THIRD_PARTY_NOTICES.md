# Third-party notices for Syllorbit

Syllorbit (by Harvionyx, previously "Harvionyx Flow") is licensed under the MIT licence; see `LICENSE`.
The Windows installer also distributes the third-party components listed here. Each one stays under its own licence, which is not replaced or narrowed by Syllorbit's MIT licence.

Some of these components are copyleft (GPL, LGPL) or proprietary. Sections 3 to 12 state what each of those requires and whether the current packaging meets it. Several requirements are **not met yet**; `docs/LICENSING_REVIEW.md` lists what must be resolved before public release.

Verbatim licence texts are in the `licenses/` folder:

| Folder | Contents |
|---|---|
| `licenses/texts/` | GPL-3.0, GPL-2.0, LGPL-3.0, LGPL-2.1, Apache-2.0, GCC Runtime Library Exception 3.1 |
| `licenses/npm/` | Licence files copied from each shipped npm package |
| `licenses/python/` | Licence files copied from each bundled Python package |
| `licenses/runtime/` | Python 3.11 and Electron licence files |

## 1. How this inventory was produced

Audited on 9 December 2026 against version 0.8.0 of the source tree and the unpacked build in `release/win-unpacked` (built 8 December 2026).

- **Node packages:** every `package-lock.json` entry without `"dev": true`, cross-checked against the file list of the built `app.asar`. Licences are the `license` field of each installed `package.json`; licence files were read from `node_modules`.
- **Python worker:** the PyInstaller output in `python/dist/HarvionyxWhisperWorker/_internal` (identical file list to `resources/whisper` in the build), the PyInstaller module table, and installed package metadata.
- **Native binaries:** Windows version resources and strings embedded in the DLLs.
- **Runtime downloads:** the download code in `electron/speech-worker.cjs`, `electron/gpu-pack.cjs` and `python/model_catalog.py`; licences from the Hugging Face and PyPI metadata APIs on the audit date.

"UNVERIFIED" means the licence could not be confirmed from files on disk; the reason is given each time. Where a licence is described as "upstream-stated", it is the licence the upstream project is generally known to use and was not confirmed from the shipped files.

Where it ships:

- **asar** = inside `resources/app.asar`
- **unpacked** = `resources/app.asar.unpacked/node_modules/...`
- **whisper** = `resources/whisper/` (the bundled speech-recognition worker)
- **app root** = next to the main executable
- **runtime download** = not in the installer; fetched on the user's machine

## 2. Component table

### 2.1 Application shell

| Component | Version | Licence (SPDX) | Ships in | Upstream |
|---|---|---|---|---|
| Electron | 40.10.6 | MIT | app root (main executable and DLLs) | https://github.com/electron/electron |
| Chromium and its bundled libraries, including `ffmpeg.dll`, ANGLE, SwiftShader, Vulkan loader, ICU, V8 | as bundled in Electron 40.10.6 | BSD-3-Clause and many others; full list in `LICENSES.chromium.html` | app root | https://www.chromium.org |
| Microsoft DirectX Shader Compiler (`dxcompiler.dll`, `dxil.dll`), `d3dcompiler_47.dll` | 1.8.2505.0 / 101.7.2308.24 / 10.0.26100.4654 | Covered by `LICENSES.chromium.html`; UNVERIFIED individually (no separate licence file in the Electron dist) | app root | https://github.com/microsoft/DirectXShaderCompiler |
| `elevate.exe` (added by electron-builder's NSIS target) | 1.0.0.2894 | UNVERIFIED: no licence file ships with it; version resource says "Johannes Passing, Copyright (C) 2007" | resources | https://github.com/jpassing/elevate |
| NSIS installer stub | 3.0.4.1 (electron-builder cache) | Zlib/libpng-style NSIS licence, upstream-stated; UNVERIFIED from the installer itself | the Setup `.exe` | https://nsis.sourceforge.io |
| React, React DOM, Scheduler | 19.3.1 / 19.3.1 / 0.28.0 | MIT | asar (also compiled into `dist/assets/main-*.js`) | https://github.com/facebook/react |

### 2.2 Text-to-speech and MP3 export (Node)

| Component | Version | Licence (SPDX) | Ships in | Upstream |
|---|---|---|---|---|
| `@echogarden/espeak-ng-emscripten` (eSpeak NG engine and language data) | 0.3.5 | GPL-3.0 (package.json; `COPYING` is GPL version 3). Upstream eSpeak NG is GPL-3.0-or-later | unpacked | https://github.com/echogarden-project/espeak-ng-emscripten |
| `phonemizer` | 1.2.1 | Declared Apache-2.0, **but the file embeds a compiled copy of eSpeak NG (GPL-3.0-or-later)**; see section 3 | asar | https://github.com/xenova/phonemizer.js |
| `kokoro-js` (library and 54 voice files in `voices/`) | 1.2.1 | Apache-2.0 | asar | https://github.com/hexgrad/kokoro |
| Kokoro model weights `onnx-community/Kokoro-82M-v1.0-ONNX` | fp32 ONNX file, fetched on first use | Apache-2.0 (Hugging Face model card metadata) | runtime download | https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX |
| `@huggingface/transformers` | 3.8.1 | Apache-2.0 | asar | https://github.com/huggingface/transformers.js |
| `@huggingface/jinja` | 0.5.13 | MIT | asar | https://github.com/huggingface/huggingface.js |
| `onnxruntime-node` (`onnxruntime.dll`, `onnxruntime_binding.node`) | 1.21.0 | MIT (package.json; the npm package contains no licence file) | unpacked | https://github.com/microsoft/onnxruntime |
| `DirectML.dll` (inside `onnxruntime-node`) | 1.15.4 | UNVERIFIED: Microsoft redistributable, no licence file in the npm package | unpacked | https://github.com/microsoft/DirectML |
| `onnxruntime-common` | 1.21.0 and 1.22.0-dev.20250409-89f8206ba4 | MIT (package.json; no licence file in package) | asar | https://github.com/microsoft/onnxruntime |
| `onnxruntime-web` | 1.22.0-dev.20250409-89f8206ba4 | MIT (package.json; no licence file in package) | asar | https://github.com/microsoft/onnxruntime |
| `sharp` | 0.34.5 | Apache-2.0 | unpacked | https://github.com/lovell/sharp |
| `@img/sharp-win32-x64` (`libvips-42.dll`, `libvips-cpp-8.17.3.dll`, `sharp-win32-x64.node`) | 0.34.5 (libvips 8.17.3) | Apache-2.0 AND LGPL-3.0-or-later | unpacked | https://github.com/lovell/sharp |
| `@img/colour` | 1.1.0 | MIT | unpacked | https://github.com/lovell/colour |
| `@breezystack/lamejs` (JavaScript port of the LAME MP3 encoder) | 1.2.7 | LGPL-3.0 (package.json). The package's `LICENSE` file is a short LAME usage note, not the LGPL text | asar | https://github.com/shijinyu/lamejs |

### 2.3 Other Node packages (all in asar)

| Component | Version | Licence (SPDX) | Upstream |
|---|---|---|---|
| `@isaacs/fs-minipass` | 4.0.1 | ISC | https://github.com/npm/fs-minipass |
| `@protobufjs/aspromise`, `base64`, `path`, `utf8` | 1.1.2 | BSD-3-Clause | https://github.com/protobufjs/protobuf.js |
| `@protobufjs/codegen` | 2.0.5 | BSD-3-Clause | https://github.com/protobufjs/protobuf.js |
| `@protobufjs/eventemitter`, `fetch` | 1.1.1 | BSD-3-Clause | https://github.com/protobufjs/protobuf.js |
| `@protobufjs/float` | 1.0.2 | BSD-3-Clause | https://github.com/protobufjs/protobuf.js |
| `@protobufjs/pool` | 1.1.0 | BSD-3-Clause | https://github.com/protobufjs/protobuf.js |
| `protobufjs` | 7.6.6 | BSD-3-Clause | https://github.com/protobufjs/protobuf.js |
| `@types/node` | 24.19.2 | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped |
| `undici-types` | 7.24.6 | MIT | https://github.com/nodejs/undici |
| `boolean` | 3.2.0 | MIT | https://github.com/thenativeweb/boolean |
| `chownr` | 3.0.0 | BlueOak-1.0.0 | https://github.com/isaacs/chownr |
| `minipass` | 7.1.3 | BlueOak-1.0.0 | https://github.com/isaacs/minipass |
| `tar` | 7.5.23 | BlueOak-1.0.0 | https://github.com/isaacs/node-tar |
| `yallist` | 5.0.0 | BlueOak-1.0.0 | https://github.com/isaacs/yallist |
| `minizlib` | 3.1.0 | MIT | https://github.com/isaacs/minizlib |
| `define-data-property` | 1.1.4 | MIT | https://github.com/ljharb/define-data-property |
| `define-properties` | 1.2.1 | MIT | https://github.com/ljharb/define-properties |
| `detect-libc` | 2.1.2 | Apache-2.0 | https://github.com/lovell/detect-libc |
| `detect-node` | 2.1.0 | MIT | https://github.com/iliakan/detect-node |
| `es-define-property` | 1.0.1 | MIT | https://github.com/ljharb/es-define-property |
| `es-errors` | 1.3.0 | MIT | https://github.com/ljharb/es-errors |
| `es6-error` | 4.1.1 | MIT | https://github.com/bjyoungblood/es6-error |
| `escape-string-regexp` | 4.0.0 | MIT | https://github.com/sindresorhus/escape-string-regexp |
| `flatbuffers` | 25.9.23 | Apache-2.0 | https://github.com/google/flatbuffers |
| `global-agent` | 3.0.0 | BSD-3-Clause | https://github.com/gajus/global-agent |
| `globalthis` | 1.0.4 | MIT | https://github.com/ljharb/System.global |
| `gopd` | 1.2.0 | MIT | https://github.com/ljharb/gopd |
| `guid-typescript` | 1.0.9 | ISC (package.json; no licence file in package) | https://github.com/NicolasDeveloper/guid-typescript |
| `has-property-descriptors` | 1.0.2 | MIT | https://github.com/inspect-js/has-property-descriptors |
| `json-stringify-safe` | 5.0.1 | ISC | https://github.com/isaacs/json-stringify-safe |
| `long` | 5.3.2 | Apache-2.0 | https://github.com/dcodeIO/long.js |
| `matcher` | 3.0.0 | MIT | https://github.com/sindresorhus/matcher |
| `object-keys` | 1.1.1 | MIT | https://github.com/ljharb/object-keys |
| `platform` | 1.3.6 | MIT | https://github.com/bestiejs/platform.js |
| `roarr` | 2.15.4 | BSD-3-Clause | https://github.com/gajus/roarr |
| `semver` (two nested copies) | 7.8.6 | ISC | https://github.com/npm/node-semver |
| `semver-compare` | 1.0.0 | MIT | https://github.com/substack/semver-compare |
| `serialize-error` | 7.0.1 | MIT | https://github.com/sindresorhus/serialize-error |
| `sprintf-js` | 1.1.3 | BSD-3-Clause | https://github.com/alexei/sprintf.js |
| `type-fest` | 0.13.1 | MIT OR CC0-1.0 | https://github.com/sindresorhus/type-fest |

`tslib` 2.9.1 (0BSD) is a production entry in the lockfile but is not present in the built `app.asar`. The other platform builds of sharp (`@img/sharp-*` for macOS and Linux, `@img/sharp-wasm32`, `@emnapi/runtime`) are optional lockfile entries that are not installed and do not ship.

### 2.4 Speech-recognition worker (`resources/whisper`)

| Component | Version | Licence (SPDX) | Upstream |
|---|---|---|---|
| CPython runtime and standard library (`python311.dll`, `*.pyd`, `base_library.zip`) | 3.11.9 | PSF-2.0 | https://www.python.org |
| OpenSSL (`libcrypto-3.dll`, `libssl-3.dll`) | 3.0.13 | Apache-2.0, upstream-stated; UNVERIFIED (no licence file in the bundle or in Python's licence file) | https://www.openssl.org |
| libffi (`libffi-8.dll`) | as bundled with Python 3.11.9 | MIT (listed in the Python licence file) | https://github.com/libffi/libffi |
| SQLite (`sqlite3.dll`) | 3.45.1 | Public domain (blessing), upstream-stated | https://www.sqlite.org |
| Microsoft Visual C++ runtime (`vcruntime140*.dll`, `msvcp140*.dll`) | 14.51.36247.0 and 14.40.33810.0 | Microsoft redistributable terms; UNVERIFIED (no licence file in the bundle) | https://visualstudio.microsoft.com |
| PyInstaller bootloader (`HarvionyxWhisperWorker.exe`) | 6.22.3 | GPL-2.0-or-later with the PyInstaller bootloader exception, which permits distributing bundled apps under any licence | https://pyinstaller.org |
| faster-whisper | 1.2.1 | MIT | https://github.com/SYSTRAN/faster-whisper |
| Silero VAD model (`faster_whisper/assets/silero_vad_v6.onnx`) | v6 | UNVERIFIED: no licence file accompanies the model in the wheel. Upstream Silero VAD is MIT | https://github.com/snakers4/silero-vad |
| CTranslate2 (`ctranslate2.dll`, `_ext.pyd`) | 4.9.0 | MIT (wheel metadata; the wheel contains no licence file) | https://github.com/OpenNMT/CTranslate2 |
| Intel OpenMP runtime (`ctranslate2/libiomp5md.dll`) | 5.0.20250910 | UNVERIFIED: Intel proprietary redistributable, no licence file in the wheel | https://www.intel.com |
| Intel oneMKL (linked into `ctranslate2.dll`; MKL kernel names appear in the binary) | not stated | UNVERIFIED: no licence file or version in the wheel | https://www.intel.com |
| NVIDIA cuDNN loader (`ctranslate2/cudnn64_9.dll`) | 9.10.2.21 | Proprietary NVIDIA licence; UNVERIFIED which agreement applies, no licence file in the wheel. See section 9 | https://developer.nvidia.com/cudnn |
| PyAV (`av`) | 18.1.0 | BSD-3-Clause | https://github.com/PyAV-Org/PyAV |
| FFmpeg libraries bundled by PyAV (`av.libs/avcodec-62`, `avformat-62`, `avutil-60`, `avfilter-11`, `avdevice-62`, `swresample-6`, `swscale-9`) | 8.1.2 | Self-reported as "LGPL version 3 or later"; see section 6 for the GPL question | https://ffmpeg.org |
| x264 (`av.libs/libx264-165`) | 0.165 | GPL-2.0-or-later, upstream-stated; the DLL carries only a copyright string | https://www.videolan.org/developers/x264.html |
| x265 (`av.libs/libx265`) | 4.2+1 | GPL-2.0-or-later (DLL version resource: "GPLv2 or commercial") | https://www.x265.org |
| LAME (`av.libs/libmp3lame-0`) | not stated | LGPL-2.0-or-later, upstream-stated; UNVERIFIED from the wheel | https://lame.sourceforge.io |
| GNU libiconv (`av.libs/libiconv-2`) | 1.19 | LGPL-2.1-or-later, upstream-stated; UNVERIFIED from the wheel | https://www.gnu.org/software/libiconv/ |
| GCC runtime (`av.libs/libgcc_s_seh-1`, `libstdc++-6`) | not stated | GPL-3.0-or-later WITH GCC-exception-3.1, upstream-stated | https://gcc.gnu.org |
| winpthreads (`av.libs/libwinpthread-1`) | 1.0.0.0 | MIT and BSD-3-Clause, upstream-stated; UNVERIFIED from the wheel | https://www.mingw-w64.org |
| dav1d (`av.libs/libdav1d`) | 1.5.3 | BSD-2-Clause, upstream-stated; UNVERIFIED from the wheel | https://code.videolan.org/videolan/dav1d |
| SVT-AV1 (`av.libs/libSvtAv1Enc`) | not stated | BSD-3-Clause-Clear, upstream-stated; UNVERIFIED from the wheel | https://gitlab.com/AOMediaCodec/SVT-AV1 |
| OpenCORE AMR (`av.libs/libopencore-amrnb-0`, `-amrwb-0`) | not stated | Apache-2.0, upstream-stated; UNVERIFIED from the wheel | https://sourceforge.net/projects/opencore-amr/ |
| Opus (`av.libs/libopus-0`) | not stated | BSD-3-Clause, upstream-stated; UNVERIFIED from the wheel | https://opus-codec.org |
| libvpx (`av.libs/libvpx-1`) | not stated | BSD-3-Clause, upstream-stated; UNVERIFIED from the wheel | https://www.webmproject.org |
| libwebp (`av.libs/libwebp`, `libwebpmux`, `libsharpyuv`) | not stated | BSD-3-Clause, upstream-stated; UNVERIFIED from the wheel | https://www.webmproject.org |
| Intel VPL dispatcher (`av.libs/libvpl`) | 2.16 | MIT, upstream-stated; UNVERIFIED from the wheel | https://github.com/intel/libvpl |
| zlib (`av.libs/zlib1`) | 1.3.2 | Zlib, upstream-stated | https://zlib.net |
| NumPy | 2.4.6 | BSD-3-Clause AND 0BSD AND MIT AND Zlib AND CC0-1.0 | https://numpy.org |
| OpenBLAS with LAPACK (`numpy.libs/libscipy_openblas64_`) | not stated | BSD-3-Clause and BSD-3-Clause-Open-MPI; includes libgfortran under GPL-3.0-or-later WITH GCC-exception-3.1 (all listed in NumPy's licence file) | https://github.com/OpenMathLib/OpenBLAS |
| ONNX Runtime (Python) | 1.32.0 | MIT | https://github.com/microsoft/onnxruntime |
| tokenizers | 0.23.3 | Apache-2.0 (wheel classifier; the wheel contains no licence file) | https://github.com/huggingface/tokenizers |
| huggingface_hub | 2.4.0 | Apache-2.0 | https://github.com/huggingface/huggingface_hub |
| hf-xet | 1.8.0 | Apache-2.0 | https://github.com/huggingface/xet-core |
| httpx2, httpcore2 | 2.16.2 | BSD-3-Clause | https://github.com/pydantic/httpx2 |
| anyio | 4.16.0 | MIT | https://github.com/agronholm/anyio |
| h11 | 0.16.0 | MIT | https://github.com/python-hyper/h11 |
| idna | 3.20 | BSD-3-Clause | https://github.com/kjd/idna |
| truststore | 0.10.5 | MIT | https://github.com/sethmlarson/truststore |
| click | 8.5.1 | BSD-3-Clause | https://github.com/pallets/click |
| colorama | 0.4.6 | BSD-3-Clause (licence file in wheel) | https://github.com/tartley/colorama |
| filelock | 4.2.12 | MIT | https://github.com/tox-dev/filelock |
| fsspec | 2026.9.0 | BSD-3-Clause | https://github.com/fsspec/filesystem_spec |
| packaging | 26.3 | Apache-2.0 OR BSD-2-Clause | https://github.com/pypa/packaging |
| PyYAML | 6.0.3 | MIT | https://pyyaml.org |
| tqdm | 4.70.1 | MPL-2.0 AND MIT | https://github.com/tqdm/tqdm |
| typing_extensions | 4.16.0 | PSF-2.0 | https://github.com/python/typing_extensions |

`flatbuffers` and `protobuf` are in the Python lock file but are not in the built worker.

### 2.5 Downloaded at runtime (not in the installer)

| Component | Licence (SPDX) | When it is fetched | Source |
|---|---|---|---|
| Whisper models `Systran/faster-whisper-tiny`, `-base`, `-small`, `-small.en`, `-medium`, `-medium.en` | MIT (Hugging Face model card metadata) | When the user picks that model | https://huggingface.co/Systran |
| `Systran/faster-distil-whisper-large-v3` | MIT (Hugging Face model card metadata) | When the user picks that model | https://huggingface.co/Systran/faster-distil-whisper-large-v3 |
| `mobiuslabsgmbh/faster-whisper-large-v3-turbo` | MIT (Hugging Face model card metadata) | When the user picks that model | https://huggingface.co/mobiuslabsgmbh/faster-whisper-large-v3-turbo |
| Kokoro weights `onnx-community/Kokoro-82M-v1.0-ONNX` | Apache-2.0 (Hugging Face model card metadata) | First use of read-aloud | https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX |
| NVIDIA cuBLAS (`nvidia-cublas-cu12`, newest 12.x Windows wheel) | LicenseRef-NVIDIA-Proprietary (PyPI metadata) | Only when the user asks for the GPU pack | https://pypi.org/project/nvidia-cublas-cu12/ |
| NVIDIA cuDNN (`nvidia-cudnn-cu12`, newest 9.x Windows wheel) | Proprietary NVIDIA licence; the PyPI metadata has no licence field, so the exact agreement is UNVERIFIED | Only when the user asks for the GPU pack | https://pypi.org/project/nvidia-cudnn-cu12/ |

### 2.6 Harvionyx's own files and fonts

`HarvionyxKeyboardHook.exe` (C# helper built from `native/`), the browser extension in `resources/browser-extension`, the icons and the renderer code are Harvionyx's own work under the project's MIT licence.

No font files ship. The stylesheets contain no `@font-face` rules and no web-font links; the app uses fonts already on the user's system.

## 3. eSpeak NG (GPL-3.0-or-later) — two copies ship

**Copy 1: `@echogarden/espeak-ng-emscripten` 0.3.5.** `espeak-ng.js` (eSpeak NG compiled to JavaScript and WebAssembly with Emscripten) and `espeak-ng.data` (24 MB of language data). It ships unpacked, with its `COPYING` file (GPL version 3). `electron/speech-worker.cjs` loads it for Hindi and Punjabi pronunciation.

**Copy 2: inside `phonemizer` 1.2.1.** `dist/phonemizer.cjs` (1.3 MB) contains Emscripten output that exports `eSpeakNGWorker` and the `espeak_*` functions and refers to `espeak-ng-data`. `kokoro-js` loads `phonemizer` for English speech. The package declares Apache-2.0 and its `LICENSE` file is the Apache text. That label does not change the licence of the eSpeak NG code compiled into the file, which remains GPL-3.0-or-later. No GPL text ships with this copy.

What GPL-3.0 requires of anyone distributing these files:

1. Give every recipient a copy of the GPL-3.0 text and keep the copyright notices.
2. Provide the Corresponding Source for the exact binaries shipped: the eSpeak NG source revision, the Emscripten build scripts, and any modifications. This can be shipped alongside the app, offered in writing for at least three years, or hosted at a stated network location next to the download.
3. State prominently that the component is under GPL-3.0 and place no further restrictions on recipients' GPL rights.
4. If the app as a whole is a work "based on" eSpeak NG, license the whole work under GPL-3.0. Whether it is, is the open question analysed in `docs/LICENSING_REVIEW.md`.

Current status:

- Licence text: shipped for copy 1 only.
- Corresponding Source: **not provided**. Nothing in the app, installer or repository offers it or links to it. Neither package records the eSpeak NG commit it was built from, so the exact source revision is UNVERIFIED. Copy 1 was built from the `fork` branch of https://github.com/echogarden-project/espeak-ng according to its README.
- In-app notice: none.

## 4. Kokoro (Apache-2.0)

- `kokoro-js` 1.2.1 and its 54 bundled voice files are Apache-2.0 (package.json and `LICENSE`).
- The model weights are not in the installer. `electron/speech-worker.cjs` downloads `onnx-community/Kokoro-82M-v1.0-ONNX` (fp32) from Hugging Face on first use and caches it in the app's data folder. The model card metadata gives Apache-2.0 and names `hexgrad/Kokoro-82M` as the base model.

Apache-2.0 requires shipping a copy of the licence and keeping attribution notices. The `LICENSE` files are inside `app.asar`, which users cannot easily read; `licenses/texts/Apache-2.0.txt` should ship in a readable location. No `NOTICE` file was found in `kokoro-js`, `phonemizer`, `@huggingface/transformers`, `sharp`, `detect-libc`, `flatbuffers` or `long`.

## 5. lamejs and LAME (LGPL)

`@breezystack/lamejs` 1.2.7 is a JavaScript port of the LAME MP3 encoder, used by `electron/audio-export.cjs` for MP3 export. Its package.json says LGPL-3.0. The original LAME library is LGPL-2.0-or-later (upstream-stated). The package ships no LGPL text, only a note that says to link LAME as a separate file, acknowledge its use and link to https://lame.sourceforge.io.

What the LGPL requires:

1. A prominent notice that the app uses the library and that it is under the LGPL, with a copy of the licence text.
2. The library's source, or a written offer for it. The shipped `dist/lamejs.js` is bundled build output; the source is the upstream repository.
3. A way for the user to replace the library with a modified version and still run the app.

Current status:

- Replaceability: met in substance. `audio-export.cjs` loads the package by dynamic `import()` as a separate file in `app.asar`; it is not merged into the application code. Replacing it means repacking the asar archive, which is possible but not documented for users.
- Notice and licence text: **not met**. No notice exists and no LGPL text ships.
- Source: **not met**. No link or offer.

## 6. FFmpeg and codec libraries inside the PyAV wheel

PyAV 18.1.0 itself is BSD-3-Clause. Its Windows wheel bundles 25 DLLs in `av.libs`, which the worker ships unchanged.

Verified from the DLLs:

- FFmpeg version 8.1.2. Each FFmpeg DLL reports its licence as "LGPL version 3 or later".
- The embedded configure line contains `--enable-version3`, `--enable-shared`, `--enable-libx264` and `--enable-libx265`. It does **not** contain `--enable-gpl` or `--enable-nonfree`.
- `avcodec-62` imports `libx264-165` and `libx265`, and both DLLs are present. The x265 DLL's version resource reads "GPLv2 or commercial".

What cannot be verified from the wheel:

- Why the build links GPL-licensed x264 and x265 while reporting itself as LGPL. FFmpeg's own licensing rules treat a build that includes them as GPL. The wheel has no document explaining this, and it contains no licence files for FFmpeg or any of the bundled codec libraries; only PyAV's own BSD licence.
- The exact source revisions and build scripts for the 25 DLLs. The upstream build project is believed to be https://github.com/PyAV-Org/pyav-ffmpeg, but nothing in the wheel records this.

Until the PyAV project confirms otherwise, treat the `av.libs` set as a GPL combination (GPL-2.0-or-later for x264 and x265, which together with LGPL-3.0-or-later FFmpeg and Apache-2.0 OpenCORE AMR means GPL-3.0 terms in practice).

What a distributor must do:

1. Ship the GPL and LGPL licence texts and say which libraries they cover.
2. Provide or offer the Corresponding Source for FFmpeg 8.1.2, x264, x265, LAME and libiconv as built, including the configure options above.
3. Keep the LGPL libraries replaceable by the user.
4. Not apply terms to the worker that conflict with the GPL.

Current status:

- Replaceability: met. All of these are separate DLLs on disk in `resources/whisper/_internal/av.libs`.
- Licence texts, attribution and source offer: **not met**. Nothing ships.
- Scope: the worker runs as a separate process and talks to the Electron app over standard input and output, so this combination sits inside `HarvionyxWhisperWorker` rather than the Electron app. The worker's own code (`python/transcribe.py`, MIT) is GPL-compatible.

The worker uses PyAV only to decode audio; it does not use x264 or x265. Because `avcodec` imports those DLLs when it loads, they cannot simply be deleted.

## 7. sharp and libvips (LGPL-3.0-or-later)

`sharp` 0.34.5 is Apache-2.0. `@img/sharp-win32-x64` carries the prebuilt `libvips-42.dll` and `libvips-cpp-8.17.3.dll`, declared "Apache-2.0 AND LGPL-3.0-or-later". Its README lists the libraries compiled into libvips with their licences; a copy is in `licenses/npm/@img__sharp-win32-x64@0.34.5/README-third-party-notices.md`, with the versions in `versions.json`. They include LGPL libraries (libvips, glib, pango, librsvg, libheif, libexif, fribidi, proxy-libintl) and others under MPL, BSD, MIT and similar terms.

sharp is a dependency of `@huggingface/transformers`, which loads it at start-up. Syllorbit's own code does not call it.

What LGPL-3.0 requires: a notice that the library is used and is under the LGPL, copies of the GPL-3.0 and LGPL-3.0 texts, the library's source or an offer for it, and the ability to swap in a modified library.

Current status:

- Replaceability: met. The DLLs are dynamically loaded files in `app.asar.unpacked`.
- Notice and licence texts: **not met**. The package's `LICENSE` is the Apache text only; no LGPL text ships.
- Source: **not met**. No link or offer. The upstream build scripts are at https://github.com/lovell/sharp-libvips.

## 8. ONNX Runtime (MIT)

Two copies ship: `onnxruntime-node` 1.21.0 for Kokoro and Python `onnxruntime` 1.32.0 for the Silero voice-activity model.

MIT requires the copyright and permission notice to accompany the software. Neither shipped copy includes it: the npm packages contain no licence file, and PyInstaller copied only the DLLs from the Python package. `licenses/python/onnxruntime@1.32.0/` holds the `LICENSE` and `ThirdPartyNotices.txt` from the installed Python package; both should ship. The licence for `DirectML.dll` is UNVERIFIED.

## 9. NVIDIA libraries

**In the installer.** The CTranslate2 4.9.0 wheel lists `ctranslate2/cudnn64_9.dll` in its own file record, so PyInstaller bundles it. It is a 266 KB NVIDIA-signed cuDNN loader, version 9.10.2.21, under NVIDIA's proprietary terms. The wheel includes no licence for it. Whether Harvionyx may redistribute it, and on what conditions, is UNVERIFIED and must be checked against NVIDIA's cuDNN licence agreement.

**GPU pack (optional, user-initiated).** `electron/gpu-pack.cjs` runs only when the user asks for GPU acceleration. It looks up `nvidia-cublas-cu12` and `nvidia-cudnn-cu12` on PyPI, downloads the newest matching Windows wheel from `files.pythonhosted.org`, checks its SHA-256 against PyPI's, and unpacks the DLLs into the user's data folder. Harvionyx does not redistribute these files; the user's machine fetches them from NVIDIA's own PyPI uploads. They are proprietary and are not covered by Syllorbit's MIT licence. The app does not currently show NVIDIA's licence terms or ask the user to accept them before downloading.

## 10. Electron and Chromium

Electron 40.10.6 is MIT. `LICENSE.electron.txt` and `LICENSES.chromium.html` (16 MB, covering Chromium and everything bundled with it, including Chromium's own `ffmpeg.dll`) are placed next to the executable by electron-builder, and both are present in `release/win-unpacked`. This requirement is met as long as those two files stay in the installed folder.

## 11. CTranslate2, faster-whisper and Whisper models

- **faster-whisper 1.2.1:** MIT. Its `LICENSE` ships inside the worker's `dist-info` folder.
- **CTranslate2 4.9.0:** MIT per wheel metadata. The wheel has no licence file, so the MIT notice does not currently ship. The Intel OpenMP and MKL code it carries is UNVERIFIED (section 2.4).
- **Whisper models:** not in the installer. faster-whisper downloads the chosen repository from Hugging Face. All eight repositories in `python/model_catalog.py` are tagged MIT in their model card metadata as of the audit date. The download fetches model files only, not the model card, so no licence notice reaches the user's disk.

## 12. Python (PSF-2.0)

The worker embeds CPython 3.11.9. The PSF licence requires keeping its copyright notice and licence text with the distribution. PyInstaller does not copy Python's `LICENSE.txt` into the bundle, so it does **not** currently ship. A copy from the build machine's Python 3.11 is at `licenses/runtime/Python-3.11-LICENSE.txt`; it also carries the bzip2 and libffi notices and a condition about the Microsoft Distributable Code linked into the Windows build: anyone redistributing it must pass on terms that protect that code at least as much as Microsoft's own. It does not mention OpenSSL or SQLite, whose DLLs also ship.

The PyInstaller bootloader is GPL-2.0-or-later with an exception that allows bundled applications to be distributed under any licence; see `licenses/python/pyinstaller@6.22.3/COPYING.txt`.

## 13. Permissive licences (MIT, BSD, ISC, Apache-2.0, BlueOak-1.0.0, 0BSD, MPL-2.0)

These require the copyright notice and licence text to accompany copies; MPL-2.0 (tqdm) also requires saying where its source is available (https://github.com/tqdm/tqdm). Most of the npm licence files are inside `app.asar` and most Python ones are inside `dist-info` folders, where users are unlikely to find them. Shipping this file and the `licenses/` folder in a readable location with the installed app covers them.

Packages that ship no licence file of their own, so the notice exists only in this document and their upstream repositories: `guid-typescript`, `onnxruntime-node`, `onnxruntime-common`, `onnxruntime-web`, `ctranslate2`, `tokenizers`.
