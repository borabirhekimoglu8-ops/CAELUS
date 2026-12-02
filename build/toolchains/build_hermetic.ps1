# CAELUS OS — Bit-for-Bit Reproducible Hermetic Build via cargo-zigbuild + zig cc (Windows Host)
param(
    [string]$Target = "x86_64-unknown-linux-musl",
    [string]$Package = "caelus_vault",
    [string]$BinName = "caelus_formal_daemon",
    [string]$Features = "hermetic-ffi"
)

$ErrorActionPreference = "Stop"

$zigDir = "C:\Users\Lenovo\.caelus-toolchains\zig\zig-windows-x86_64-0.13.0"
if (Test-Path $zigDir) {
    $env:PATH = "$zigDir;$env:USERPROFILE\.cargo\bin;$env:PATH"
}

$env:SOURCE_DATE_EPOCH = "1764633600"
$env:TZ = "UTC"
$env:LC_ALL = "C"
$env:ZERO_AR_DATE = "1"

$workspaceDir = (Get-Location).Path
$cargoHome = if ($env:CARGO_HOME) { $env:CARGO_HOME } else { "$env:USERPROFILE\.cargo" }
$rustupHome = if ($env:RUSTUP_HOME) { $env:RUSTUP_HOME } else { "$env:USERPROFILE\.rustup" }

$extraLink = ""
if ($Target -like "*linux-musl*") {
    $extraLink = "-C link-arg=-Wl,--build-id=none"
}

$env:RUSTFLAGS = "--remap-path-prefix=$workspaceDir=/caelus --remap-path-prefix=$cargoHome=/cargo-home --remap-path-prefix=$rustupHome=/rustup-home -C codegen-units=1 -C embed-bitcode=no -C debuginfo=0 -C strip=symbols $extraLink".Trim()

$zigVer = (& zig version)
$rustVer = (& rustc --version)
Write-Output "[CAELUS-BUILD] Target: $Target | Package: $Package | Zig: $zigVer | Rust: $rustVer"

$hermeticTargetDir = Join-Path $workspaceDir "target\hermetic_repro"
$ext = if ($Target -like "*windows*") { ".exe" } else { "" }
$artifactRel = "$Target\release\$BinName$ext"

# Clean Build 1
if (Test-Path $hermeticTargetDir) { Remove-Item -Recurse -Force $hermeticTargetDir }
& cargo zigbuild --release --locked --offline --no-default-features --target $Target --target-dir $hermeticTargetDir -p $Package --bin $BinName --features $Features
if ($LASTEXITCODE -ne 0) { throw "Build 1 failed for $Target" }
$artPath = Join-Path $hermeticTargetDir $artifactRel
$hash1 = (Get-FileHash -Algorithm SHA256 -Path $artPath).Hash.ToLowerInvariant()
$sizeBytes = (Get-Item $artPath).Length

# Clean Build 2 (Consecutive Reproducibility Attestation)
Remove-Item -Recurse -Force $hermeticTargetDir
& cargo zigbuild --release --locked --offline --no-default-features --target $Target --target-dir $hermeticTargetDir -p $Package --bin $BinName --features $Features
if ($LASTEXITCODE -ne 0) { throw "Build 2 failed for $Target" }
$hash2 = (Get-FileHash -Algorithm SHA256 -Path $artPath).Hash.ToLowerInvariant()

Write-Output "[CAELUS-BUILD] Artifact: $artPath ($sizeBytes bytes)"
Write-Output "[CAELUS-BUILD] Build 1 SHA-256: $hash1"
Write-Output "[CAELUS-BUILD] Build 2 SHA-256: $hash2"

if ($hash1 -ne $hash2) {
    throw "[CAELUS-BUILD] FAIL — Non-deterministic build detected ($hash1 != $hash2)"
}

Write-Output "[CAELUS-BUILD] PASS — Bit-for-bit reproducible binary verified ($Target)."
