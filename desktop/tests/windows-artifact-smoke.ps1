# Windows PowerShell 5.1. Use the actual packaged executable, not an Electron
# debug launch or a modified application. Only disposable GitHub-hosted runners
# are allowed. No real accounts/sites, no security or antivirus overrides.
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('installed', 'portable')][string]$Mode,
  [Parameter(Mandatory = $true)][string]$ArtifactDirectory
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

if ($env:GITHUB_ACTIONS -cne 'true' -or $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or
    $env:RUNNER_OS -cne 'Windows' -or [Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT) {
  throw 'Windows QA runs only on a fresh GitHub-hosted Windows runner.'
}
function Is-ChildPath([string]$Path, [string]$Parent) {
  $full = [IO.Path]::GetFullPath($Path)
  $prefix = [IO.Path]::GetFullPath($Parent).TrimEnd([char[]]@([char]92, [char]47)) + [IO.Path]::DirectorySeparatorChar
  return $full.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)
}
function Ordinary-File([string]$Path) {
  $item = Get-Item -LiteralPath $Path -Force -ErrorAction Stop
  if ($item.PSIsContainer -or $item.Length -le 0 -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    throw 'Expected a non-empty ordinary file in the QA directory.'
  }
  return $item
}
function Assert-ProcessAbsent {
  if (@(Get-Process -Name 'TimurBrowser' -ErrorAction SilentlyContinue).Count -ne 0) {
    throw 'A TimurBrowser process already exists; refusing to run against it.'
  }
}
function Assert-NoProfile {
  # Name/metadata checks only; never inspect, replace or erase profile contents.
  $folders = @([Environment]::GetFolderPath([Environment+SpecialFolder]::ApplicationData), $env:APPDATA) |
    Where-Object { $_ } | Select-Object -Unique
  if (@($folders).Count -eq 0) { throw 'Could not verify an unused test profile.' }
  foreach ($folder in $folders) {
    foreach ($name in @('nova-browser', 'Nova')) {
      try {
        $item = Get-Item -LiteralPath (Join-Path $folder $name) -Force -ErrorAction Stop
      } catch {
        if ($_.CategoryInfo.Category -ne [System.Management.Automation.ErrorCategory]::ObjectNotFound) { throw }
        continue
      }
      if ($null -ne $item) { throw 'A pre-existing browser profile is present; refusing to launch.' }
    }
  }
}

