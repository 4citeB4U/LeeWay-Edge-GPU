<#
LEEWAY HEADER - DO NOT REMOVE
REGION: LEEWAY.COMPUTATIONAL_ENGINE.INDEPENDENT_EVIDENCE
TAG: LEEWAY.LCE.INDEPENDENT_VERIFICATION_HARNESS.V1
WHAT: Reproducible read-only exact-head evidence harness for an independent reviewer.
WHY: Produce inspectable evidence without fabricating Veritas PASS, receipts, or approvals.
WHO: Written by LeeWay engineering contributor; MUST be executed and judged by an independent reviewer.
WHERE: tools/Invoke-LceIndependentVerification.ps1
WHEN: 2026-12-14
LICENSE: MIT
ASSURANCE: Evidence producer only. Not a verifier, signer, issuer, or production authority.
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [ValidatePattern('^[a-fA-F0-9]{40}$')]
  [string]$ExactHead,

  [string]$Repository = '4citeB4U/LeeWay-Edge-GPU',

  [string]$Workspace = (Join-Path ([System.IO.Path]::GetTempPath()) 'lce-independent-verification'),

  [switch]$UseExistingWorkspace
)

$ErrorActionPreference = 'Stop'

$pinned = [ordered]@{
  'contracts/leeway-canonical-evidence.mjs' = '1D593CE4573FCFB08BBA2D009C0A668A500859B33A5D82532612899DCA0B7698'
  'contracts/lce-continuum-recovery.mjs' = '6D8B3428C7167CE1B132483AE2467177F5250A3CCD6209D953A9E55880F69976'
  'contracts/lce-workplane-consumer.mjs' = 'D24EE8CC1814641B994DFC3E3EA14505773E2F7F789D394C4864881AFBD6745E'
  'contracts/lce-formula-consumer.mjs' = '2A27B53DF51FC3FCA1096A7A7A21EFE7C6F6D173D8536DE714466425D5A87E42'
  'contracts/lce-qualification-handler.mjs' = '9330F1750937C77C02F2DBC86FC7780E90FA2364BFCE72E378B2A8A2E06CA2A3'
  'contracts/lce-execution-lifecycle.mjs' = 'DB7DC60367425FB9EC294AA371D842C51264411935B4B3AA1351C84140162CD0'
  'tests/integration/lce-first-worker.integration.test.mjs' = '5C7700E29C0991CCBE431CD8EB8046CFFD877745A6CDCBF5F4559A50DAABED7E'
}

$suites = @(
  'tests/virtual-gpu/lce-continuum-binding.test.mjs',
  'tests/virtual-gpu/lce-continuum-recovery.test.mjs',
  'tests/virtual-gpu/lce-workplane-consumer.test.mjs',
  'tests/virtual-gpu/lce-formula-consumer.test.mjs',
  'tests/virtual-gpu/lce-host-adapter.test.mjs',
  'tests/virtual-gpu/lce-continuum-root-resolver.test.mjs',
  'tests/integration/lce-first-worker.integration.test.mjs'
)

$requireCallsites = @(
  'sup.register', 'sup.authorize', 'gov.admit', 'plane.submit', 'adapter.execute',
  'verifyVeritasEvidence', 'verifyReceiptCustody', 'verifyLearningAdmission',
  'sup.checkpoint', 'plane.readback', 'gov.release', 'recoveryDecision', 'plane.cancel'
)

function Get-Sha256([string]$Path) {
  $bytes = [System.IO.File]::ReadAllBytes($Path)
  return ([System.BitConverter]::ToString([System.Security.Cryptography.SHA256]::HashData($bytes))).Replace('-', '')
}

if (-not $UseExistingWorkspace) {
  if (Test-Path -LiteralPath $Workspace) { Remove-Item -LiteralPath $Workspace -Recurse -Force }
  $null = New-Item -ItemType Directory -Path $Workspace -Force
  git clone --quiet "https://github.com/$Repository.git" $Workspace
}
git -C $Workspace fetch --quiet origin $ExactHead
git -C $Workspace checkout --quiet --detach $ExactHead
$actualHead = (git -C $Workspace rev-parse HEAD).Trim()
if ($actualHead -ne $ExactHead) { throw "HEAD mismatch: expected $ExactHead, got $actualHead" }

$hashResults = foreach ($entry in $pinned.GetEnumerator()) {
  $path = Join-Path $Workspace $entry.Key
  if (-not (Test-Path -LiteralPath $path)) {
    [pscustomobject]@{ file = $entry.Key; expected = $entry.Value; actual = $null; match = $false }
    continue
  }
  $actual = Get-Sha256 $path
  [pscustomobject]@{ file = $entry.Key; expected = $entry.Value; actual = $actual; match = ($actual -eq $entry.Value) }
}

$handler = Get-Content -LiteralPath (Join-Path $Workspace 'contracts/lce-qualification-handler.mjs') -Raw
$callsiteResults = foreach ($name in $requireCallsites) {
  [pscustomobject]@{ callsite = $name; present = $handler.Contains($name) }
}

Push-Location $Workspace
try {
  $testOutput = & node --test @suites 2>&1 | Out-String
  $testExit = $LASTEXITCODE
} finally {
  Pop-Location
}
$passed = [regex]::Match($testOutput, 'pass (\d+)').Groups[1].Value
$failed = [regex]::Match($testOutput, 'fail (\d+)').Groups[1].Value

$report = [ordered]@{
  artifactClass              = 'EVIDENCE_PACKAGE_ONLY'
  exactHead                  = $ExactHead
  repository                 = "https://github.com/$Repository"
  generatedAtUtc             = [DateTime]::UtcNow.ToString('o')
  sourceHashChecks           = @($hashResults)
  workerEntrypointCallsites  = @($callsiteResults)
  regression                 = [ordered]@{
    command = 'node --test ' + ($suites -join ' ')
    exitCode = $testExit
    passed = if ($passed) { [int]$passed } else { $null }
    failed = if ($failed) { [int]$failed } else { $null }
  }
  limitations = [ordered]@{
    independentReviewRequired  = $true
    reviewerIdentity           = 'Must be a contributor other than the last pusher (VS Code Copilot).'
    veritasPass                = 'NOT_PRODUCED - requires the original Veritas signer/root; not attempted.'
    receiptAuthorityAcceptance = 'NOT_PRODUCED'
    productionDeployment       = 'NOT_PERFORMED'
    liveBindings               = 0
    disposition                = 'LCE_BLOCKED'
    transmissionNote           = 'No evidence is transmitted to Veritas or any authority. No endpoint, credential or signature is created or assumed.'
  }
  allSourceHashesMatch = -not @($hashResults | Where-Object { -not $_.match }).Count
  allCallsitesPresent  = -not @($callsiteResults | Where-Object { -not $_.present }).Count
  regressionPassed     = ($testExit -eq 0 -and $failed -eq '0')
}

$report | ConvertTo-Json -Depth 8 | Write-Output
if (-not ($report.allSourceHashesMatch -and $report.allCallsitesPresent -and $report.regressionPassed)) {
  exit 1
}