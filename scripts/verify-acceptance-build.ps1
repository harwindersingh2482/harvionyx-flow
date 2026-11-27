$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$electron = Join-Path $root 'node_modules\electron\dist\electron.exe'
$hook = Join-Path $root 'native\HarvionyxKeyboardHook.exe'
$icon = Join-Path $root 'build\icon.ico'
$iconPng = Join-Path $root 'build\icon.png'
$main = Join-Path $root 'electron\main.cjs'
$packagePath = Join-Path $root 'package.json'
$installerConfig = Join-Path $root 'electron-builder.yml'
$installerScript = Join-Path $root 'build\installer.nsh'
$installerSidebar = Join-Path $root 'build\installerSidebar.bmp'
$installerHeader = Join-Path $root 'build\installerHeader.bmp'
$audioDucker = Join-Path $root 'native\AudioDucker.cs'
$audioMuteLease = Join-Path $root 'native\AudioMuteLease.cs'

function Assert-File([string]$Path) {
  if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { throw "Required acceptance-build file is missing: $Path" }
}

function Assert-X64Pe([string]$Path) {
  Assert-File $Path
  $stream = [System.IO.File]::OpenRead($Path)
  try {
    $reader = [System.IO.BinaryReader]::new($stream)
    $stream.Position = 0x3c
    $peOffset = $reader.ReadInt32()
    $stream.Position = $peOffset
    if ($reader.ReadUInt32() -ne 0x00004550) { throw "Invalid PE signature: $Path" }
    $machine = $reader.ReadUInt16()
    if ($machine -ne 0x8664) { throw "Expected x64 PE machine (0x8664), found 0x$($machine.ToString('x4')) in $Path" }
    Write-Output "PASS x64 PE: $Path"
  } finally { $stream.Dispose() }
}

Assert-X64Pe $electron
Assert-X64Pe $hook
Assert-File $audioDucker
Assert-File $audioMuteLease
Assert-File $icon
if ((Get-Item -LiteralPath $icon).Length -lt 1000) { throw 'Harvionyx application icon is unexpectedly small or empty.' }
$iconStream = [System.IO.File]::OpenRead($icon)
try {
  $iconReader = [System.IO.BinaryReader]::new($iconStream)
  if ($iconReader.ReadUInt16() -ne 0 -or $iconReader.ReadUInt16() -ne 1 -or $iconReader.ReadUInt16() -lt 7) { throw 'Application ICO must be a valid multi-size Windows icon.' }
} finally { $iconStream.Dispose() }
Assert-File $iconPng
Add-Type -AssemblyName System.Drawing
$iconBitmap = [System.Drawing.Bitmap]::new($iconPng)
try {
  if ($iconBitmap.GetPixel([int]($iconBitmap.Width / 2),[Math]::Max(1,[int]($iconBitmap.Height * .04))).A -ne 255) { throw 'Application icon needs an opaque central tile behind the mark so it stays visible on Windows surfaces.' }
} finally { $iconBitmap.Dispose() }
Assert-File $installerScript
Assert-File $installerSidebar
Assert-File $installerHeader
$installerSource = Get-Content -LiteralPath $installerScript -Raw
$installerYaml = Get-Content -LiteralPath $installerConfig -Raw
if ($installerSource -notmatch 'Welcome to Harvionyx Flow' -or $installerSource -notmatch 'AnimateWindow' -or $installerSource -notmatch 'Hold Caps Lock') { throw 'Branded welcome page text or fade-in animation is missing.' }
if ($installerSource -notmatch '(?s)!ifndef BUILD_UNINSTALLER.*Function HarvionyxWelcomeFadeIn.*!endif') { throw 'Welcome-page animation callback must be excluded from the uninstaller build.' }
if ($installerYaml -notmatch 'installerSidebar: build/installerSidebar.bmp' -or $installerYaml -notmatch 'installerHeader: build/installerHeader.bmp' -or $installerYaml -notmatch 'include: build/installer.nsh') { throw 'NSIS branding assets or custom welcome page are not wired into electron-builder.' }
foreach ($asset in @(@{ Path=$installerSidebar; Width=164; Height=314 }, @{ Path=$installerHeader; Width=150; Height=57 })) {
  $bitmap = [System.Drawing.Bitmap]::new($asset.Path)
  try { if ($bitmap.Width -ne $asset.Width -or $bitmap.Height -ne $asset.Height) { throw "Installer artwork has unexpected dimensions: $($asset.Path) ($($bitmap.Width)x$($bitmap.Height))" } }
  finally { $bitmap.Dispose() }
}
Write-Output 'PASS branded NSIS sidebar/header, custom product welcome, and welcome fade-in are configured'

