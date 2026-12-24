param(
  [Parameter(Mandatory=$true)][int]$TargetPid,
  [Parameter(Mandatory=$true)][ValidateSet('focus','permission-allow','download-save','download-cancel')][string]$Mode,
  [Parameter(Mandatory=$true)][string]$Expected,
  [string]$SavePath = '',
  [string]$QaRoot = '',
  [string]$ReadyPath = '',
  [string]$GoPath = ''
)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_OS -ne 'Windows' -or -not $QaRoot) {
  throw 'Native UI QA is restricted to the disposable Windows Actions runner'
}
$qaFull = [IO.Path]::GetFullPath($QaRoot)
if (-not $qaFull.StartsWith([IO.Path]::GetFullPath($env:RUNNER_TEMP) + [IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)) { throw 'Synthetic root mismatch' }
foreach($marker in @($ReadyPath,$GoPath)){
  if($marker -and -not ([IO.Path]::GetFullPath($marker)).StartsWith($qaFull + [IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)){throw 'Marker outside synthetic root'}
}
if (($ReadyPath -or $GoPath) -and ($Mode -ne 'permission-allow' -or -not $ReadyPath -or -not $GoPath)) {throw 'Invalid native gate markers'}
if ($Mode -eq 'download-save') {
  $full = [IO.Path]::GetFullPath($SavePath)
  if (-not $full.StartsWith($qaFull + [IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)) { throw 'Save target outside synthetic root' }
}
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$root = [System.Windows.Automation.AutomationElement]::RootElement
$children = [System.Windows.Automation.TreeScope]::Children
$descendants = [System.Windows.Automation.TreeScope]::Descendants
$pidCondition = [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ProcessIdProperty,$TargetPid)
$trueCondition = [System.Windows.Automation.Condition]::TrueCondition
function Invoke-VerifiedButton([System.Windows.Automation.AutomationElement]$element,[string[]]$names) {
  $items = $element.FindAll($descendants,$trueCondition)
  foreach ($item in $items) {
    if ($item.Current.ProcessId -ne $TargetPid) { continue }
    if ($item.Current.ControlType -ne [System.Windows.Automation.ControlType]::Button) { continue }
    if ($names -notcontains $item.Current.Name -or -not $item.Current.IsEnabled) { continue }
    $pattern = $null
    if ($item.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern,[ref]$pattern)) {
      $pattern.Invoke(); return $true
    }
  }
  return $false
}
$end = [DateTime]::UtcNow.AddSeconds(22)
$ready=$false
while ([DateTime]::UtcNow -lt $end) {
  foreach ($win in $root.FindAll($children,$pidCondition)) {
    try {
      if ($win.Current.ProcessId -ne $TargetPid -or $win.Current.IsOffscreen) { continue }
      if ($Mode -eq 'focus') {
        if ($win.Current.Name -eq $Expected) {
          $win.SetFocus()
          Write-Output 'Focused verified synthetic browser window'
          exit 0
        }
        continue
      }
      $items = $win.FindAll($descendants,$trueCondition)
      $matched = $win.Current.Name.Contains($Expected)
      if (-not $matched) {
        foreach ($item in $items) {
          if ($item.Current.ProcessId -eq $TargetPid -and $item.Current.Name.Contains($Expected)) { $matched=$true;break }
        }
      }
      if (-not $matched) { continue }
      if ($Mode -eq 'permission-allow') {
        if($ReadyPath -and -not $ready){
          [IO.File]::WriteAllText($ReadyPath,'verified synthetic modal visible')
          $ready=$true
        }
        if($GoPath -and -not (Test-Path -LiteralPath $GoPath)){continue}
        if (Invoke-VerifiedButton $win @('Разрешить до перехода')) { Write-Output 'Approved verified synthetic HTTPS prompt'; exit 0 }
      } elseif ($Mode -eq 'download-cancel') {
        if (Invoke-VerifiedButton $win @('Cancel','Отмена')) { Write-Output 'Cancelled verified synthetic save dialog'; exit 0 }
      } else {
        $filename = $null
        foreach ($item in $items) {
          if ($item.Current.ProcessId -ne $TargetPid -or $item.Current.ControlType -ne [System.Windows.Automation.ControlType]::Edit -or -not $item.Current.IsEnabled) { continue }
          if ($item.Current.AutomationId -eq '1001' -or @('File name:','File name','Имя файла:','Имя файла') -contains $item.Current.Name) {
            $pattern=$null
            if ($item.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern,[ref]$pattern) -and -not $pattern.Current.IsReadOnly) {
              $filename=$pattern;break
            }
          }
        }
        if ($filename) {
          $filename.SetValue($full)
          if (Invoke-VerifiedButton $win @('Save','Сохранить')) { Write-Output 'Saved to verified synthetic destination'; exit 0 }
        }
      }
    } catch [System.Windows.Automation.ElementNotAvailableException] { continue }
  }
  if($ready -and (Test-Path -LiteralPath $GoPath)){
    # Navigation may dismiss the modal before its button can be invoked.
    # Check verified-modal absence and let the actual new-document
    # permission assertion determine whether stale authority leaked.
    Start-Sleep -Milliseconds 150
    $stillVisible=$false
    foreach($win in $root.FindAll($children,$pidCondition)){
      foreach($item in $win.FindAll($descendants,$trueCondition)){
        if($item.Current.ProcessId -eq $TargetPid -and $item.Current.Name.Contains($Expected)){ $stillVisible=$true;break }
      }
    }
    if(-not $stillVisible){Write-Output 'Verified synthetic modal was dismissed after navigation';exit 0}
  }
  Start-Sleep -Milliseconds 150
}
throw "Verified synthetic $Mode UI was not available; no blind input attempted"
