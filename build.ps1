# Builds both release files into dist\:
#   LostKit-Lite-<version>.zip  - Chrome / Opera (unzip, then "Load unpacked")
#   LostKitLite-firefox.xpi     - Firefox (sign it on addons.mozilla.org, "On your own")
#
# Both share the side panel (sidepanel.html/.js/.css and the images); only the
# manifest and background script differ. Firefox's live in firefox\.
# Run from anywhere:  powershell -ExecutionPolicy Bypass -File build.ps1

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$dist = Join-Path $root 'dist'

$version = (Get-Content (Join-Path $root 'manifest.json') -Raw | ConvertFrom-Json).version
$ffVersion = (Get-Content (Join-Path $root 'firefox\manifest.json') -Raw | ConvertFrom-Json).version
if ($version -ne $ffVersion) {
    throw "Version mismatch: manifest.json is $version but firefox\manifest.json is $ffVersion"
}

$shared = @('sidepanel.html', 'sidepanel.js', 'sidepanel.css', 'LICENSE', 'fonts', 'icons', 'images', 'skillicons')

Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

# Writes a zip whose entries are $files (paths relative to the repo root),
# plus $overrides: @{ 'name in zip' = 'path relative to repo root' }.
function New-Package($out, $files, $overrides) {
    if (Test-Path $out) { Remove-Item $out -Force -Confirm:$false }
    $zip = [System.IO.Compression.ZipFile]::Open($out, 'Create')
    try {
        $add = {
            param($file, $name)
            # Firefox needs forward slashes in entry names; Chrome doesn't mind.
            $name = $name -replace '\\', '/'
            [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $file, $name, 'Optimal') | Out-Null
        }
        foreach ($item in $files) {
            $path = Join-Path $root $item
            if (Test-Path $path -PathType Container) {
                Get-ChildItem $path -Recurse -File | ForEach-Object {
                    & $add $_.FullName $_.FullName.Substring($root.Length + 1)
                }
            } else {
                & $add $path $item
            }
        }
        foreach ($name in $overrides.Keys) {
            & $add (Join-Path $root $overrides[$name]) $name
        }
    } finally {
        $zip.Dispose()
    }
    Write-Host "Built $out"
}

New-Item -ItemType Directory -Force $dist | Out-Null

New-Package (Join-Path $dist "LostKit-Lite-$version.zip") ($shared + @('manifest.json', 'background.js')) @{}

New-Package (Join-Path $dist 'LostKitLite-firefox.xpi') $shared @{
    'manifest.json' = 'firefox\manifest.json'
    'background.js' = 'firefox\background.js'
}
