# PowerShell 7 and WiX 5. Generate one component per folder with stable
# identities and per-user registry key paths. Both ZIP and MSI use precisely
# the same staged tree, including notices for the bundled runtimes.
function Get-WixPayload {
    param([string] $Root, [string] $Folder = $Root)
    $relative = [IO.Path]::GetRelativePath($Root, $Folder)
    $key = [Text.Encoding]::UTF8.GetBytes('AudioFocus.Install/' + $relative.ToLowerInvariant())
    $hash = [Security.Cryptography.SHA256]::HashData($key)
    $guid = [guid]::new([byte[]]$hash[0..15])
    $id = $guid.ToString('N')
    if ($relative -ne '.') {
        $name = [Security.SecurityElement]::Escape([IO.Path]::GetFileName($Folder))
        '<Directory Id="Dir_{0}" Name="{1}">' -f $id, $name
    }

    '<Component Id="Files_{0}" Feature="AudioFocus" Guid="{1}">' -f $id, $guid
    '<RegistryValue Root="HKCU" Key="Software\AudioFocus\Installer" Name="{0}" Type="integer" Value="1" KeyPath="yes" />' -f $id
    foreach ($file in Get-ChildItem -LiteralPath $Folder -File | Sort-Object Name) {
        $path = [Security.SecurityElement]::Escape([IO.Path]::GetRelativePath($Root, $file.FullName))
        '<File Source="$(Payload)\{0}" />' -f $path
    }
    '<RemoveFolder Id="Remove_{0}" On="uninstall" />' -f $id
    '</Component>'
    foreach ($dir in Get-ChildItem -LiteralPath $Folder -Directory | Sort-Object Name) {
        Get-WixPayload $Root $dir.FullName
    }
    if ($relative -ne '.') { '</Directory>' }
}

function New-AudioFocusInstaller {
    param([string] $Payload, [string] $Version, [string] $Output, [string] $Tools)
    $wixVersion = '5.0.2'
    $toolPath = Join-Path $Tools "wix-$wixVersion"
    $wix = Join-Path $toolPath 'wix.exe'
    if (!(Test-Path -LiteralPath $wix)) {
        dotnet tool install wix --version $wixVersion --tool-path $toolPath --source https://api.nuget.org/v3/index.json
    }
    $work = Split-Path -Parent $Output
    @(
        '<Include xmlns="http://wixtoolset.org/schemas/v4/wxs">'
        Get-WixPayload $Payload
        '</Include>'
    ) | Set-Content -LiteralPath (Join-Path $work 'Payload.wxi') -Encoding utf8NoBOM

    $numericVersion = $Version.Split('-')[0]
    & $wix build "$PSScriptRoot\AudioFocus.wxs" -arch x64 -d "ProductVersion=$numericVersion" -d "Payload=$Payload" -i $work -o $Output
    # This MSI deliberately installs for one user only (ICE91) and supports
    # replacing a prerelease with another of the same numeric version (ICE61).
    & $wix msi validate $Output -sice ICE91 -sice ICE61
}
