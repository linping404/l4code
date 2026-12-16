#requires -Version 7.2
[CmdletBinding()]
param(
    [switch]$RecoverOnly,
    [string]$Executable,
    [string]$CallbackScript,
    [string]$UserData
)

$ErrorActionPreference = 'Stop'
$classes = 'Software\Classes'
$scheme = 't3code'
$root = "$classes\$scheme"
$path = "$root\shell\open\command"
$backup = 'L4Code.OAuth.Previous'
$user = [Microsoft.Win32.Registry]::CurrentUser
$mutex = [Threading.Mutex]::new($false, "Local\L4Code-OAuth-$scheme")

function Restore-LoginHandler {
    $key = $user.OpenSubKey($path, $true)
    if (!$key) { return }
    try {
        $saved = $key.GetValue($backup)
        if (!$saved) { return }
        $state = $saved | ConvertFrom-Json
        # 官方版在授权期间启动时可能已经重新注册，保留它刚写入的值。
        if ($key.GetValue('') -ceq $state.temporary) {
            if ($state.previous) { $key.SetValue('', $state.previous) }
            else { $key.DeleteValue('') }
        }
        $key.DeleteValue($backup)
    } finally { $key.Dispose() }

    if ($state.previous) { return }
    # 仅清理由本次登录新建、且没有被别的程序接管的空项。
    foreach ($name in @($path, "$root\shell\open", "$root\shell", $root)) {
        $key = $user.OpenSubKey($name, $true)
        if (!$key) { continue }
        try {
            if ($key.SubKeyCount) { return }
            if ($name -eq $root -and $key.GetValue('') -ceq "URL:$scheme" -and $key.ValueCount -eq 2 -and $key.GetValue('URL Protocol') -ceq '') {
                $key.DeleteValue('URL Protocol')
                $key.DeleteValue('')
            }
            if ($key.ValueCount) { return }
        } finally { $key.Dispose() }
        $user.DeleteSubKey($name, $false)
    }
}

$locked = $false
try {
    try { $locked = $mutex.WaitOne(0) }
    catch [Threading.AbandonedMutexException] { $locked = $true }
    if (!$locked) {
        if ($RecoverOnly) { return }
        throw '已有登录正在进行。'
    }
    Restore-LoginHandler
    if ($RecoverOnly) { return }
    foreach ($item in @($Executable, $CallbackScript, $UserData)) {
        if (![IO.Path]::IsPathFullyQualified($item) -or $item.Contains('"') -or !(Test-Path -LiteralPath $item)) {
            throw '登录回调路径无效。'
        }
    }
    $temporary = '"{0}" "--user-data-dir={1}" "{2}" -- "%1"' -f $Executable, $UserData, $CallbackScript
    $existing = $user.OpenSubKey($root)
    if ($existing) {
        $existing.Dispose()
        $key = $user.OpenSubKey($path, $true)
        if (!$key) { throw '当前协议配置不支持临时切换。' }
    } else {
        $key = $user.CreateSubKey($path)
    }
    try {
        $previous = $key.GetValue('')
        if ($existing -and (!$previous -or $key.GetValueKind('') -ne 'String' -or $key.GetValue('DelegateExecute') -ne $null)) {
            throw '当前协议配置不支持临时切换。'
        }
        $key.SetValue($backup, (@{ previous = $previous; temporary = $temporary } | ConvertTo-Json -Compress))
        $key.SetValue('', $temporary)
        if (!$existing) {
            $protocol = $user.OpenSubKey($root, $true)
            try {
                $protocol.SetValue('', "URL:$scheme")
                $protocol.SetValue('URL Protocol', '')
            } finally { $protocol.Dispose() }
        }
    } finally { $key.Dispose() }
    [Console]::WriteLine('READY')
    # 主进程退出或崩溃会关闭管道。即使它卡住，也只比 Clerk 的三分钟超时多等五秒。
    $reader = [IO.StreamReader]::new([Console]::OpenStandardInput())
    $null = $reader.ReadLineAsync().Wait(185000)
} finally {
    if ($locked) {
        try { Restore-LoginHandler } finally { $mutex.ReleaseMutex() }
    }
    $mutex.Dispose()
}
