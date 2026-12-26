#requires -Version 7.2
[CmdletBinding()]
param(
    [string]$Upstream = 'https://github.com/pingdotgg/t3code.git',
    [string]$WorkDirectory = (Join-Path $PSScriptRoot '.build'),
    [switch]$AlsoBuildMacArm64,
    [switch]$MacArm64Only
)

$ErrorActionPreference = 'Stop'
$arch = [Runtime.InteropServices.RuntimeInformation]::ProcessArchitecture.ToString().ToLowerInvariant()
$platform = if ($IsWindows) { 'windows' } elseif ($IsMacOS) { 'macos' } else { 'linux' }
if ("$platform-$arch" -notin 'windows-x64','macos-arm64','macos-x64','linux-x64') { throw "Unsupported host: $platform-$arch" }
if ($AlsoBuildMacArm64 -and $MacArm64Only) { throw 'Choose only one Mac build mode.' }
if (($AlsoBuildMacArm64 -or $MacArm64Only) -and "$platform-$arch" -ne 'macos-x64') { throw 'Mac cross builds require an Intel Mac.' }
$tag = 'v0.1.18'
$commit = '54edf6af83e72fefa86c2977afdd762b9075101c'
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
foreach ($name in 'git','node','pnpm','cargo','pwsh') {
    $null = Get-Command $name -CommandType Application
}
$pnpm = (Get-Command pnpm -CommandType Application | Select-Object -First 1).Source
$originalPath = $env:PATH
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
    Invoke-BuildStep git @('-c','core.longpaths=true','-c','core.autocrlf=false','clone','--depth=1','--single-branch','--branch',$tag,'--no-local','--no-checkout','--',$Upstream,$source)
    Set-Location $source
    if ((git rev-parse HEAD) -ne $commit) { throw 'Upstream revision mismatch.' }
    # Unix 上 PowerShell 转交给原生命令的根目录通配符可能被展开，直接按目录名检出。
    $directories = @(git ls-tree -d --name-only HEAD | Where-Object { $_ -ne '.repos' })
    if ($LASTEXITCODE -or 'apps' -notin $directories) { throw 'Invalid upstream tree.' }
    Invoke-BuildStep git (@('sparse-checkout','set','--cone','--') + $directories)
    Invoke-BuildStep git @('-c','core.longpaths=true','-c','core.autocrlf=false','checkout','--detach',$commit)
    Remove-Item -LiteralPath "$source/apps/web/src/components/T3Wordmark.tsx"
    Copy-Item -Path (Join-Path $PSScriptRoot 'src/*') -Destination $source -Recurse -Force
    Invoke-BuildStep $pnpm @('--filter','@t3tools/monorepo','--filter','@t3tools/web...','--filter','t3...','--filter','@t3tools/desktop...','--filter','@t3tools/scripts...','install','--frozen-lockfile','--ignore-scripts')
    if ($IsWindows) { Invoke-BuildStep node @('apps/desktop/scripts/ensure-electron-runtime.mjs') }
    # Rust 的 panic 位置会保留依赖源文件的完整路径。
    $cargoHome = $env:CARGO_HOME ?? (Join-Path $HOME '.cargo')
    $rustupHome = $env:RUSTUP_HOME ?? (Join-Path $HOME '.rustup')
    $env:CARGO_ENCODED_RUSTFLAGS = @(
        "--remap-path-prefix=$source=/src",
        "--remap-path-prefix=$cargoHome=/cargo",
        "--remap-path-prefix=$rustupHome=/rustup"
    ) -join [char]31
    $vp = if ($IsWindows) { "$source/node_modules/.bin/vp.cmd" } else { "$source/node_modules/.bin/vp" }
    Set-Location "$source/apps/web"
    Invoke-BuildStep node @('node_modules/gt/bin/main.js','generate','--check')
    Invoke-BuildStep $vp @('build')
    # 只读固定上游提交提供的客户端公开配置。桌面桥接提供给前端，远程访问默认关闭。
    $connect = @{}
    foreach ($line in Get-Content -LiteralPath "$source/.env.example") {
        if ($line -match '^(T3CODE_(?:CLERK_PUBLISHABLE_KEY|CLERK_JWT_TEMPLATE|CLERK_CLI_OAUTH_CLIENT_ID|RELAY_URL))=(.+)$') {
            $connect[$Matches[1]] = $Matches[2]
            [Environment]::SetEnvironmentVariable($Matches[1], $Matches[2], 'Process')
        }
    }
    if ($connect.Count -ne 4) { throw 'Missing public T3 Connect settings.' }
    Set-Location "$source/apps/server"
    Invoke-BuildStep $vp @('pack')
    Set-Location "$source/apps/desktop"
    Invoke-BuildStep node @('scripts/build-preview-annotation-css.mjs')
    Invoke-BuildStep $vp @('pack')
    Set-Location $source
    $version = & node --input-type=module -e "import { DIY_VERSION } from './packages/shared/src/diyBranding.ts'; console.log(DIY_VERSION)"
    if ($LASTEXITCODE -or $version -notmatch '^\d+\.\d+\.\d+$') { throw 'Missing L4 Code version.' }
    $stem = "L4-Code-$version-$platform-$arch"
    if ($IsWindows) {
        Invoke-BuildStep cargo @('build','--locked','--release','--manifest-path','native/resource-monitor/Cargo.toml')
        Invoke-BuildStep cargo @('build','--locked','--release','--manifest-path','native/l4-update-helper/Cargo.toml')
        Invoke-BuildStep pwsh @('-NoProfile','-File',"$PSScriptRoot/Build-TaskbarBadge.ps1",'-OutputDirectory',"$source/apps/desktop/dist-electron",'-SourceRoot',$source)
        Invoke-BuildStep node @("$PSScriptRoot/Package.mjs",$source,$artifacts)
        [IO.Compression.ZipFile]::CreateFromDirectory("$artifacts/L4 Code", "$artifacts/$stem.zip", [IO.Compression.CompressionLevel]::Optimal, $true)
        $packages = @("$stem.zip")
    } else {
        Copy-Item -LiteralPath "$source/apps/web/dist" -Destination "$source/apps/server/dist/client" -Recurse
        Set-Location "$source/scripts"
        Invoke-BuildStep node @('--input-type=module','-e',"import sharp from 'sharp'; await sharp('../assets/diy/l4code.svg', {density: 1024}).resize(1024,1024).png().toFile('../assets/diy/icon.png')")
        Set-Location $source
        $env:PATH = "$source/node_modules/.bin:$originalPath"
        $target = if ($IsMacOS) { 'dmg' } else { 'AppImage' }
        $builder = if ($IsMacOS) { 'mac' } else { 'linux' }
        $architectures = if ($AlsoBuildMacArm64) { 'x64','arm64' } elseif ($MacArm64Only) { 'arm64' } else { $arch }
        $packages = @()
        foreach ($cpu in $architectures) {
            Invoke-BuildStep node @('scripts/build-desktop-artifact.ts','--platform',$builder,'--arch',$cpu,'--target',$target,'--skip-build','--output-dir',$artifacts)
            $packages += "L4-Code-$version-$platform-$cpu.$target"
            if ($IsLinux) { $packages += "$stem.deb" }
        }
    }
    foreach ($name in $packages) {
        $file = Join-Path $output $name
        if (Test-Path -LiteralPath $file) { throw "Output already exists: $file" }
        Copy-Item -LiteralPath (Join-Path $artifacts $name) -Destination $file
        $sha = (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant()
        "$sha  $name" | Set-Content -LiteralPath "$file.sha256" -Encoding ascii
        Write-Output "$file  SHA256 $sha"
    }
} finally {
    Pop-Location
    $env:PATH = $originalPath
    foreach ($name in 'CI','ASTRO_TELEMETRY_DISABLED','T3CODE_WEB_SOURCEMAP','APP_VERSION','L4_PUBLIC_BUILD','CARGO_ENCODED_RUSTFLAGS','T3CODE_CLERK_PUBLISHABLE_KEY','T3CODE_CLERK_JWT_TEMPLATE','T3CODE_CLERK_CLI_OAUTH_CLIENT_ID','T3CODE_RELAY_URL') {
        [Environment]::SetEnvironmentVariable($name, $null, 'Process')
    }
    foreach ($entry in $environment.GetEnumerator()) {
        [Environment]::SetEnvironmentVariable($entry.Key, $entry.Value, 'Process')
    }
}
