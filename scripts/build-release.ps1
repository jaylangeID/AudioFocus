#Requires -Version 7.4
# Build from a clean checkout on x64 Windows with .NET SDK 10 and Node/npm.
# No global tools, installed app files or personal settings are modified.
[CmdletBinding()]
param()
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
if (!$IsWindows -or ![Environment]::Is64BitProcess) { throw 'Run this script in 64-bit PowerShell on Windows.' }
. "$PSScriptRoot\installer.ps1"

function Assert-Sha256([string]$Path, [string]$Expected) {
    if ((Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash -ne $Expected) {
        throw "Unexpected SHA-256 hash for $Path. Check the release dependencies."
    }
}

function Copy-NodeRuntime([string]$Target) {
    # https://nodejs.org/dist/v26.15.1/SHASUMS256.txt, win-x64/node.exe
    $version = '26.15.1'
    $sha = 'b1ace379282a421fdd144e7b4b6870bec23daba268f8919e3405b307d7c5500e'
    $installed = @(Get-Command node.exe -CommandType Application)[0].Source
    if ((Get-FileHash -LiteralPath $installed).Hash -eq $sha) {
        Copy-Item -LiteralPath $installed -Destination $Target
    } else {
        Invoke-WebRequest -Uri "https://nodejs.org/dist/v$version/win-x64/node.exe" -OutFile $Target
    }
    Assert-Sha256 $Target $sha
}

$root = Split-Path -Parent $PSScriptRoot
$dist = [IO.Directory]::CreateDirectory("$root\dist").FullName
$work = (New-Item -ItemType Directory -Path (Join-Path $dist ('work-' + [guid]::NewGuid().ToString('N')))).FullName
$stage = "$work\AudioFocus"
Push-Location -LiteralPath $root
try {
    $version = (Get-Content -Raw package.json | ConvertFrom-Json).version
    if ($version -notmatch '^\d+\.\d+\.\d+(-[a-zA-Z0-9.-]+)?$') { throw "Unexpected package version $version." }
    if ($env:GITHUB_REF_TYPE -eq 'tag' -and $env:GITHUB_REF_NAME -ne "v$version") { throw 'The git tag must match package.json.' }
    $name = "AudioFocus-$version-win-x64"
    $zip = "$work\$name.zip"
    $msi = "$work\$name.msi"
    foreach ($path in 'runtime','desktop','models','public','edge-extension','licenses','node_modules\@mediapipe\tasks-vision\wasm') {
        [void][IO.Directory]::CreateDirectory("$stage\$path")
    }

    # Package only public files. In particular, do not copy local defaults,
    # developer build products, WebView profiles, or the whole node_modules tree.
    foreach ($path in 'LICENSE','README.md','PRIVACY.md','THIRD-PARTY-NOTICES.md',
            'server.js','edge-tabs.js','models\face.task','desktop\AudioFocus.ico',
            'public\index.html','public\style.css','public\app.js','public\calibration.js',
            'public\focus.js','public\gaze.js','public\routing.js',
            'edge-extension\icon16.png','edge-extension\icon32.png','edge-extension\icon128.png',
            'edge-extension\manifest.json','edge-extension\worker.js','edge-extension\player.js') {
        Copy-Item -LiteralPath $path -Destination "$stage\$path"
    }
    Assert-Sha256 "$stage\models\face.task" '64184E229B263107BC2B804C6625DB1341FF2BB731874B0BCC2FE6544E0BC9FF'
    Copy-Item -LiteralPath 'licenses' -Destination $stage -Recurse -Force
    @{ name='audiofocus'; version=$version; private=$true; type='module' } |
        ConvertTo-Json | Set-Content -LiteralPath "$stage\package.json" -Encoding utf8NoBOM

    foreach ($doc in 'docs\audiofocus.png','docs\AudioFocus-demo.mp4','docs\DEVELOPMENT.md') {
        if (Test-Path -LiteralPath $doc) {
            [void][IO.Directory]::CreateDirectory("$stage\docs")
            Copy-Item -LiteralPath $doc -Destination "$stage\$doc"
        }
    }
    Copy-NodeRuntime "$stage\runtime\node.exe"
    $tests = @(Get-ChildItem -LiteralPath $root -File -Filter '*.test.js' | Select-Object -ExpandProperty FullName)
    if ($tests.Count -eq 0) { throw 'No project tests found.' }
    & "$stage\runtime\node.exe" --test @tests
    dotnet run --project checks/playback -c Release --artifacts-path "$work\checks" -- --routing-only

    # npm ci removes its target node_modules. Isolate it from a running source checkout.
    Copy-Item -LiteralPath 'package.json','package-lock.json' -Destination $work
    npm.cmd ci --prefix $work --ignore-scripts --no-audit --no-fund
    $vision = 'node_modules\@mediapipe\tasks-vision'
    Copy-Item -LiteralPath "$work\$vision\vision_bundle.mjs" -Destination "$stage\$vision"
    foreach ($stem in 'vision_wasm_internal','vision_wasm_module_internal','vision_wasm_nosimd_internal') {
        foreach ($ext in 'wasm','js') {
            Copy-Item -LiteralPath "$work\$vision\wasm\$stem.$ext" -Destination "$stage\$vision\wasm"
        }
    }

    foreach ($project in 'desktop','mixer') {
        $options = @(
            '-c','Release','-r','win-x64','--self-contained','true','--nologo',
            '--artifacts-path',"$work\artifacts",'-o',"$work\$project",
            "-p:Version=$version",'-p:ContinuousIntegrationBuild=true',
            '-p:PublishSingleFile=true','-p:IncludeNativeLibrariesForSelfExtract=true',
            '-p:DebugType=None','-p:DebugSymbols=false'
        )
        dotnet publish $project @options
    }
    Copy-Item -LiteralPath "$work\desktop\AudioFocus.exe","$work\mixer\Mixer.exe" -Destination $stage
    & "$stage\runtime\node.exe" --check "$stage\server.js"

    [IO.Compression.ZipFile]::CreateFromDirectory($stage, $zip, [IO.Compression.CompressionLevel]::Optimal, $true)
    New-AudioFocusInstaller -Payload $stage -Version $version -Output $msi -Tools "$dist\tools"
    $release = [IO.Directory]::CreateDirectory("$dist\release").FullName
    Copy-Item -LiteralPath $msi,$zip -Destination $release -Force
    Get-FileHash -LiteralPath "$release\$name.msi","$release\$name.zip" -Algorithm SHA256 |
        ForEach-Object { '{0}  {1}' -f $_.Hash.ToLowerInvariant(), [IO.Path]::GetFileName($_.Path) } |
        Set-Content -LiteralPath "$release\SHA256SUMS.txt" -Encoding ascii
    Write-Host "Built $name in $release"
    Get-Content -LiteralPath "$release\SHA256SUMS.txt"
}
finally {
    Pop-Location
    # Remove only the unique staging folder created by this run.
    $item = Get-Item -LiteralPath $work
    if ($item.Parent.FullName -eq $dist -and $item.Name -match '^work-[0-9a-f]{32}$' -and !$item.LinkType) {
        Remove-Item -LiteralPath $item.FullName -Recurse -Force
    }
}
