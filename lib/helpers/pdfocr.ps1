#requires -Version 5.1
<#
Optional offline PDF OCR probe:
  .NET FileStream -> Windows.Data.Pdf (render in memory) -> Windows.Media.Ocr

Run with Windows PowerShell 5.1. No third-party renderer, no network, no file writes
except the JSON -OutputPath file. PDF pages are rendered into an in-memory WinRT
stream and decoded with BitmapDecoder. Text-layer PDFs should use pypdf first.

    powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File pdfocr.ps1 -PdfPath .\scan.pdf -OutputPath .\scan.json
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$PdfPath,
    [string]$Language = 'zh-Hans-CN',
    [int]$Page = 0,              # 1-based; 0 means every page
    [double]$Scale = 3.0,        # render scale relative to PDF page width
    [uint32]$MaxDestinationWidth = 3000, # WinRT measured output px ~= 1.5x this value
    [string]$OutputPath
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$utf8 = New-Object System.Text.UTF8Encoding($false)
[Console]::OutputEncoding = $utf8
$OutputEncoding = $utf8

$script:AsTaskGeneric = $null
$script:AsTaskAction = $null

function Initialize-WinRt {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    $null = [Windows.Data.Pdf.PdfDocument, Windows.Data.Pdf, ContentType = WindowsRuntime]
    $null = [Windows.Data.Pdf.PdfPageRenderOptions, Windows.Data.Pdf, ContentType = WindowsRuntime]
    $null = [Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]
    $null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
    $null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
    $null = [Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime]
    $script:AsTaskGeneric = @(
        [System.WindowsRuntimeSystemExtensions].GetMethods() |
            Where-Object {
                $_.Name -eq 'AsTask' -and
                $_.GetParameters().Count -eq 1 -and
                $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
            }
    )[0]
    $script:AsTaskAction = @(
        [System.WindowsRuntimeSystemExtensions].GetMethods() |
            Where-Object {
                $_.Name -eq 'AsTask' -and
                $_.GetParameters().Count -eq 1 -and
                $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction'
            }
    )[0]
    if ($null -eq $script:AsTaskGeneric -or $null -eq $script:AsTaskAction) {
        throw 'Could not locate WinRT AsTask bridges.'
    }
}

function Await-WinRt {
    param(
        [Parameter(Mandatory = $true)]$Operation,
        [Parameter(Mandatory = $true)][Type]$ResultType
    )
    $task = $script:AsTaskGeneric.MakeGenericMethod($ResultType).Invoke($null, @($Operation))
    try { [void]$task.Wait() } catch { throw $task.Exception.GetBaseException() }
    return $task.Result
}

function Await-Action {
    param([Parameter(Mandatory = $true)]$Action)
    $task = $script:AsTaskAction.Invoke($null, @($Action))
    try { [void]$task.Wait() } catch { throw $task.Exception.GetBaseException() }
}

function Write-Result {
    param([Parameter(Mandatory = $true)]$Payload, [int]$Depth = 8, [int]$ExitCode = 0)
    $json = $Payload | ConvertTo-Json -Depth $Depth -Compress
    if (-not [string]::IsNullOrWhiteSpace($OutputPath)) {
        [System.IO.File]::WriteAllText([System.IO.Path]::GetFullPath($OutputPath), $json, $utf8)
    } else {
        Write-Output $json
    }
    exit $ExitCode
}