$runtime = Join-Path $root 'node_modules\electron\dist'
$requiredRuntime = @('icudtl.dat','resources.pak','snapshot_blob.bin','v8_context_snapshot.bin','ffmpeg.dll','libEGL.dll','libGLESv2.dll','d3dcompiler_47.dll','dxcompiler.dll','dxil.dll','vk_swiftshader.dll','vulkan-1.dll')
foreach ($name in $requiredRuntime) { Assert-File (Join-Path $runtime $name) }
Assert-File (Join-Path $runtime 'resources\default_app.asar')
Assert-File (Join-Path $root 'dist\index.html')
Assert-File (Join-Path $root 'dist\favicon.png')
Assert-File (Join-Path $root 'dist\favicon-dark.png')
foreach ($favicon in @((Join-Path $root 'dist\favicon.png'),(Join-Path $root 'dist\favicon-dark.png'))) {
  $faviconBitmap = [System.Drawing.Bitmap]::new($favicon)
  try { if ($faviconBitmap.GetPixel([int]($faviconBitmap.Width / 2),[Math]::Max(1,[int]($faviconBitmap.Height * .04))).A -ne 255) { throw "Favicon needs a visible central tile behind the mark: $favicon" } }
  finally { $faviconBitmap.Dispose() }
}
Assert-File (Join-Path $root 'dist\overlay.html')
Assert-File (Join-Path $root 'electron\recording-indicator-renderer.js')
if (-not (Get-ChildItem -LiteralPath (Join-Path $root 'dist\assets') -Filter 'overlay-*.js' -File)) { throw 'Bundled recording indicator renderer asset is missing.' }
Assert-File (Join-Path $root 'electron\preload.cjs')
Assert-File (Join-Path $root 'electron\indicator-preload.cjs')
Assert-File (Join-Path $root 'native\CapsLockHoldGate.cs')
$indicatorSource = Get-Content -LiteralPath (Join-Path $root 'electron\recording-indicator.cjs') -Raw
$indicatorRenderer = Get-Content -LiteralPath (Join-Path $root 'electron\recording-indicator-renderer.js') -Raw
$overlaySource = Get-Content -LiteralPath (Join-Path $root 'overlay.html') -Raw
$mainSource = Get-Content -LiteralPath $main -Raw
$holdGateSource = Get-Content -LiteralPath (Join-Path $root 'native\CapsLockHoldGate.cs') -Raw
$keyboardHelperSource = Get-Content -LiteralPath (Join-Path $root 'native\KeyboardHook.cs') -Raw
if ($indicatorSource -notmatch 'screen.getCursorScreenPoint' -or $indicatorSource -notmatch 'setIgnoreMouseEvents\(true\)' -or $indicatorSource -notmatch 'hoverPollMs') { throw 'Floating launcher must track desktop cursor hover and click-through without renderer hover IPC.' }
if ($overlaySource -notmatch 'id="wave"' -or $overlaySource -notmatch 'id="ask-ai"' -or $overlaySource -notmatch 'id="start"' -or $overlaySource -notmatch 'id="stop"' -or $overlaySource -notmatch 'id="cancel"' -or $indicatorRenderer -notmatch 'askAI\.addEventListener' -or $overlaySource -match '\stitle=|id="elapsed"|<img\b') { throw 'Floating launcher must be a text-free waveform with two mode-appropriate controls and no branded image or timer.' }
if ($keyboardHelperSource -notmatch 'HoldGate.Begin\(command, CapsLockEnabled\(\), MonotonicMilliseconds\(\)\)' -or $keyboardHelperSource -notmatch 'Action.StartRecording\) WriteEvent\("down"' -or $keyboardHelperSource -notmatch 'Action.CommandToggle' -or $keyboardHelperSource -match 'holdTimer|ReplayCapsTap' -or $keyboardHelperSource -notmatch 'GetAsyncKeyState' -or $keyboardHelperSource -notmatch 'MISSED_KEYUP_GRACE_MS' -or $holdGateSource -notmatch 'Action.StartRecording' -or $holdGateSource -notmatch 'ShouldRecoverMissedRelease') { throw 'Caps Lock dictation must start immediately, stop on key-up, preserve Shift+Caps, and debounce missed-release recovery.' }
if ($keyboardHelperSource -notmatch 'audio-mute' -or $keyboardHelperSource -notmatch 'audio-restore' -or $keyboardHelperSource -notmatch '--audio-only' -or (Get-Content -LiteralPath $audioDucker -Raw) -notmatch 'IAudioEndpointVolume') { throw 'Native helper must support reversible Windows output mute for active recordings.' }
if ($mainSource -match 'indicator-focus\.cjs|syncIndicatorForMainWindowFocus') { throw 'Idle floating indicator must not disappear when the main window loses focus.' }
Write-Output 'PASS aligned text-free waveform, immediate Caps Lock hold-to-talk, and reversible audio mute source checks'
$mainHtml = Get-Content -LiteralPath (Join-Path $root 'dist\index.html') -Raw
$overlayHtml = Get-Content -LiteralPath (Join-Path $root 'dist\overlay.html') -Raw
if ($mainHtml -notmatch 'Content-Security-Policy' -or $mainHtml -match 'script-src[^;]*unsafe-eval') { throw 'Main renderer CSP is missing or permits unsafe-eval.' }
if ($overlayHtml -notmatch 'Content-Security-Policy' -or $overlayHtml -notmatch 'assets/overlay-.*\.js') { throw 'Recording indicator CSP or bundled renderer script is missing.' }
$runtimeFiles = @(Get-ChildItem -LiteralPath $runtime -Recurse -File -Force)
$localeCount = @($runtimeFiles | Where-Object { $_.DirectoryName -eq (Join-Path $runtime 'locales') -and $_.Extension -eq '.pak' }).Count
if ($runtimeFiles.Count -lt 70 -or $localeCount -lt 50) { throw "Electron runtime tree is incomplete: found $($runtimeFiles.Count) files and $localeCount locale packs; expected at least 70 files and 50 locales." }
Write-Output "PASS Electron runtime tree ($($runtimeFiles.Count) files, $localeCount locale packs, $($requiredRuntime.Count) named runtime DLL/data checks, default_app.asar)"
Write-Output 'PASS main and overlay production assets/preloads exist with restrictive CSPs and external overlay script'

