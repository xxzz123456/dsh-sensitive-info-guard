#requires -Version 5.1
<#
Offline OCR with the built-in Windows.Media.Ocr (WinRT) engine.

MUST be run under Windows PowerShell 5.1 (powershell.exe), not PowerShell 7:
PowerShell 7 has no built-in WinRT type projection.

    powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File winocr.ps1 -ListLanguages
    powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File winocr.ps1 -ImagePath .\sample.png -Language zh-Hans-CN
    powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File winocr.ps1 -ImagePath .\sample.png -OutputPath .\result.json

Writes exactly one JSON object to stdout, or to -OutputPath (UTF-8, no BOM) when
given; -OutputPath avoids console-encoding and stdout-pipe issues. Exit code 0 on
success, 1 on error.
No network access, no files written, no profile touched (-NoProfile).
#>
[CmdletBinding()]
param(
    [string]$ImagePath,
    [string]$Language = 'zh-Hans-CN',
    [switch]$ListLanguages,
    [string]$OutputPath
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$utf8 = New-Object System.Text.UTF8Encoding($false)
[Console]::OutputEncoding = $utf8
$OutputEncoding = $utf8

$script:AsTaskGeneric = $null

function Initialize-WinRt {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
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
    if ($null -eq $script:AsTaskGeneric) { throw 'Could not locate WinRT AsTask<T> bridge.' }
}

function Await-WinRt {
    param(
        [Parameter(Mandatory = $true)]$Operation,
        [Parameter(Mandatory = $true)][Type]$ResultType
    )
    $task = $script:AsTaskGeneric.MakeGenericMethod($ResultType).Invoke($null, @($Operation))
    try {
        [void]$task.Wait()
    } catch {
        throw $task.Exception.GetBaseException()
    }
    return $task.Result
}

function Get-AvailableLanguageTags {
    $tags = @()
    $languages = [Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages
    foreach ($lang in $languages) { $tags += $lang.LanguageTag }
    return $tags
}

function Write-Result {
    param(
        [Parameter(Mandatory = $true)]$Payload,
        [int]$Depth = 8,
        [int]$ExitCode = 0
    )
    $json = $Payload | ConvertTo-Json -Depth $Depth -Compress
    if (-not [string]::IsNullOrWhiteSpace($OutputPath)) {
        $fullOutput = [System.IO.Path]::GetFullPath($OutputPath)
        [System.IO.File]::WriteAllText($fullOutput, $json, $utf8)
    } else {
        Write-Output $json
    }
    exit $ExitCode
}

try {
    Initialize-WinRt
    $available = @(Get-AvailableLanguageTags)

    if ($ListLanguages) {
        $payload = [ordered]@{
            ok               = $true
            availableLanguages = $available
            maxImageDimension = [Windows.Media.Ocr.OcrEngine]::MaxImageDimension
            powershellVersion = $PSVersionTable.PSVersion.ToString()
        }
        Write-Result -Payload $payload -Depth 6 -ExitCode 0
    }

    if ([string]::IsNullOrWhiteSpace($ImagePath)) {
        throw 'ImagePath is required unless -ListLanguages is used.'
    }
    $fullPath = [System.IO.Path]::GetFullPath($ImagePath)
    if (-not [System.IO.File]::Exists($fullPath)) {
        throw "Image file not found: $fullPath"
    }
    if ($available -notcontains $Language) {
        throw "Windows OCR language '$Language' is not installed. Available: $($available -join ', ')"
    }

    $totalWatch = [System.Diagnostics.Stopwatch]::StartNew()
    # Do NOT use StorageFile.GetFileFromPathAsync here: on this machine it
    # throws UnauthorizedAccessException for files in the workspace. Opening a
    # plain .NET FileStream and bridging it to WinRT avoids the UWP file-access
    # scope completely and needs no copy into the user profile.
    $fileStream = [System.IO.File]::OpenRead($fullPath)
    $stream = [System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($fileStream)
    try {
        $decoder = Await-WinRt ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
        $bitmap = Await-WinRt ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
        try {
            $langObject = New-Object Windows.Globalization.Language($Language)
            $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($langObject)
            if ($null -eq $engine) {
                throw "TryCreateFromLanguage returned null for '$Language'."
            }
            $loadMs = $totalWatch.ElapsedMilliseconds
            $recognizeWatch = [System.Diagnostics.Stopwatch]::StartNew()
            $result = Await-WinRt ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
            $recognizeWatch.Stop()

            $lines = @()
            $wordCount = 0
            foreach ($line in $result.Lines) {
                $words = @()
                foreach ($word in $line.Words) {
                    $wordCount++
                    $rect = $word.BoundingRect
                    $words += [ordered]@{
                        text = $word.Text
                        x    = [Math]::Round($rect.X, 2)
                        y    = [Math]::Round($rect.Y, 2)
                        w    = [Math]::Round($rect.Width, 2)
                        h    = [Math]::Round($rect.Height, 2)
                    }
                }
                $lines += [ordered]@{
                    text  = $line.Text
                    words = $words
                }
            }
            $payload = [ordered]@{
                ok                = $true
                engine            = 'Windows.Media.Ocr'
                language          = $Language
                image             = $fullPath
                width             = $decoder.PixelWidth
                height            = $decoder.PixelHeight
                text              = $result.Text
                lines             = $lines
                wordCount         = $wordCount
                loadMs            = $loadMs
                recognizeMs       = $recognizeWatch.ElapsedMilliseconds
                totalMs           = $totalWatch.ElapsedMilliseconds
                powershellVersion = $PSVersionTable.PSVersion.ToString()
            }
            Write-Result -Payload $payload -Depth 10 -ExitCode 0
        } finally {
            if ($null -ne $bitmap) { $bitmap.Dispose() }
        }
    } finally {
        if ($null -ne $stream) { $stream.Dispose() }
        if ($null -ne $fileStream) { $fileStream.Dispose() }
    }
} catch {
    $payload = [ordered]@{
        ok    = $false
        error = $_.Exception.Message
        type  = $_.Exception.GetType().FullName
    }
    Write-Result -Payload $payload -Depth 4 -ExitCode 1
}
