$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$root = Split-Path -Parent $PSScriptRoot
$logoPath = Join-Path $root 'build\icon.png'
if (-not (Test-Path -LiteralPath $logoPath -PathType Leaf)) { throw "Application logo not found: $logoPath" }

function New-InstallerSidebar {
  $bitmap = [System.Drawing.Bitmap]::new(164, 314, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $bounds = [System.Drawing.Rectangle]::new(0, 0, 164, 314)
  $background = [System.Drawing.Drawing2D.LinearGradientBrush]::new($bounds, [System.Drawing.Color]::FromArgb(15, 18, 26), [System.Drawing.Color]::FromArgb(25, 38, 62), 90)
  $graphics.FillRectangle($background, $bounds)
  $graphics.FillRectangle([System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(45, 102, 235)), 0, 0, 4, 314)

  $logo = [System.Drawing.Image]::FromFile($logoPath)
  $graphics.DrawImage($logo, 41, 27, 82, 82)
  $logo.Dispose()

  $white = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(247, 249, 253))
  $muted = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(180, 192, 212))
  $blue = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(110, 157, 255))
  $brandFont = [System.Drawing.Font]::new('Segoe UI', 12, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Point)
  $flowFont = [System.Drawing.Font]::new('Segoe UI', 9, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Point)
  $headlineFont = [System.Drawing.Font]::new('Segoe UI Semibold', 11, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Point)
  $bodyFont = [System.Drawing.Font]::new('Segoe UI', 8, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Point)
  $footFont = [System.Drawing.Font]::new('Segoe UI', 6.5, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Point)
  $center = [System.Drawing.StringFormat]::new()
  $center.Alignment = [System.Drawing.StringAlignment]::Center
  $graphics.DrawString('HARVIONYX', $brandFont, $white, [System.Drawing.RectangleF]::new(8, 116, 148, 24), $center)
  $graphics.DrawString('FLOW', $flowFont, $blue, [System.Drawing.RectangleF]::new(8, 138, 148, 20), $center)
  $graphics.FillRectangle([System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(70, 110, 157, 255)), 26, 174, 112, 1)
  $graphics.DrawString("Speak naturally.`nWrite anywhere.", $headlineFont, $white, [System.Drawing.RectangleF]::new(17, 190, 132, 46))
  $graphics.DrawString("Local Whisper transcription`nOptional AI writing`nHold Caps Lock to dictate", $bodyFont, $muted, [System.Drawing.RectangleF]::new(17, 245, 132, 47))
  $graphics.DrawString('PRIVATE BY DESIGN  ·  HARVIONYX', $footFont, $muted, [System.Drawing.RectangleF]::new(8, 295, 148, 12), $center)

  $target = Join-Path $root 'build\installerSidebar.bmp'
  $bitmap.Save($target, [System.Drawing.Imaging.ImageFormat]::Bmp)
  $center.Dispose(); $brandFont.Dispose(); $flowFont.Dispose(); $headlineFont.Dispose(); $bodyFont.Dispose(); $footFont.Dispose()
  $white.Dispose(); $muted.Dispose(); $blue.Dispose(); $background.Dispose(); $graphics.Dispose(); $bitmap.Dispose()
  Write-Output "Created $target (164 x 314 BMP)"
}

function New-InstallerHeader {
  $bitmap = [System.Drawing.Bitmap]::new(150, 57, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $graphics.Clear([System.Drawing.Color]::FromArgb(248, 249, 252))
  $graphics.FillRectangle([System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(45, 102, 235)), 0, 55, 150, 2)
  $logo = [System.Drawing.Image]::FromFile($logoPath)
  $graphics.DrawImage($logo, 9, 8, 40, 40)
  $logo.Dispose()
  $titleFont = [System.Drawing.Font]::new('Segoe UI', 10, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Point)
  $captionFont = [System.Drawing.Font]::new('Segoe UI', 7.2, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Point)
  $graphics.DrawString('Harvionyx Flow', $titleFont, [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(25, 29, 38)), 56, 12)
  $graphics.DrawString('Speak. Transcribe. Flow.', $captionFont, [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(90, 99, 115)), 56, 32)
  $target = Join-Path $root 'build\installerHeader.bmp'
  $bitmap.Save($target, [System.Drawing.Imaging.ImageFormat]::Bmp)
  $titleFont.Dispose(); $captionFont.Dispose(); $graphics.Dispose(); $bitmap.Dispose()
  Write-Output "Created $target (150 x 57 BMP)"
}

New-InstallerSidebar
New-InstallerHeader