$mainText = Get-Content -LiteralPath $main -Raw
if ($mainText -notmatch 'sandbox\s*:\s*true') { throw 'Main BrowserWindow does not explicitly enable Electron sandboxing' }
if ($mainText -notmatch 'brandedWindowIcon:true' -or $mainText -notmatch 'icon:iconPath') { throw 'BrowserWindow does not set the Harvionyx icon.' }
if ($mainText -notmatch 'setWindowOpenHandler' -or $mainText -notmatch 'will-navigate' -or $mainText -notmatch 'shouldGrantMediaPermission') { throw 'Main window navigation or microphone permission is not restricted to the trusted app window.' }
$package = Get-Content -LiteralPath $packagePath -Raw | ConvertFrom-Json
if ($package.scripts.desktop -match ('--no-' + 'sandbox')) { throw 'Desktop launch script contains an insecure sandbox override' }
$sourceFiles = Get-ChildItem -LiteralPath (Join-Path $root 'electron'),(Join-Path $root 'native'),(Join-Path $root 'scripts') -Recurse -File | Where-Object { $_.Extension -in '.cjs','.js','.ts','.cs','.ps1' }
$matches = $sourceFiles | Select-String -SimpleMatch ('--no-' + 'sandbox')
if ($matches) { throw "Found insecure sandbox override: $($matches[0].Path):$($matches[0].LineNumber)" }
Write-Output 'PASS production BrowserWindow explicitly uses sandbox:true; no sandbox override in launch scripts or source'
Write-Output "PASS branded app icon and light/dark favicons are present ($((Get-Item -LiteralPath $icon).Length) byte ICO)"
$installedElectron = Get-Content -LiteralPath (Join-Path $root 'node_modules\electron\package.json') -Raw | ConvertFrom-Json
$electronRange = if ($package.dependencies.electron) { $package.dependencies.electron } else { $package.devDependencies.electron }
if (-not $electronRange) { throw 'Electron package range is missing from dependencies and devDependencies.' }
Write-Output "Electron installed version: $($installedElectron.version) (package range $electronRange)"
Write-Output 'Acceptance build is prepared. This check does not launch Electron or prove Windows desktop behavior.'
