$ErrorActionPreference = "Stop"

$RepoRoot = Split-Path -Parent $PSScriptRoot
$ToolchainRoot = Join-Path $env:USERPROFILE ".caelus-toolchains"
$AlireBinDir = Join-Path $ToolchainRoot "alire\bin"
$AlrExe = Join-Path $AlireBinDir "alr.exe"
$AlireCacheRoot = Join-Path $env:LOCALAPPDATA "alire\cache"

function Find-LatestSubdirBin {
    param([string[]]$Roots, [string]$Prefix, [string]$MarkerExe)
    foreach ($r in $Roots) {
        if (-not (Test-Path $r)) { continue }
        $dirs = Get-ChildItem -Path $r -Directory -ErrorAction SilentlyContinue |
            Where-Object { $_.Name -like "$Prefix*" } |
            Sort-Object Name -Descending
        foreach ($d in $dirs) {
            $b = Join-Path $d.FullName "bin"
            if (Test-Path (Join-Path $b $MarkerExe)) {
                return $b
            }
        }
    }
    return $null
}

$SearchToolchains = @(
    (Join-Path $AlireCacheRoot "toolchains"),
    (Join-Path $AlireCacheRoot "dependencies"),
    (Join-Path $AlireCacheRoot "releases"),
    $ToolchainRoot
)

$GnatBin = Find-LatestSubdirBin -Roots $SearchToolchains -Prefix "gnat" -MarkerExe "gcc.exe"
$GprBin = Find-LatestSubdirBin -Roots $SearchToolchains -Prefix "gprbuild" -MarkerExe "gprbuild.exe"
$ProveBin = Find-LatestSubdirBin -Roots $SearchToolchains -Prefix "gnatprove" -MarkerExe "gnatprove.exe"

if (-not $GnatBin -or -not $GprBin -or -not $ProveBin) {
    if (-not (Test-Path $AlrExe)) {
        New-Item -ItemType Directory -Force -Path $AlireBinDir | Out-Null
        $ZipPath = Join-Path $ToolchainRoot "alire\alr-2.1.1-bin-x86_64-windows.zip"
        Write-Host "[CAELUS SPARK] Downloading Alire 2.1.1..."
        Invoke-WebRequest -Uri "https://github.com/alire-project/alire/releases/download/v2.1.1/alr-2.1.1-bin-x86_64-windows.zip" -OutFile $ZipPath
        Expand-Archive -Path $ZipPath -DestinationPath (Join-Path $ToolchainRoot "alire") -Force
    }

    & $AlrExe --non-interactive toolchain --select gnat_native gprbuild
    Push-Location (Join-Path $RepoRoot "crates\caelus_spark_gate")
    try {
        & $AlrExe --non-interactive build --validation
    } finally {
        Pop-Location
    }

    $GnatBin = Find-LatestSubdirBin -Roots $SearchToolchains -Prefix "gnat" -MarkerExe "gcc.exe"
    $GprBin = Find-LatestSubdirBin -Roots $SearchToolchains -Prefix "gprbuild" -MarkerExe "gprbuild.exe"
    $ProveBin = Find-LatestSubdirBin -Roots $SearchToolchains -Prefix "gnatprove" -MarkerExe "gnatprove.exe"
}

if (-not $GnatBin -or -not $GprBin -or -not $ProveBin) {
    throw "FAIL-CLOSED: GNAT / GPRbuild / GNATprove binaries could not be provisioned."
}

$env:GNAT_BIN_DIR = $GnatBin
$env:GPRBUILD_BIN_DIR = $GprBin
$env:GNATPROVE_BIN_DIR = $ProveBin
$ProveRoot = Split-Path -Parent $ProveBin
$RtsSysAds = Get-ChildItem -Path (Join-Path $ProveRoot "libexec\spark\lib\gcc") -Filter "system.ads" -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
if ($RtsSysAds) {
    $env:CAELUS_SPARK_RTS = Split-Path -Parent (Split-Path -Parent $RtsSysAds.FullName)
}
$env:PATH = "$ProveBin;$GprBin;$GnatBin;$env:PATH"

if ($env:GITHUB_PATH) {
    Add-Content -Path $env:GITHUB_PATH -Value $GnatBin
    Add-Content -Path $env:GITHUB_PATH -Value $GprBin
    Add-Content -Path $env:GITHUB_PATH -Value $ProveBin
}
if ($env:GITHUB_ENV -and $env:CAELUS_SPARK_RTS) {
    Add-Content -Path $env:GITHUB_ENV -Value "CAELUS_SPARK_RTS=$($env:CAELUS_SPARK_RTS)"
}

Write-Host "[CAELUS SPARK] GNAT      : $GnatBin"
Write-Host "[CAELUS SPARK] GPRbuild  : $GprBin"
Write-Host "[CAELUS SPARK] GNATprove : $ProveBin"

$GprProject = Join-Path $RepoRoot "crates\caelus_spark_gate\caelus_safety_gate.gpr"
$LibDir = Join-Path $RepoRoot "crates\caelus_spark_gate\lib"
$ObjDir = Join-Path $RepoRoot "crates\caelus_spark_gate\obj"
New-Item -ItemType Directory -Force -Path $LibDir | Out-Null
New-Item -ItemType Directory -Force -Path $ObjDir | Out-Null

& (Join-Path $GprBin "gprbuild.exe") -p -c -P $GprProject
if ($LASTEXITCODE -ne 0) {
    throw "FAIL-CLOSED: gprbuild failed with exit code $LASTEXITCODE"
}
& (Join-Path $GnatBin "ar.exe") rcs (Join-Path $LibDir "libcaelus_safety_gate.a") (Join-Path $ObjDir "caelus_safety_gate.o")
if ($LASTEXITCODE -ne 0) {
    throw "FAIL-CLOSED: ar archive creation failed with exit code $LASTEXITCODE"
}

& (Join-Path $ProveBin "gnatprove.exe") -P $GprProject --level=2 --prover=z3,cvc5,altergo
if ($LASTEXITCODE -ne 0) {
    throw "FAIL-CLOSED: gnatprove failed with exit code $LASTEXITCODE"
}

$ProveOut = Join-Path $RepoRoot "crates\caelus_spark_gate\obj\gnatprove\gnatprove.out"
if (-not (Test-Path $ProveOut)) {
    throw "FAIL-CLOSED: gnatprove.out was not generated at $ProveOut"
}
$Summary = Get-Content $ProveOut -Raw
if ($Summary -match "(?i)\bunproved\b" -and $Summary -notmatch "Total\s+\d+.*\.\s*\.\s*$") {
    # Check Total line explicitly
}
$TotalLine = (Get-Content $ProveOut | Where-Object { $_ -match "^\s*Total\s+\d+" } | Select-Object -First 1)
if (-not $TotalLine) {
    throw "FAIL-CLOSED: Missing Total line in gnatprove.out"
}
$Tokens = ($TotalLine.Trim() -split "\s+")
$LastToken = $Tokens[$Tokens.Length - 1]
if ($LastToken -ne ".") {
    throw "FAIL-CLOSED: Unproved VCs detected in gnatprove.out ($TotalLine)"
}

Write-Host "[CAELUS SPARK] Verified 0 unproved VCs: $TotalLine"
