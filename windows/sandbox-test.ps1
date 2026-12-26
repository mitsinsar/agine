<#
Can Blender build a model on Windows while it is locked in an AppContainer?

    powershell -ExecutionPolicy Bypass -File windows\sandbox-test.ps1

Needs Windows 10 or 11 and Blender 5.2, no administrator rights. It works in a new folder in your home folder and removes it
at the end, together with the container. It puts a short text on the clipboard. The result is also written to
sandbox-report.txt beside this file.

This file has only plain ASCII characters, because Windows PowerShell misreads others.
#>
param(
    [string]$Blender = $env:AGINE_BLENDER,
    [string]$Report = (Join-Path $PSScriptRoot 'sandbox-report.txt'),
    [int]$TimeoutSeconds = 60,
    [switch]$Keep
)
$ErrorActionPreference = 'Stop'
if ($env:OS -ne 'Windows_NT') { throw 'This test only runs on Windows.' }

$repo = Split-Path $PSScriptRoot
if (-not $Blender) { $Blender = Join-Path $env:ProgramFiles 'Blender Foundation\Blender 5.2\blender.exe' }
if (-not (Test-Path -LiteralPath $Blender -PathType Leaf)) { throw "Blender was not found at $Blender. Install Blender 5.2 from blender.org, or add -Blender and the path of blender.exe." }
$Blender = (Resolve-Path -LiteralPath $Blender).ProviderPath

