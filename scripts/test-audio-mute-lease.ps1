$ErrorActionPreference = 'Stop'
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $compiler)) { throw "C# compiler not found: $compiler" }
$projectRoot = Split-Path -Parent $PSScriptRoot
$tempRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('harvionyx-audio-mute-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tempRoot | Out-Null
try {
  $output = Join-Path $tempRoot 'AudioMuteLeaseTests.exe'
  & $compiler /nologo /target:exe /platform:x64 /optimize+ "/out:$output" `
    (Join-Path $projectRoot 'native\AudioMuteLease.cs') `
    (Join-Path $projectRoot 'tests\native\AudioMuteLease.test.cs')
  if ($LASTEXITCODE -ne 0) { throw "Audio mute lease test compilation failed with code $LASTEXITCODE" }
  & $output
  if ($LASTEXITCODE -ne 0) { throw "Audio mute lease tests failed with code $LASTEXITCODE" }
}
finally { Remove-Item -LiteralPath $tempRoot -Recurse -Force -ErrorAction SilentlyContinue }
