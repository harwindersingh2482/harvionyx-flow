# -*- mode: python ; coding: utf-8 -*-
from PyInstaller.utils.hooks import collect_all
from PyInstaller.utils.hooks import copy_metadata

datas = []
binaries = [('C:/Users/harwi/AppData/Local/Programs/Python/Python311/Lib/site-packages/av.libs/avcodec-62-984de33114b7fa384296817dec999c9d.dll', 'av.libs'), ('C:/Users/harwi/AppData/Local/Programs/Python/Python311/Lib/site-packages/av.libs/avdevice-62-bf7a3ffbb6a4b577f24a39ea98a958d5.dll', 'av.libs'), ('C:/Users/harwi/AppData/Local/Programs/Python/Python311/Lib/site-packages/av.libs/avfilter-11-aef80fc767dc77e0319469b5bdcdf998.dll', 'av.libs'), ('C:/Users/harwi/AppData/Local/Programs/Python/Python311/Lib/site-packages/av.libs/avformat-62-b6d6bb16ff0b7753371e2d0b285c9dc0.dll', 'av.libs'), ('C:/Users/harwi/AppData/Local/Programs/Python/Python311/Lib/site-packages/av.libs/avutil-60-cc1777f859dcfd98b8019bdf459e774e.dll', 'av.libs'), ('C:/Users/harwi/AppData/Local/Programs/Python/Python311/Lib/site-packages/av.libs/libdav1d-959ebc1340f7dfcbcf8e299a26281738.dll', 'av.libs'), ('C:/Users/harwi/AppData/Local/Programs/Python/Python311/Lib/site-packages/av.libs/libgcc_s_seh-1-4c0a762e4178b574f72d1ef1f8bb5fc9.dll', 'av.libs'), ('C:/Users/harwi/AppData/Local/Programs/Python/Python311/Lib/site-packages/av.libs/libiconv-2-6ce5f4ff92ada49d6f23a8e413455502.dll', 'av.libs'), ('C:/Users/harwi/AppData/Local/Programs/Python/Python311/Lib/site-packages/av.libs/libmp3lame-0-da02696cc34a9bbc1d1d4f67a85cfbef.dll', 'av.libs'), ('C:/Users/harwi/AppData/Local/Programs/Python/Python311/Lib/site-packages/av.libs/libopencore-amrnb-0-b8933128305cd084d40426d0d2c0d9ef.dll', 'av.libs'), ('C:/Users/harwi/AppData/Local/Programs/Python/Python311/Lib/site-packages/av.libs/libopencore-amrwb-0-49da3acfc50704f92538d74aca03c3b8.dll', 'av.libs'), ('C:/Users/harwi/AppData/Local/Programs/Python/Python311/Lib/site-packages/av.libs/libopus-0-4369edc456631a3cc933d7918747e5d2.dll', 'av.libs'), ('C:/Users/harwi/AppData/Local/Programs/Python/Python311/Lib/site-packages/av.libs/libsharpyuv-8b869e30854bf3db317a2a93d0782c3d.dll', 'av.libs'), ('C:/Users/harwi/AppData/Local/Programs/Python/Python311/Lib/site-packages/av.libs/libstdc++-6-2d5c346d47ad531ef9f5185db0e8cef3.dll', 'av.libs'), ('C:/Users/harwi/AppData/Local/Programs/Python/Python311/Lib/site-packages/av.libs/libSvtAv1Enc-c4dd99c98ddcdb013e820dbd68a30e26.dll', 'av.libs'), ('C:/Users/harwi/AppData/Local/Programs/Python/Python311/Lib/site-packages/av.libs/libvpl-969a52d626b0390fc34f6a4fb0b08d7e.dll', 'av.libs'), ('C:/Users/harwi/AppData/Local/Programs/Python/Python311/Lib/site-packages/av.libs/libvpx-1-d869f8b2cb42d58b35545ffbfb0f7509.dll', 'av.libs'), ('C:/Users/harwi/AppData/Local/Programs/Python/Python311/Lib/site-packages/av.libs/libwebp-4bf4e57964c7a01c09ce39470d6b67ca.dll', 'av.libs'), ('C:/Users/harwi/AppData/Local/Programs/Python/Python311/Lib/site-packages/av.libs/libwebpmux-9cf6581f8709616d9591befbb1a2264b.dll', 'av.libs'), ('C:/Users/harwi/AppData/Local/Programs/Python/Python311/Lib/site-packages/av.libs/libwinpthread-1-02332fab016bf884a2a7a7b2ece22ffe.dll', 'av.libs'), ('C:/Users/harwi/AppData/Local/Programs/Python/Python311/Lib/site-packages/av.libs/libx264-165-f3a909470ddc2d85ed21eda3d0fb7954.dll', 'av.libs'), ('C:/Users/harwi/AppData/Local/Programs/Python/Python311/Lib/site-packages/av.libs/libx265-efe48a158520a59ef99c0a0b3eb835ae.dll', 'av.libs'), ('C:/Users/harwi/AppData/Local/Programs/Python/Python311/Lib/site-packages/av.libs/swresample-6-0158536d5c4197d7d623445553ce9472.dll', 'av.libs'), ('C:/Users/harwi/AppData/Local/Programs/Python/Python311/Lib/site-packages/av.libs/swscale-9-0c9886c118598c54e159ef2267ff99f3.dll', 'av.libs'), ('C:/Users/harwi/AppData/Local/Programs/Python/Python311/Lib/site-packages/av.libs/zlib1-79e0c4f9db71cb511398c504b832d395.dll', 'av.libs')]
hiddenimports = []
datas += copy_metadata('faster-whisper')
tmp_ret = collect_all('faster_whisper')
datas += tmp_ret[0]; binaries += tmp_ret[1]; hiddenimports += tmp_ret[2]
tmp_ret = collect_all('ctranslate2')
datas += tmp_ret[0]; binaries += tmp_ret[1]; hiddenimports += tmp_ret[2]
tmp_ret = collect_all('av')
datas += tmp_ret[0]; binaries += tmp_ret[1]; hiddenimports += tmp_ret[2]
tmp_ret = collect_all('huggingface_hub')
datas += tmp_ret[0]; binaries += tmp_ret[1]; hiddenimports += tmp_ret[2]
tmp_ret = collect_all('tokenizers')
datas += tmp_ret[0]; binaries += tmp_ret[1]; hiddenimports += tmp_ret[2]


a = Analysis(
    ['C:/Users/harwi/Downloads/wispr flow/harvionyx-flow/python/transcribe.py'],
    pathex=[],
    binaries=binaries,
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[],
    noarchive=False,
    optimize=0,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name='HarvionyxWhisperWorker',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    console=True,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
)
coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=True,
    upx_exclude=[],
    name='HarvionyxWhisperWorker',
)
