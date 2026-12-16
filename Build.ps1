#requires -Version 7.2
[CmdletBinding()]
param(
    [string]$Upstream = 'https://github.com/pingdotgg/t3code.git',
    [string]$WorkDirectory = (Join-Path $PSScriptRoot '.build')
)

$ErrorActionPreference = 'Stop'
if (-not $IsWindows -or [Runtime.InteropServices.RuntimeInformation]::ProcessArchitecture -ne 'X64') {
    throw 'Windows x64 is required.'
}
$tag = 'v0.1.16'
$commit = '64fe9a63cd58b36bf61ef950796c1a2f7fcfcbff'
$work = [IO.Path]::GetFullPath($WorkDirectory, $PWD.Path)
$source = Join-Path $work 'source'
$artifacts = Join-Path $work 'artifacts'
$output = Join-Path $PSScriptRoot 'out'
if ((Test-Path -LiteralPath $source) -or (Test-Path -LiteralPath $artifacts)) {
    throw 'Use a new -WorkDirectory for each build.'
}
function Invoke-BuildStep([string]$Executable, [string[]]$Arguments) {
    & $Executable @Arguments
    if ($LASTEXITCODE) { throw "$Executable failed ($LASTEXITCODE)." }
}
foreach ($name in 'git.exe','node.exe','pnpm','cargo.exe','pwsh.exe') {
    $null = Get-Command $name -CommandType Application
}
$pnpm = (Get-Command pnpm -CommandType Application | Select-Object -First 1).Source
$null = [IO.Directory]::CreateDirectory($work)
$null = [IO.Directory]::CreateDirectory($output)
$environment = @{}
foreach ($entry in Get-ChildItem Env:) {
    if ($entry.Name -match '^(T3CODE_|VITE_|VERCEL_|EXPO_PUBLIC_|OTEL_|CLERK_|SENTRY_|ASTRO_|APP_VERSION$|L4_PUBLIC_BUILD$|NODE_OPTIONS$|NODE_PATH$|ELECTRON_RUN_AS_NODE$|CI$|RUSTFLAGS$|CARGO_ENCODED_RUSTFLAGS$)') {
        $environment[$entry.Name] = $entry.Value
        [Environment]::SetEnvironmentVariable($entry.Name, $null, 'Process')
    }
}
Push-Location $work
try {
    $env:CI = '1'
    $env:ASTRO_TELEMETRY_DISABLED = '1'
    $env:T3CODE_WEB_SOURCEMAP = '0'
    $env:APP_VERSION = $tag.Substring(1)
    $env:L4_PUBLIC_BUILD = '1'
    Invoke-BuildStep git.exe @('-c','core.longpaths=true','-c','core.autocrlf=false','clone','--depth=1','--single-branch','--branch',$tag,'--no-local','--',$Upstream,$source)
    Set-Location $source
    if ((git.exe rev-parse HEAD) -ne $commit) { throw 'Upstream revision mismatch.' }
    Remove-Item -LiteralPath "$source\apps\web\src\components\T3Wordmark.tsx"
    Copy-Item -Path (Join-Path $PSScriptRoot 'src\*') -Destination $source -Recurse -Force
    Invoke-BuildStep $pnpm @('--filter','@t3tools/monorepo','--filter','@t3tools/web...','--filter','t3...','--filter','@t3tools/desktop...','--filter','@t3tools/scripts...','install','--frozen-lockfile','--ignore-scripts')
    Invoke-BuildStep node.exe @('apps/desktop/node_modules/electron/install.js')
    Invoke-BuildStep node.exe @('apps/desktop/scripts/ensure-electron-runtime.mjs')
    # Rust 的 panic 位置会保留依赖源文件的完整路径。
    $cargoHome = $env:CARGO_HOME ?? (Join-Path $HOME '.cargo')
    $rustupHome = $env:RUSTUP_HOME ?? (Join-Path $HOME '.rustup')
    $env:CARGO_ENCODED_RUSTFLAGS = @(
        "--remap-path-prefix=$source=/src",
        "--remap-path-prefix=$cargoHome=/cargo",
        "--remap-path-prefix=$rustupHome=/rustup"
    ) -join [char]31
    Invoke-BuildStep cargo.exe @('build','--locked','--release','--manifest-path','native/resource-monitor/Cargo.toml')
    $vp = Join-Path $source 'node_modules\.bin\vp.cmd'
    Set-Location "$source\apps\web"
    Invoke-BuildStep node.exe @('node_modules/gt/bin/main.js','generate','--check')
    Invoke-BuildStep $vp @('build')
    Set-Location "$source\apps\server"
    Invoke-BuildStep $vp @('pack')
    Set-Location "$source\apps\desktop"
    Invoke-BuildStep node.exe @('scripts/build-preview-annotation-css.mjs')
    Invoke-BuildStep $vp @('pack')
    Invoke-BuildStep pwsh.exe @('-NoProfile','-File',"$PSScriptRoot\Build-TaskbarBadge.ps1",'-OutputDirectory',"$source\apps\desktop\dist-electron",'-SourceRoot',$source)
    Set-Location $work
    Invoke-BuildStep node.exe @("$PSScriptRoot\Package.mjs",$source,$artifacts)
    $version = (Get-Content "$artifacts\stage\app\package.json" -Raw | ConvertFrom-Json).version
    $zip = Join-Path $output "L4-Code-$version-windows-x64.zip"
    [IO.Compression.ZipFile]::CreateFromDirectory("$artifacts\L4 Code", $zip, [IO.Compression.CompressionLevel]::Optimal, $true)
    $sha = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant()
    "$sha  $([IO.Path]::GetFileName($zip))" | Set-Content -LiteralPath "$zip.sha256" -Encoding ascii
    Write-Output "$zip  SHA256 $sha"
} finally {
    Pop-Location
    foreach ($name in 'CI','ASTRO_TELEMETRY_DISABLED','T3CODE_WEB_SOURCEMAP','APP_VERSION','L4_PUBLIC_BUILD','CARGO_ENCODED_RUSTFLAGS') {
        [Environment]::SetEnvironmentVariable($name, $null, 'Process')
    }
    foreach ($entry in $environment.GetEnumerator()) {
        [Environment]::SetEnvironmentVariable($entry.Key, $entry.Value, 'Process')
    }
}
