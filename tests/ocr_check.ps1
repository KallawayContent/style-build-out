# The Windows text reader: one picture with words, one with none. The first must give text, the second none.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$dir = Join-Path $env:TEMP 'ocrcheck'; New-Item -ItemType Directory -Force $dir | Out-Null
function Pic($path, $text) {
    $b = New-Object System.Drawing.Bitmap 900, 500; $g = [System.Drawing.Graphics]::FromImage($b)
    $g.Clear([System.Drawing.Color]::FromArgb(40, 60, 90))
    $g.FillEllipse((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(200, 160, 90))), 300, 120, 300, 260)
    if ($text) { $g.DrawString($text, (New-Object System.Drawing.Font 'Arial', 64, ([System.Drawing.FontStyle]::Bold)), [System.Drawing.Brushes]::White, 40, 190) }
    $g.Dispose(); $b.Save($path, [System.Drawing.Imaging.ImageFormat]::Jpeg); $b.Dispose()
}
$words = Join-Path $dir 'words.jpg'; $plain = Join-Path $dir 'plain.jpg'
Pic $words 'STAY FOCUSED TODAY'; Pic $plain $null
$tool = Join-Path (Split-Path $PSScriptRoot) 'tools\ocrimg\ocrwin.ps1'
$check = powershell -NoProfile -ExecutionPolicy Bypass -File $tool --check
"engine: $check"
if ($check -ne 'ok') {
    # a Windows Server image can come without the OCR language files that Windows 10 and 11 have; add them, then check again
    Get-WindowsCapability -Online | Where-Object Name -like 'Language.OCR*en-US*' | Add-WindowsCapability -Online | Out-Null
    $check = powershell -NoProfile -ExecutionPolicy Bypass -File $tool --check
    "engine after adding the en-US OCR files: $check"
    if ($check -ne 'ok') { throw 'the Windows OCR engine does not start' }
}
$lines = powershell -NoProfile -ExecutionPolicy Bypass -File $tool $words $plain
$lines
$r = $lines | ForEach-Object { $_ | ConvertFrom-Json }
$w = @($r | Where-Object { $_.file -eq $words })[0]; $p = @($r | Where-Object { $_.file -eq $plain })[0]
if (@($w.text).Count -lt 1) { throw 'no text found in the picture with words' }
if (@($p.text).Count -gt 0) { throw 'text found in the picture with no words' }
"PASS: words found: $((@($w.text) | ForEach-Object { $_[0] }) -join ' / '); none in the plain picture"
