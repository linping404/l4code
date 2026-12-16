#requires -Version 7.2
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$OutputDirectory,
    [Parameter(Mandatory)][string]$SourceRoot
)

$ErrorActionPreference = 'Stop'
$source = Join-Path $SourceRoot 'native\windows-taskbar\TaskbarBadge.cpp'
$installer = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer'
$locator = Join-Path $installer 'vswhere.exe'
if (Test-Path -LiteralPath $locator) {
    $vs = & $locator -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
}
if (-not $vs) {
    Write-Warning '未安装 MSVC x64 工具，Windows 任务栏将沿用 Electron 角标。'
    return
}

$env:PATH = "$installer;$env:PATH"
Import-Module "$vs\Common7\Tools\Microsoft.VisualStudio.DevShell.dll"
Enter-VsDevShell -VsInstallPath $vs -SkipAutomaticLocation -DevCmdArguments '-arch=x64 -host_arch=x64 -no_logo'
$out = (Resolve-Path -LiteralPath $OutputDirectory).Path
$obj = Join-Path $SourceRoot '.validation\obj\taskbar'
$null = [IO.Directory]::CreateDirectory($obj)
& cl.exe /nologo /utf-8 /std:c++17 /O2 /MT /EHsc /LD /W4 "/Fo$obj\TaskbarBadge.obj" $source `
    /link "/IMPLIB:$obj\TaskbarBadge.lib" "/OUT:$out\L4TaskbarBadge.dll" user32.lib ole32.lib gdiplus.lib uuid.lib
if ($LASTEXITCODE) { throw "任务栏角标编译失败，退出码为 $LASTEXITCODE。" }
