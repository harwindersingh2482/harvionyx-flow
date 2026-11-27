$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$failures = [System.Collections.Generic.List[string]]::new()

function Pass([string]$Message) { Write-Output "PASS $Message" }
function Fail([string]$Message) { Write-Output "FAIL $Message"; $script:failures.Add($Message) }

$packageFile = Join-Path $root 'package.json'
$lockFile = Join-Path $root 'package-lock.json'
$runtimeLock = Join-Path $root 'python\requirements-win-x64.lock.txt'
$builderVersion = '26.18.1'
$pyInstallerVersion = '6.22.3'

# This is one bounded, read-only registry check. It never installs or retries a package.
$npm = Get-Command npm -ErrorAction SilentlyContinue
if (-not $npm) {
  Fail 'npm executable is unavailable; registry connectivity was not checked.'
} else {
  $registry = (& npm config get registry 2>&1 | Out-String).Trim()
  $pingOutput = & npm ping --fetch-retries=0 --fetch-timeout=8000 2>&1 | Out-String
  $pingExit = $LASTEXITCODE
  if ($pingExit -eq 0) { Pass "npm registry reachable ($registry)" }
  else {
    $reason = ($pingOutput -split "`r?`n" | Where-Object { $_ -match 'ENOTFOUND|ECONN|ETIMEDOUT|EAI_AGAIN|npm error' } | Select-Object -Last 1)
    if (-not $reason) { $reason = "npm ping exited $pingExit" }
    Fail "npm registry unavailable at '$registry': $reason. No install or retry was attempted."
  }
}

$package = Get-Content -LiteralPath $packageFile -Raw | ConvertFrom-Json
$lock = Get-Content -LiteralPath $lockFile -Raw | ConvertFrom-Json
$manifestBuilder = $package.devDependencies.'electron-builder'
$lockedBuilder = $lock.packages.'node_modules/electron-builder'.version
$installedBuilderPackage = Join-Path $root 'node_modules\electron-builder\package.json'
$installedBuilderCli = Join-Path $root 'node_modules\electron-builder\cli.js'
$installedBuilderVersion = $null
if (Test-Path -LiteralPath $installedBuilderPackage) {
  $installedBuilderVersion = (Get-Content -LiteralPath $installedBuilderPackage -Raw | ConvertFrom-Json).version
}
if ($manifestBuilder -ceq $builderVersion -and $lockedBuilder -ceq $builderVersion -and $installedBuilderVersion -ceq $builderVersion -and (Test-Path -LiteralPath $installedBuilderCli)) {
  Pass "electron-builder $builderVersion is pinned, locked, and installed"
} else {
  Fail "electron-builder must be exactly $builderVersion in package.json, package-lock.json, and node_modules; found manifest='$manifestBuilder', lock='$lockedBuilder', installed='$installedBuilderVersion'. This preflight does not change package files."
}
$lockedElectron = $lock.packages.'node_modules/electron'.version
$installedElectronPackage = Join-Path $root 'node_modules\electron\package.json'
if (Test-Path -LiteralPath $installedElectronPackage) {
  $installedElectron = (Get-Content -LiteralPath $installedElectronPackage -Raw | ConvertFrom-Json).version
  if ($lockedElectron -and $installedElectron -ceq $lockedElectron) { Pass "Electron $lockedElectron matches package-lock.json" }
  else { Fail "Electron mismatch: locked='$lockedElectron', installed='$installedElectron'." }
} else { Fail 'Electron package is missing from node_modules.' }

$python = if ($env:HARVIONYX_PYTHON) { $env:HARVIONYX_PYTHON } else { 'python' }
$pythonCheck = & $python -c "import json, platform, struct, sys; print(json.dumps({'version': '{}.{}.{}'.format(*sys.version_info[:3]), 'machine': platform.machine(), 'bits': struct.calcsize('P')*8}))" 2>&1
if ($LASTEXITCODE -eq 0) {
  try {
    $pythonInfo = ($pythonCheck | Out-String | ConvertFrom-Json)
    if ($pythonInfo.version -like '3.11.*' -and $pythonInfo.machine -eq 'AMD64' -and $pythonInfo.bits -eq 64) { Pass "Python $($pythonInfo.version) x64 build interpreter" }
    else { Fail "Expected Python 3.11 x64, found Python $($pythonInfo.version) $($pythonInfo.machine) $($pythonInfo.bits)-bit." }
  } catch { Fail "Could not parse Python version response: $pythonCheck" }
} else { Fail "Python build interpreter unavailable: $pythonCheck" }

