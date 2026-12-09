$ErrorActionPreference = 'Stop'
# The installer artwork comes from the approved Syllorbit brand kit and is kept
# in build\. It is not drawn by a script any more; this step only checks that
# the files are present and have the sizes NSIS expects, so a build can never
# go out with missing or stretched artwork.
# (The earlier Harvionyx Flow generator is kept in build\legacy-harvionyx-flow.)
Add-Type -AssemblyName System.Drawing
$root = Split-Path -Parent $PSScriptRoot
$expected = @(
  @{ Path = 'build\installerSidebar.bmp'; Width = 164; Height = 314 },
  @{ Path = 'build\installerHeader.bmp'; Width = 150; Height = 57 }
)
foreach ($asset in $expected) {
  $file = Join-Path $root $asset.Path
  if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw "Installer artwork is missing: $file" }
  $bitmap = [System.Drawing.Bitmap]::new($file)
  try { if ($bitmap.Width -ne $asset.Width -or $bitmap.Height -ne $asset.Height) { throw "Installer artwork has the wrong size: $file ($($bitmap.Width)x$($bitmap.Height))" } }
  finally { $bitmap.Dispose() }
}
foreach ($icon in @('build\icon.ico', 'build\icon.png', 'build\setup.ico')) {
  if (-not (Test-Path -LiteralPath (Join-Path $root $icon) -PathType Leaf)) { throw "Brand icon is missing: $icon" }
}
Write-Output 'Syllorbit installer artwork verified.'