$runnerRoot = (Get-Item -LiteralPath $env:RUNNER_TEMP -ErrorAction Stop).FullName
$artifactRoot = (Get-Item -LiteralPath $ArtifactDirectory -Force -ErrorAction Stop)
if (-not $artifactRoot.PSIsContainer -or ($artifactRoot.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
    -not (Is-ChildPath $artifactRoot.FullName $runnerRoot)) { throw 'Artifacts must be in the dedicated runner temp area.' }
$version = (Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot '..\package.json') | ConvertFrom-Json).version
$manifestFile = Ordinary-File (Join-Path $artifactRoot.FullName 'manifest.json')
$manifest = Get-Content -Raw -LiteralPath $manifestFile.FullName | ConvertFrom-Json
if ($manifest.commit -cne $env:GITHUB_SHA -or $manifest.version -cne $version -or @($manifest.files).Count -ne 2) {
  throw 'Artifact manifest does not describe this checkout.'
}
$verified = @{}
foreach ($name in @("TimurBrowser-Setup-$version.exe", "TimurBrowser-Portable-$version.exe")) {
  $entries = @($manifest.files | Where-Object { $_.name -ceq $name })
  if ($entries.Count -ne 1 -or $entries[0].sha256 -notmatch '^[A-Fa-f0-9]{64}$') { throw 'Missing or invalid artifact manifest entry.' }
  $file = Ordinary-File (Join-Path $artifactRoot.FullName $name)
  if ($file.Length -ne $entries[0].bytes -or (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash -ine $entries[0].sha256) {
    throw 'Artifact size or SHA-256 does not match the same-run manifest.'
  }
  $verified[$name] = $file.FullName
}
Assert-ProcessAbsent
Assert-NoProfile

$qaRoot = Join-Path $runnerRoot ('timurbrowser-smoke-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $qaRoot -ErrorAction Stop | Out-Null
$privateTemp = Join-Path $qaRoot 'temp'
New-Item -ItemType Directory -Path $privateTemp -ErrorAction Stop | Out-Null
$installedExe = $null
if ($Mode -eq 'installed') {
  $installDir = Join-Path $qaRoot 'install'
  $setup = $verified["TimurBrowser-Setup-$version.exe"]
  # NSIS /D must be the final argument and must not be quoted, even for spaces.
  # No elevation, force-run, CRC override, uninstall or cleanup commands.
  $installer = Start-Process -FilePath $setup -ArgumentList "/S /D=$installDir" -PassThru
  if (-not $installer.WaitForExit(180000)) { throw 'NSIS installer did not finish in three minutes.' }
  if ($installer.ExitCode -ne 0) { throw "NSIS installer failed, exit code $($installer.ExitCode)." }
  $installedExe = (Ordinary-File (Join-Path $installDir 'TimurBrowser.exe')).FullName
  if (-not (Is-ChildPath $installedExe $qaRoot)) { throw 'Installed executable escaped the test directory.' }
  [void](Ordinary-File (Join-Path $installDir 'resources\app.asar'))
  # The pinned assisted silent installer should not auto-launch without force-run.
  Assert-ProcessAbsent
  Assert-NoProfile
  Write-Host 'PASS: NSIS installed the packaged executable and app.asar into a new QA directory.'
}

Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$tabCondition = [System.Windows.Automation.PropertyCondition]::new(
  [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
  [System.Windows.Automation.ControlType]::TabItem
)
$buttonCondition = [System.Windows.Automation.PropertyCondition]::new(
  [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
  [System.Windows.Automation.ControlType]::Button
)
$descendants = [System.Windows.Automation.TreeScope]::Descendants

function Find-OwnedWindow([Diagnostics.Process]$Launcher) {
  $Launcher.Refresh()
  if ($Launcher.HasExited) { throw "Packaged process exited before startup: $($Launcher.ExitCode)." }
  if ($Mode -eq 'installed') {
    # Start-Process can return before the native main module/window exists,
    # particularly on the second launch. No native identity is accepted until
    # a real window and nonempty verified executable path both exist.
    if ($Launcher.MainWindowHandle -eq [IntPtr]::Zero) { return $null }
    $observedPath = $Launcher.Path
    if ([string]::IsNullOrWhiteSpace($observedPath)) { return $null }
    if ($observedPath -ine $installedExe) { throw 'Installed process identity did not match the tested artifact.' }
    return $Launcher
  }
  # electron-builder portable.nsi uses ExecWait and an extracted program under
  # its private TEMP directory. Accept only the wrapper's direct child, never a
  # process belonging to another application or another existing profile.
  foreach ($process in @(Get-Process -Name 'TimurBrowser' -ErrorAction SilentlyContinue)) {
    $process.Refresh()
    if ($process.HasExited -or $process.MainWindowHandle -eq [IntPtr]::Zero) { continue }
    if (-not $process.Path -or -not (Is-ChildPath $process.Path $privateTemp)) { continue }
    $native = Get-CimInstance -ClassName Win32_Process -Filter "ProcessId=$($process.Id)"
    if ($null -eq $native -or $native.ParentProcessId -ne $Launcher.Id) { continue }
    return $process
  }
  return $null
}
function Wait-OwnedWindow([Diagnostics.Process]$Launcher) {
  $deadline = [DateTime]::UtcNow.AddSeconds(90)
  do {
    $process = Find-OwnedWindow $Launcher
    if ($null -ne $process) { return $process }
    Start-Sleep -Milliseconds 500
  } while ([DateTime]::UtcNow -lt $deadline)
  throw 'No owned native browser window appeared within 90 seconds.'
}
function Wait-LocalTabs([Diagnostics.Process]$Process, [int]$Expected) {
  $deadline = [DateTime]::UtcNow.AddSeconds(45)
  do {
    $Process.Refresh()
    if ($Process.HasExited) { throw 'Browser exited before verified local tabs were ready.' }
    try {
      if ($Process.MainWindowHandle -ne [IntPtr]::Zero -and $Process.MainWindowTitle -eq 'TimurBrowser') {
        $window = [System.Windows.Automation.AutomationElement]::FromHandle($Process.MainWindowHandle)
        if ($null -ne $window -and -not $window.Current.IsOffscreen) {
          $tabs = @($window.FindAll($descendants, $tabCondition))
          $buttons = @($window.FindAll($descendants, $buttonCondition))
          $local = @($buttons | Where-Object { $_.Current.Name -eq 'Локальная стартовая страница' -and -not $_.Current.IsOffscreen })
          $newTab = @($buttons | Where-Object { $_.Current.Name -eq 'Новая вкладка' -and $_.Current.IsEnabled -and -not $_.Current.IsOffscreen })
          # TabItems are dynamically generated by the actual renderer; the
          # local-site aria-label is assigned only after verified guest commit.
          if ($tabs.Count -eq $Expected -and $local.Count -eq 1 -and $newTab.Count -eq 1) {
            return [pscustomobject]@{ NewTab = $newTab[0] }
          }
        }
      }
    } catch [System.Windows.Automation.ElementNotAvailableException] { }
    Start-Sleep -Milliseconds 500
  } while ([DateTime]::UtcNow -lt $deadline)
  # A visible title or a live process by itself is not a pass. If this runner
  # cannot expose a desktop/accessibility tree, report QA failure, not success.
  throw "Did not observe $Expected renderer tabs and a verified local start page via Windows UI Automation."
}
function Close-OwnedWindow([Diagnostics.Process]$Process, [Diagnostics.Process]$Launcher) {
  $Process.Refresh()
  if ($Process.HasExited) { throw 'Owned browser exited before normal close.' }
  # Keep the existing .NET Process object's native handle open while the
  # identified process is alive. Get-Process alone can leave ExitCode empty
  # after a short-lived portable child exits; never accept missing evidence.
  if ($Process.Handle -eq [IntPtr]::Zero) { throw 'Owned browser process handle unavailable.' }
  if ($Mode -eq 'portable' -and $Launcher.Handle -eq [IntPtr]::Zero) { throw 'Portable wrapper process handle unavailable.' }
  if (-not $Process.CloseMainWindow()) { throw 'Could not close the verified native browser window normally.' }
  if (-not $Process.WaitForExit(30000)) { throw 'Native browser process did not exit after normal window close.' }
  $exitCode = $Process.ExitCode
  if ($exitCode -isnot [int] -or $exitCode -ne 0) { throw "Native browser returned missing or nonzero exit code: $exitCode." }
  if ($Mode -eq 'portable') {
    if (-not $Launcher.WaitForExit(30000)) { throw 'Portable launcher did not exit after browser close.' }
    $wrapperExitCode = $Launcher.ExitCode
    if ($wrapperExitCode -isnot [int] -or $wrapperExitCode -ne 0) { throw "Portable wrapper returned missing or nonzero exit code: $wrapperExitCode." }
  }
  # Electron sub-processes can exit just after the main process. Do not kill
  # them or report successful teardown until the isolated runner has none.
  $deadline = [DateTime]::UtcNow.AddSeconds(10)
  while (@(Get-Process -Name 'TimurBrowser' -ErrorAction SilentlyContinue).Count -ne 0 -and [DateTime]::UtcNow -lt $deadline) {
    Start-Sleep -Milliseconds 250
  }
  Assert-ProcessAbsent
}
function Start-TestLaunch([int]$Expected, [bool]$AddTab) {
  Assert-ProcessAbsent
  $oldTemp = $env:TEMP; $oldTmp = $env:TMP
  $browser = $null; $launcher = $null
  try {
    # The runner has no real user profile. Put any portable extraction into
    # its own new temp folder. Do not modify player security flags or settings.
    $env:TEMP = $privateTemp; $env:TMP = $privateTemp
    $exe = if ($Mode -eq 'installed') { $installedExe } else { $verified["TimurBrowser-Portable-$version.exe"] }
    $launcher = Start-Process -FilePath $exe -WorkingDirectory (Split-Path -Parent $exe) -PassThru
    $browser = Wait-OwnedWindow $launcher
    $surface = Wait-LocalTabs $browser $Expected
    Write-Host "PASS: actual $Mode browser window and $Expected verified local tab(s)."
    if ($AddTab) {
      $invoke = [System.Windows.Automation.InvokePattern]$surface.NewTab.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
      $invoke.Invoke()
      [void](Wait-LocalTabs $browser ($Expected + 1))
      Write-Host 'PASS: native accessibility action opened one more verified local tab (no external navigation).'
    }
    Close-OwnedWindow $browser $launcher
    Write-Host 'PASS: normal window close exited cleanly.'
  } finally {
    $env:TEMP = $oldTemp; $env:TMP = $oldTmp
    # On a failed test, attempt only a normal close of the known owned window.
    # No force kill or profile deletion. The disposable CI runner is retired.
    if ($null -ne $browser) {
      try { if (-not $browser.HasExited) { [void]$browser.CloseMainWindow() } } catch { }
    }
  }
}

Start-TestLaunch 1 $true
# Reopen the same real installed/portable program and verify the application's
# own synthetic two-tab checkpoint is restored, not a second hidden instance.
Start-TestLaunch 2 $false
Write-Host "PASS: $Mode artifact fresh startup, second local tab, clean exit, relaunch and synthetic two-tab restoration. No release produced."