if (-not (Test-Path -LiteralPath $runtimeLock -PathType Leaf)) {
  Fail "Python runtime lock is missing: $runtimeLock"
} else {
  $lockLines = @(Get-Content -LiteralPath $runtimeLock | Where-Object { $_ -match '^\s*[^#\s][^=]+==[^=]+\s*$' })
  $requirementsJson = & $python -c "import importlib.metadata as m,json,sys; p=sys.argv[1]; rows=[]; [rows.append({'name': line.split('==',1)[0].strip(), 'expected': line.split('==',1)[1].strip(), 'actual': (m.version(line.split('==',1)[0].strip()) if any(d.metadata['Name'].lower().replace('_','-') == line.split('==',1)[0].strip().lower().replace('_','-') for d in m.distributions()) else None)}) for line in open(p,encoding='utf8') if line.strip() and not line.lstrip().startswith('#') and '==' in line]; print(json.dumps(rows))" $runtimeLock 2>&1
  if ($LASTEXITCODE -eq 0) {
    try {
      $runtimePackages = @($requirementsJson | ConvertFrom-Json)
      $mismatches = @($runtimePackages | Where-Object { $_.actual -cne $_.expected })
      if ($mismatches.Count -eq 0 -and $runtimePackages.Count -eq $lockLines.Count) { Pass "All $($runtimePackages.Count) installed Python runtime packages match requirements-win-x64.lock.txt" }
      else {
        $details = @($mismatches | ForEach-Object { "$($_.name): expected $($_.expected), found $($_.actual)" }) -join '; '
        Fail "Python runtime lock mismatch: $details"
      }
    } catch { Fail "Could not parse Python runtime lock check output: $requirementsJson" }
  } else { Fail "Could not inspect installed Python lock versions: $requirementsJson" }
}

$pyInstallerCheck = & $python -c "import PyInstaller; print(PyInstaller.__version__)" 2>&1
if ($LASTEXITCODE -eq 0 -and ($pyInstallerCheck | Out-String).Trim() -ceq $pyInstallerVersion) { Pass "PyInstaller $pyInstallerVersion is installed" }
else { Fail "PyInstaller must be exactly $pyInstallerVersion; found '$($pyInstallerCheck | Out-String | ForEach-Object { $_.Trim() })'." }

$nativeCheck = & $python -c "import av,ctranslate2,json,sys; from pathlib import Path; a=Path(av.__file__).parent; c=Path(ctranslate2.__file__).parent; avlibs=a.parent/'av.libs'; candidates=[c/'ctranslate2.dll',c/'libiomp5md.dll',c/'_ext.cp311-win_amd64.pyd',a/'_core.pyd',a/'audio'/'codeccontext.pyd',avlibs/'avcodec-62-984de33114b7fa384296817dec999c9d.dll',avlibs/'avformat-62-b6d6bb16ff0b7753371e2d0b285c9dc0.dll']; print(json.dumps({'required':[str(p) for p in candidates],'missing':[str(p) for p in candidates if not p.is_file()]}))" 2>&1
if ($LASTEXITCODE -eq 0) {
  try {
    $native = ($nativeCheck | Out-String | ConvertFrom-Json)
    if (@($native.missing).Count -eq 0) { Pass 'CTranslate2/OpenMP, PyAV extensions and FFmpeg codec DLLs are present' }
    else { Fail "Missing native runtime files: $(@($native.missing) -join ', ')" }
  } catch { Fail "Could not parse native DLL check output: $nativeCheck" }
} else { Fail "Could not inspect native DLL dependencies: $nativeCheck" }

$worker = Join-Path $root 'python\dist\HarvionyxWhisperWorker\HarvionyxWhisperWorker.exe'
if (Test-Path -LiteralPath $worker -PathType Leaf) { Pass 'Standalone Whisper worker executable exists' }
else { Fail "Standalone Whisper worker is not built: $worker" }

if ($failures.Count) {
  Write-Output "Packaging preflight FAILED ($($failures.Count) issue(s)). No package versions were changed and no dependency download/install was attempted."
  exit 1
}
Write-Output 'Packaging preflight PASSED. This checks prerequisites only; it does not build or test an installer.'
exit 0
