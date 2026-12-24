param(
 [Parameter(Mandatory=$true)][string]$LegacyInstaller,
 [Parameter(Mandatory=$true)][string]$CandidateInstaller,
 [Parameter(Mandatory=$true)][string]$QaRoot
)
$ErrorActionPreference='Stop'
if($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_OS -ne 'Windows'){throw 'Disposable Windows Actions runner only'}
$rootFull=[IO.Path]::GetFullPath($QaRoot)
if(-not $rootFull.StartsWith([IO.Path]::GetFullPath($env:RUNNER_TEMP)+[IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)){throw 'Invalid QA root'}
foreach($legacyName in @('Nova','nova-browser','TimurBrowser')){
 if(Test-Path (Join-Path $env:APPDATA $legacyName)){throw 'Existing browser profile detected: no real or preexisting profile may be touched'}
}
New-Item -ItemType Directory -Force -Path $rootFull|Out-Null
$rootCert=$null
$leafCert=$null
try {
 $id=[Guid]::NewGuid().ToString('N')
 $rootCert=New-SelfSignedCertificate -Type Custom -Subject "CN=TimurBrowser QA Synthetic CA $id" -KeyAlgorithm RSA -KeyLength 2048 -HashAlgorithm SHA256 -KeyUsage CertSign,CrlSign,DigitalSignature -TextExtension @('2.5.29.19={critical}{text}ca=1&pathlength=1') -CertStoreLocation 'Cert:\CurrentUser\My' -NotAfter ([DateTime]::Now.AddHours(3))
 $cer=Join-Path $rootFull 'qa-root.cer'
 Export-Certificate -Cert $rootCert -FilePath $cer|Out-Null
 Import-Certificate -FilePath $cer -CertStoreLocation 'Cert:\CurrentUser\Root'|Out-Null
 $leafCert=New-SelfSignedCertificate -Type SSLServerAuthentication -DnsName localhost -Signer $rootCert -KeyAlgorithm RSA -KeyLength 2048 -HashAlgorithm SHA256 -CertStoreLocation 'Cert:\CurrentUser\My' -KeyExportPolicy Exportable -NotAfter ([DateTime]::Now.AddHours(2))
 $password=[Guid]::NewGuid().ToString('N')+[Guid]::NewGuid().ToString('N')
 $secure=ConvertTo-SecureString $password -AsPlainText -Force
 $pfx=Join-Path $rootFull 'qa-localhost.pfx'
 Export-PfxCertificate -Cert $leafCert -FilePath $pfx -Password $secure|Out-Null
 # The only key/password is generated on this disposable runner. It is not
 # printed, committed, or uploaded. No Chromium TLS verification override.
 $env:TIMUR_QA_PFX=$pfx
 $env:TIMUR_QA_PFX_PASSWORD=$password
 $env:TIMUR_QA_ROOT=$rootFull
 $env:NO_PROXY='127.0.0.1,localhost'
 $env:NODE_USE_ENV_PROXY='0'
 $env:TIMUR_QA_LEGACY=[IO.Path]::GetFullPath($LegacyInstaller)
 $env:TIMUR_QA_CANDIDATE=[IO.Path]::GetFullPath($CandidateInstaller)
 node desktop/tests/windows-gates/installed-gates.js
 if($LASTEXITCODE -ne 0){throw 'Installed Windows release-gate fixture failed'}
} finally {
 $failed=$false
 Remove-Item Env:\TIMUR_QA_PFX_PASSWORD -ErrorAction SilentlyContinue
 Remove-Item Env:\TIMUR_QA_PFX -ErrorAction SilentlyContinue
 $paths=@()
 if($rootCert){$paths+="Cert:\CurrentUser\Root\$($rootCert.Thumbprint)"}
 if($leafCert){$paths+="Cert:\CurrentUser\My\$($leafCert.Thumbprint)"}
 if($rootCert){$paths+="Cert:\CurrentUser\My\$($rootCert.Thumbprint)"}
 $paths+=@((Join-Path $rootFull 'qa-root.cer'),(Join-Path $rootFull 'qa-localhost.pfx'))
 foreach($p in $paths){
   try {
     if(Test-Path -LiteralPath $p){
       if($p.StartsWith('Cert:\CurrentUser\My\',[StringComparison]::OrdinalIgnoreCase)){
         Remove-Item -LiteralPath $p -DeleteKey -Force -ErrorAction Stop
       }else{Remove-Item -LiteralPath $p -Force -ErrorAction Stop}
     }
     if(Test-Path -LiteralPath $p){$failed=$true}
   }
   catch {$failed=$true}
 }
 if($failed){throw 'One or more exact fixture certificate cleanup operations failed'}
 Write-Output 'Removed only fixture-created certificates and key file'
}