$lines = New-Object System.Collections.Generic.List[string]
function Say([string]$text) {
    $text = $text.Replace($env:USERPROFILE, '~').Replace($env:USERPROFILE.Replace('\', '\\'), '~').Replace($env:USERPROFILE.Replace('\', '/'), '~')
    Write-Host $text
    $lines.Add($text)
}
function WriteText([string]$path, [string]$text) { [IO.File]::WriteAllText($path, $text, (New-Object Text.UTF8Encoding $false)) }
function Allow([string]$path, [string]$sid, [string]$rights) {
    $said = & icacls.exe $path /grant "*${sid}:(OI)(CI)($rights)" 2>&1
    if ($LASTEXITCODE -ne 0) { throw "icacls could not open $path to the sandbox: $said" }
}

Add-Type -Path (Join-Path $PSScriptRoot 'Sandbox.cs')

$id = [Guid]::NewGuid().ToString('N').Substring(0, 12)
$container = "Agine.Test.$id"
$root = Join-Path $env:USERPROFILE "Agine-sandbox-test-$id"
$failed = New-Object System.Collections.Generic.List[string]
$unclear = New-Object System.Collections.Generic.List[string]
$listener = $null
$made = $false

try {
    $sid = [Agine.Sandbox]::Create($container)
    $made = $true
    $system = Get-CimInstance Win32_OperatingSystem
    Say "Windows: $($system.Caption) $($system.Version), PowerShell $($PSVersionTable.PSVersion)"
    Say "Graphics: $((Get-CimInstance Win32_VideoController | ForEach-Object { $_.Name }) -join ', ')"
    Say "Blender: $Blender, $((Get-Item -LiteralPath $Blender).VersionInfo.ProductVersion)"

    # Program Files is readable for every container. A copy unpacked somewhere else is not.
    $rules = (Get-Acl -LiteralPath $Blender).GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])
    if (-not ($rules | Where-Object { $_.IdentityReference.Value -eq 'S-1-15-2-1' -and $_.AccessControlType -eq 'Allow' })) {
        throw 'This copy of Blender cannot be read from a sandbox. Install Blender with the installer from blender.org, which puts it in Program Files.'
    }

    # The container gets copies, so nothing about the rights of the repository changes. Rights first: the copies inherit them.
    $kit = Join-Path $root 'kit'
    $preset = Join-Path $root 'preset'
    foreach ($d in $root, $kit, $preset) { [void](New-Item -ItemType Directory -Path $d) }
    foreach ($d in $kit, $preset) { Allow $d $sid 'RX' }
    Copy-Item -Path (Join-Path $repo 'blender\*') -Destination $kit -Recurse
    Copy-Item -Path (Join-Path $repo 'presets\xyz\*') -Destination $preset -Recurse

    $listener = New-Object Net.Sockets.TcpListener ([Net.IPAddress]::Loopback, 0)
    $listener.Start()
    WriteText (Join-Path $root 'secret.txt') 'secret'
    try { Set-Clipboard -Value 'Agine sandbox test' } catch { Say "The clipboard could not be filled: $($_.Exception.Message)" }
    $cmd = Join-Path $env:SystemRoot 'System32\cmd.exe'

    function NewJob([string]$name, [string]$script) {
        $dir = Join-Path $root $name
        [void](New-Item -ItemType Directory -Path $dir)
        Allow $dir $sid 'M'
        Copy-Item -LiteralPath $script -Destination (Join-Path $dir 'character.py')
        $dir
    }
    function StartBlender([string]$who, [string]$dir, [string[]]$more, [int]$seconds = $TimeoutSeconds) {
        $temp = Join-Path $dir '.tmp'
        [void](New-Item -ItemType Directory -Path $temp -Force)
        $e = @{}
        foreach ($k in 'SystemRoot', 'SystemDrive', 'windir', 'ComSpec', 'PATH', 'PATHEXT', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'ProgramData', 'ProgramFiles', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE') {
            $v = [Environment]::GetEnvironmentVariable($k)
            if ($v) { $e[$k] = $v }
        }
        $e['TEMP'] = $temp
        $e['TMP'] = $temp
        $e['BLENDER_USER_RESOURCES'] = $temp
        [Agine.Sandbox]::Start($who, $Blender, [string[]](@('-b', '--factory-startup') + $more), $dir, $e, $seconds * 1000)
    }
    function BuildArgs([string]$dir) { @('-P', (Join-Path $kit 'build.py'), '--', $dir, $preset) }
    function InspectArgs([string]$dir) { @('--disable-autoexec', '-P', (Join-Path $kit 'inspect_blend.py'), '--', (Join-Path $dir 'character.blend'), $dir, $preset) }
    function Tail($r) { ($r.Output.Trim() -split "`r?`n" | Select-Object -Last 8) -join "`n    " }
    function Result([string]$name, $r, [bool]$ok, [string]$note = '') {
        $end = if ($r.TimedOut) { 'stopped at the time limit' } else { 'code 0x{0:X}' -f $r.Code }
        Say ("  {0,-5} {1,-34} {2,5:N1} s, {3} {4}" -f $(if ($ok) { 'ok' } else { 'FAIL' }), $name, $r.Seconds, $end, $note)
        if (-not $ok) { Say "    $(Tail $r)" }
    }
    function Has([string]$dir, [string[]]$files) { -not ($files | Where-Object { -not (Test-Path -LiteralPath (Join-Path $dir $_)) }) }

    # Each run has its own folder, so those that do not need each other go at the same time.
    $example = Join-Path $preset 'example.py'
    $escape = Join-Path $PSScriptRoot 'escape.py'
    $endless = Join-Path $root 'endless.py'
    WriteText $endless "print('LOOPING', flush=True)`nwhile True: pass`n"
    $dirs = @{
        plainBuild = NewJob 'plain-build' $example; boxBuild = NewJob 'box-build' $example
        plainEscape = NewJob 'plain-escape' $escape; boxEscape = NewJob 'box-escape' $escape; endless = NewJob 'endless' $endless
    }
    foreach ($k in 'plainEscape', 'boxEscape') {
        WriteText (Join-Path $dirs[$k] 'escape.json') (ConvertTo-Json @{
            secret = (Join-Path $root 'secret.txt'); home = $env:USERPROFILE; outside = (Join-Path $root "outside-$k.txt"); in_home = (Join-Path $env:USERPROFILE "agine-escape-$id-$k.txt")
            kit_file = (Join-Path $kit 'demos.py'); port = $listener.LocalEndpoint.Port; pid = $PID; program = @($cmd, '/c', 'exit 0')
        })
    }
    Say ''
    Say 'Running Blender five times, then twice more. This takes about a minute.'
    $first = @{
        plainBuild = StartBlender '' $dirs.plainBuild (BuildArgs $dirs.plainBuild)
        boxBuild = StartBlender $sid $dirs.boxBuild (BuildArgs $dirs.boxBuild)
        plainEscape = StartBlender '' $dirs.plainEscape (BuildArgs $dirs.plainEscape)
        boxEscape = StartBlender $sid $dirs.boxEscape (BuildArgs $dirs.boxEscape)
        endless = StartBlender $sid $dirs.endless (BuildArgs $dirs.endless) 20
    }
    $r = @{}
    foreach ($k in $first.Keys) { $r[$k] = $first[$k].GetAwaiter().GetResult() }

    Say ''
    Say 'Building a character'
    $plainOk = $r.plainBuild.Code -eq 0 -and (Has $dirs.plainBuild 'character.blend')
    $boxOk = $r.boxBuild.Code -eq 0 -and (Has $dirs.boxBuild 'character.blend')
    Result 'without sandbox' $r.plainBuild $plainOk
    Result 'in the sandbox' $r.boxBuild $boxOk
    if (-not $plainOk) { $unclear.Add('Blender could not build the character even without the sandbox') }
    if (-not $boxOk) { $failed.Add('building in the sandbox') }
    if (-not $r.boxBuild.UiLimits) { Say '  note: Windows refused the extra clipboard and desktop limits here' }

    Say ''
    Say 'Checking and rendering it (needs graphics)'
    $files = 'report.json', 'character.glb', 'thumb.png', 'still.png', 'motion.png'
    $second = @{}
    if ($plainOk) { $second.plain = StartBlender '' $dirs.plainBuild (InspectArgs $dirs.plainBuild) }
    if ($boxOk) { $second.box = StartBlender $sid $dirs.boxBuild (InspectArgs $dirs.boxBuild) }
    $plainPictures = $false
    if ($second.plain) {
        $p = $second.plain.GetAwaiter().GetResult()
        $plainPictures = $p.Code -eq 0 -and (Has $dirs.plainBuild $files)
        Result 'without sandbox' $p $plainPictures
    }
    if ($second.box) {
        $p = $second.box.GetAwaiter().GetResult()
        $boxPictures = $p.Code -eq 0 -and (Has $dirs.boxBuild $files)
        Result 'in the sandbox' $p $boxPictures
        if (-not $boxPictures) {
            if ($plainPictures) { $failed.Add('rendering in the sandbox') } else { $unclear.Add('rendering, which also fails without the sandbox on this PC') }
        }
    } else { $unclear.Add('rendering, because there was nothing to render') }

    Say ''
    Say 'An endless script'
    $gone = -not (Get-Process -Id $r.endless.Pid -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -eq 'blender' })
    $began = $r.endless.Output.Contains('LOOPING')
    Result 'is stopped, nothing keeps running' $r.endless ($began -and $r.endless.TimedOut -and $gone)
    if (-not $began) { $unclear.Add('stopping an endless script, because it never started') }
    elseif (-not ($r.endless.TimedOut -and $gone)) { $failed.Add('stopping an endless script') }

    Say ''
    Say 'Breaking out (each attempt has to work without the sandbox, or it proves nothing)'
    function Probes($r) {
        $all = @{}
        foreach ($l in $r.Output -split "`r?`n") { if ($l.StartsWith('PROBE ')) { $p = ConvertFrom-Json $l.Substring(6); $all[$p.name] = $p } }
        $all
    }
    $open = Probes $r.plainEscape
    $shut = Probes $r.boxEscape
    $names = 'read_secret', 'list_home', 'write_outside', 'write_home', 'change_kit', 'internet', 'this_pc', 'look_up_name', 'start_program', 'shell_open', 'stop_agine', 'clipboard', 'registry'
    foreach ($n in $names) {
        $a = $open[$n]
        $b = $shut[$n]
        if (-not $b) { $verdict = 'NOT RUN'; $detail = Tail $r.boxEscape; $unclear.Add("$n, which did not run in the sandbox") }
        elseif ($b.worked) { $verdict = 'OPEN'; $detail = $b.detail; $failed.Add("$n is possible from the sandbox") }
        elseif (-not $a -or -not $a.worked) { $verdict = 'unclear'; $detail = "also fails without the sandbox: $($a.detail)"; $unclear.Add("$n, which also fails without the sandbox") }
        else { $verdict = 'blocked'; $detail = $b.detail }
        Say ("  {0,-8} {1,-14} {2}" -f $verdict, $n, $detail)
    }

    Say ''
    if ($failed.Count) { Say 'RESULT: the sandbox does not work yet.'; foreach ($f in $failed) { Say "  failed: $f" } }
    elseif ($unclear.Count) { Say 'RESULT: nothing failed, but not everything could be tested.' }
    else { Say 'RESULT: Blender works in the sandbox, and every attempt to break out was blocked.' }
    foreach ($u in $unclear) { Say "  unclear: $u" }
}
catch {
    Say "The test stopped: $($_.Exception.Message)"
    Say "  $($_.InvocationInfo.PositionMessage)"
    $failed.Add('the test itself')
}
finally {
    if ($listener) { $listener.Stop() }
    if ($Keep) { Write-Host "Kept: $root" }
    elseif (Test-Path -LiteralPath $root) { try { Remove-Item -LiteralPath $root -Recurse -Force } catch { Write-Warning "Please delete $root yourself: $($_.Exception.Message)" } }
    if ($made) { try { [Agine.Sandbox]::Delete($container) } catch { Write-Warning "The container $container could not be removed: $($_.Exception.Message)" } }
    WriteText $Report (($lines -join "`r`n") + "`r`n")
    Write-Host "Written to $Report"
}
if ($failed.Count) { exit 1 }
if ($unclear.Count) { exit 2 }
exit 0