$totalWatch = [System.Diagnostics.Stopwatch]::StartNew()
$fileStream = $null
$pdfStream = $null
try {
    Initialize-WinRt
    $available = @()
    foreach ($item in [Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages) {
        $available += $item.LanguageTag
    }
    if ($available -notcontains $Language) {
        throw "Windows OCR language '$Language' is not installed. Available: $($available -join ', ')"
    }
    $fullPath = [System.IO.Path]::GetFullPath($PdfPath)
    if (-not [System.IO.File]::Exists($fullPath)) {
        throw "PDF file not found: $fullPath"
    }
    if ($Scale -le 0) { throw 'Scale must be positive.' }

    $fileStream = [System.IO.File]::OpenRead($fullPath)
    $pdfStream = [System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($fileStream)
    $pdf = Await-WinRt ([Windows.Data.Pdf.PdfDocument]::LoadFromStreamAsync($pdfStream)) ([Windows.Data.Pdf.PdfDocument])
    if ($null -eq $pdf) { throw 'Windows.Data.Pdf returned null (encrypted or unsupported PDF?).' }
    $pageCount = [int]$pdf.PageCount
    if ($pageCount -le 0) { throw 'PDF has no pages.' }
    if ($Page -ne 0 -and ($Page -lt 1 -or $Page -gt $pageCount)) {
        throw "Page $Page is outside 1..$pageCount."
    }
    $pageNumbers = if ($Page -eq 0) { 1..$pageCount } else { @($Page) }
    $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage((New-Object Windows.Globalization.Language($Language)))
    if ($null -eq $engine) { throw "OCR engine unavailable for '$Language'." }

    $pages = @()
    foreach ($pageNumber in $pageNumbers) {
        $pageWatch = [System.Diagnostics.Stopwatch]::StartNew()
        $pdfPage = $null
        $renderStream = $null
        $bitmap = $null
        try {
            $pdfPage = $pdf.GetPage([uint32]($pageNumber - 1))
            $renderStream = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
            $options = New-Object Windows.Data.Pdf.PdfPageRenderOptions
            $targetWidth = [Math]::Min([double]$MaxDestinationWidth, [Math]::Max(1.0, $pdfPage.Size.Width * $Scale))
            $options.DestinationWidth = [uint32][Math]::Round($targetWidth)
            $renderWatch = [System.Diagnostics.Stopwatch]::StartNew()
            Await-Action ($pdfPage.RenderToStreamAsync($renderStream, $options))
            $renderWatch.Stop()
            [void]$renderStream.Seek(0)
            $decoder = Await-WinRt ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($renderStream)) ([Windows.Graphics.Imaging.BitmapDecoder])
            $bitmap = Await-WinRt ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
            $recognizeWatch = [System.Diagnostics.Stopwatch]::StartNew()
            $ocr = Await-WinRt ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
            $recognizeWatch.Stop()
            $lineTexts = @()
            foreach ($line in $ocr.Lines) { $lineTexts += $line.Text }
            $pageWatch.Stop()
            $pages += [ordered]@{
                page          = $pageNumber
                originalWidth = [Math]::Round($pdfPage.Size.Width, 2)
                originalHeight = [Math]::Round($pdfPage.Size.Height, 2)
                renderedWidth = $decoder.PixelWidth
                renderedHeight = $decoder.PixelHeight
                text          = ($lineTexts -join "`n")
                lineCount     = $lineTexts.Count
                wordCount     = $ocr.Lines | ForEach-Object { $_.Words.Count } | Measure-Object -Sum | Select-Object -ExpandProperty Sum
                renderMs      = $renderWatch.ElapsedMilliseconds
                recognizeMs   = $recognizeWatch.ElapsedMilliseconds
                pageMs        = $pageWatch.ElapsedMilliseconds
            }
        } finally {
            if ($null -ne $bitmap) { $bitmap.Dispose() }
            if ($null -ne $renderStream) { $renderStream.Dispose() }
            if ($null -ne $pdfPage -and $pdfPage -is [System.IDisposable]) { $pdfPage.Dispose() }
        }
    }
    $totalWatch.Stop()
    $payload = [ordered]@{
        ok          = $true
        engine      = 'Windows.Data.Pdf + Windows.Media.Ocr'
        language    = $Language
        pdf         = $fullPath
        pageCount   = $pageCount
        ocrPages    = @($pages | ForEach-Object { $_.page })
        pages       = $pages
        totalMs     = $totalWatch.ElapsedMilliseconds
        powershellVersion = $PSVersionTable.PSVersion.ToString()
    }
    Write-Result -Payload $payload -Depth 10 -ExitCode 0
} catch {
    $payload = [ordered]@{
        ok    = $false
        error = $_.Exception.Message
        type  = $_.Exception.GetType().FullName
    }
    Write-Result -Payload $payload -Depth 4 -ExitCode 1
} finally {
    if ($null -ne $pdfStream) { $pdfStream.Dispose() }
    if ($null -ne $fileStream) { $fileStream.Dispose() }
}
