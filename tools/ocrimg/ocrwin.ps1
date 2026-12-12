# ocrwin.ps1 (2026-12-12): the Windows version of ocrimg (main.swift, Apple Vision). It reads the words in image files with the
# OCR engine that is built into Windows 10 and 11 (Windows.Media.Ocr). It needs Windows PowerShell 5.1 (powershell.exe): the WinRT
# types it uses do not load in PowerShell 7.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File ocrwin.ps1 IMAGE...   -> one JSON line per image, the same as ocrimg:
#        {"file": ..., "text": [[string, confidence, area], ...]}   (one entry per line of text; area = the line's share of the image;
#        Windows gives no confidence, so it is 1.0)
#        ocrwin.ps1 --check   -> "ok" when the OCR engine can start (else the app runs without the text filter)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.SoftwareBitmap, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrResult, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapTransform, Windows.Graphics.Imaging, ContentType = WindowsRuntime]

# PowerShell has no await: turn each WinRT operation into a .NET task and wait for it
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } |
    Select-Object -First 1
function Await($op, [Type]$type) {
    $task = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
    $null = $task.Wait(-1)
    $task.Result
}

$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if (-not $engine) { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage([Windows.Globalization.Language]::new('en-US')) }
if ($args.Count -eq 1 -and $args[0] -eq '--check') {
    if ($engine) { 'ok' } else { 'no OCR engine' }
    exit 0
}
if (-not $engine) { exit 1 }
$inv = [Globalization.CultureInfo]::InvariantCulture

foreach ($path in $args) {
    $items = @()
    try {
        # the file through .NET (no StorageFile: it can refuse a short 8.3 path such as C:\Users\RUNNER~1)
        $fs = [IO.File]::OpenRead([IO.Path]::GetFullPath($path))
        $stream = [System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($fs)
        $decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
        # small pictures (Pinterest thumbnails are 236-474 px wide) are read at about 1200 px: Windows OCR misses small letters
        $scale = [Math]::Min(4.0, [Math]::Max(1.0, 1200.0 / [Math]::Max(1, $decoder.PixelWidth)))
        $tr = New-Object Windows.Graphics.Imaging.BitmapTransform
        $tr.ScaledWidth = [uint32][Math]::Round($decoder.PixelWidth * $scale); $tr.ScaledHeight = [uint32][Math]::Round($decoder.PixelHeight * $scale)
        $tr.InterpolationMode = [Windows.Graphics.Imaging.BitmapInterpolationMode]::Fant
        $mx = [double][Windows.Media.Ocr.OcrEngine]::MaxImageDimension
        if ($tr.ScaledWidth -gt $mx -or $tr.ScaledHeight -gt $mx) {
            $f = $mx / [Math]::Max($tr.ScaledWidth, $tr.ScaledHeight)
            $tr.ScaledWidth = [uint32][Math]::Floor($tr.ScaledWidth * $f); $tr.ScaledHeight = [uint32][Math]::Floor($tr.ScaledHeight * $f)
        }
        $bitmap = Await ($decoder.GetSoftwareBitmapAsync([Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8,
            [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied, $tr, [Windows.Graphics.Imaging.ExifOrientationMode]::RespectExifOrientation,
            [Windows.Graphics.Imaging.ColorManagementMode]::DoNotColorManage)) ([Windows.Graphics.Imaging.SoftwareBitmap])
        $imgW = [double]$bitmap.PixelWidth; $imgH = [double]$bitmap.PixelHeight
        $result = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
        foreach ($line in $result.Lines) {
            $x0 = [double]::MaxValue; $y0 = [double]::MaxValue; $x1 = 0.0; $y1 = 0.0
            foreach ($word in $line.Words) {   # (PowerShell names ignore case: a loop name must not match the width's name)
                $r = $word.BoundingRect; $rx = [double]$r.X; $ry = [double]$r.Y; $rw = [double]$r.Width; $rh = [double]$r.Height
                $x0 = [Math]::Min($x0, $rx); $y0 = [Math]::Min($y0, $ry)
                $x1 = [Math]::Max($x1, $rx + $rw); $y1 = [Math]::Max($y1, $ry + $rh)
            }
            [double]$area = 0.0
            if ($imgW -gt 0 -and $imgH -gt 0 -and $x1 -gt $x0) { $area = ($x1 - $x0) * ($y1 - $y0) / ($imgW * $imgH) }
            $items += '[' + ([string]$line.Text | ConvertTo-Json -Compress) + ', 1.0, ' + $area.ToString('0.######', $inv) + ']'
        }
        $stream.Dispose(); $fs.Dispose()
    } catch { [Console]::Error.WriteLine("ocrwin: $path : $($_.Exception.Message) (line $($_.InvocationInfo.ScriptLineNumber))") }
    '{"file": ' + ($path | ConvertTo-Json -Compress) + ', "text": [' + ($items -join ', ') + ']}'
}
