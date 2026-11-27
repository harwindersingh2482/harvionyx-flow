$ErrorActionPreference = 'Stop'
# Wraps the electron-builder NSIS installer in the branded Harvionyx setup window.
$root = Split-Path -Parent $PSScriptRoot
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $compiler)) { throw "C# compiler not found: $compiler" }
$version = (Get-Content -Raw -LiteralPath (Join-Path $root 'package.json') | ConvertFrom-Json).version
$release = Join-Path $root 'release'
$inner = Join-Path $release "Harvionyx-Flow-$version-x64-Setup.exe"
$unpacked = Join-Path $release 'win-unpacked'
if (-not (Test-Path -LiteralPath $inner -PathType Leaf)) { throw "Inner installer not found: $inner. Run electron-builder first." }
if (-not (Test-Path -LiteralPath $unpacked -PathType Container)) { throw "Unpacked app not found: $unpacked" }

$work = Join-Path $root 'build\setup-work'
New-Item -ItemType Directory -Force -Path $work | Out-Null
$versionFile = Join-Path $work 'version.txt'
[System.IO.File]::WriteAllText($versionFile, $version)
$shell = Join-Path $work 'HarvionyxSetupShell.exe'
& $compiler /nologo /target:winexe /platform:x64 /optimize+ /codepage:65001 "/out:$shell" `
  "/win32icon:$(Join-Path $root 'build\icon.ico')" `
  "/resource:$(Join-Path $root 'build\icon.png'),HarvionyxSetup.Logo.png" `
  "/resource:$versionFile,HarvionyxSetup.Version.txt" `
  /reference:System.Windows.Forms.dll /reference:System.Drawing.dll `
  (Join-Path $root 'native\BrandedSetup.cs')
if ($LASTEXITCODE -ne 0) { throw "Branded setup compilation failed with code $LASTEXITCODE" }

$installedBytes = (Get-ChildItem -LiteralPath $unpacked -Recurse -File | Measure-Object -Property Length -Sum).Sum
$output = Join-Path $release "Harvionyx-Flow-$version-Setup.exe"
$out = [System.IO.File]::Open($output, [System.IO.FileMode]::Create, [System.IO.FileAccess]::Write)
try {
  foreach ($part in @($shell, $inner)) {
    $in = [System.IO.File]::OpenRead($part)
    try { $in.CopyTo($out) } finally { $in.Dispose() }
  }
  $payloadLength = (Get-Item -LiteralPath $inner).Length
  $footer = [byte[]]([BitConverter]::GetBytes([int64]$payloadLength) + [BitConverter]::GetBytes([int64]$installedBytes) + [System.Text.Encoding]::ASCII.GetBytes('HXPAYLD1'))
  $out.Write($footer, 0, $footer.Length)
} finally { $out.Dispose() }
Write-Output "Built branded setup: $output"
