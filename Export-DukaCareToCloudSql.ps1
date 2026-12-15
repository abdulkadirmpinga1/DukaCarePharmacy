[CmdletBinding()]
param(
  [string]$InputPath = (Join-Path $PSScriptRoot "data\dukacare.json"),
  [string]$OutputPath = (Join-Path $PSScriptRoot "dukacare-import.sql"),
  [switch]$Force
)

$ErrorActionPreference = "Stop"

$resolvedInput = Resolve-Path -LiteralPath $InputPath -ErrorAction Stop
if ((Test-Path -LiteralPath $OutputPath) -and -not $Force) {
  throw "The output file already exists. Choose another path or pass -Force to replace it."
}

$state = Get-Content -LiteralPath $resolvedInput.Path -Raw | ConvertFrom-Json
foreach ($collection in @("users", "branches", "products", "customers", "expenses", "sales")) {
  if ($null -eq $state.$collection) {
    throw "The data file is missing the '$collection' collection."
  }
}
if (@($state.users).Count -eq 0) { throw "The data file has no manager account to import." }

$branchIds = @($state.branches | ForEach-Object { [string]$_.id } | Where-Object { $_ })
if ($branchIds.Count -eq 0) { throw "Create at least one branch before exporting data for Cloud SQL." }
foreach ($collection in @("products", "customers", "expenses", "sales")) {
  foreach ($record in @($state.$collection)) {
    if ([string]$record.branchId -notin $branchIds) {
      throw "Every record in '$collection' must have a valid branchId before export."
    }
  }
}
foreach ($worker in @($state.users | Where-Object { $_.role -eq "worker" })) {
  if ([string]$worker.branchId -notin $branchIds) {
    throw "Every worker must have a valid branch assignment before export."
  }
}

$json = ConvertTo-Json -InputObject $state -Depth 20 -Compress
do {
  $delimiter = '$dukacare_' + [Guid]::NewGuid().ToString("N") + '$'
} while ($json.Contains($delimiter))
$jsonValue = $delimiter + $json + $delimiter + "::jsonb"
$sql = @"
BEGIN;
CREATE TABLE IF NOT EXISTS dukacare_state (
    id SMALLINT PRIMARY KEY CHECK (id = 1),
    data JSONB NOT NULL,
    revision BIGINT NOT NULL DEFAULT 1,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE dukacare_state
    ADD COLUMN IF NOT EXISTS revision BIGINT NOT NULL DEFAULT 1;
INSERT INTO dukacare_state (id, data, revision, updated_at)
VALUES (1, $jsonValue, 1, now());
COMMIT;
"@

$fullOutputPath = [System.IO.Path]::GetFullPath($OutputPath)
$outputDirectory = Split-Path -Parent $fullOutputPath
if (-not (Test-Path -LiteralPath $outputDirectory)) {
  New-Item -ItemType Directory -Path $outputDirectory -Force | Out-Null
}
$encoding = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($fullOutputPath, $sql, $encoding)
Write-Host "Cloud SQL import file created: $fullOutputPath" -ForegroundColor Green
Write-Warning "This file contains your business data and password hashes. Keep it private and delete it after import."
