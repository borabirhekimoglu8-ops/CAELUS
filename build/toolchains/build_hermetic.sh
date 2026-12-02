#!/usr/bin/env bash
set -euo pipefail

# CAELUS OS — Bit-for-Bit Reproducible Hermetic Build via cargo-zigbuild + zig cc
export SOURCE_DATE_EPOCH=1764633600
export TZ=UTC
export LC_ALL=C

WORKSPACE_DIR="$(pwd)"
CARGO_HOME_DIR="${CARGO_HOME:-$HOME/.cargo}"
RUSTUP_HOME_DIR="${RUSTUP_HOME:-$HOME/.rustup}"

TARGET="${1:-x86_64-unknown-linux-musl}"
PKG_NAME="${2:-caelus_vault}"
BIN_NAME="${3:-caelus_formal_daemon}"
FEATURES="${4:-hermetic-ffi}"

EXTRA_LINK_FLAGS=""
if [[ "${TARGET}" == *"linux-musl"* ]]; then
    EXTRA_LINK_FLAGS="-C link-arg=-Wl,--build-id=none"
fi

export RUSTFLAGS="--remap-path-prefix=${WORKSPACE_DIR}=/caelus --remap-path-prefix=${CARGO_HOME_DIR}=/cargo-home --remap-path-prefix=${RUSTUP_HOME_DIR}=/rustup-home -C codegen-units=1 -C embed-bitcode=no -C debuginfo=0 -C strip=symbols ${EXTRA_LINK_FLAGS}"

EXT=""
if [[ "${TARGET}" == *"windows"* ]]; then
    EXT=".exe"
fi

HERMETIC_TARGET_DIR="target/hermetic_repro"

echo "[CAELUS-BUILD] Target: ${TARGET} | Package: ${PKG_NAME} | Zig: $(zig version) | Rust: $(rustc --version)"

# Build 1
rm -rf "${HERMETIC_TARGET_DIR}"
cargo zigbuild --release --locked --offline --no-default-features --target "${TARGET}" --target-dir "${HERMETIC_TARGET_DIR}" -p "${PKG_NAME}" --bin "${BIN_NAME}" --features "${FEATURES}"
HASH1=$(sha256sum "${HERMETIC_TARGET_DIR}/${TARGET}/release/${BIN_NAME}${EXT}" | awk '{print $1}')

# Build 2 (Clean Consecutive Reproducibility Attestation)
rm -rf "${HERMETIC_TARGET_DIR}"
cargo zigbuild --release --locked --offline --no-default-features --target "${TARGET}" --target-dir "${HERMETIC_TARGET_DIR}" -p "${PKG_NAME}" --bin "${BIN_NAME}" --features "${FEATURES}"
HASH2=$(sha256sum "${HERMETIC_TARGET_DIR}/${TARGET}/release/${BIN_NAME}${EXT}" | awk '{print $1}')

echo "[CAELUS-BUILD] Build 1 SHA-256: ${HASH1}"
echo "[CAELUS-BUILD] Build 2 SHA-256: ${HASH2}"

if [[ "${HASH1}" != "${HASH2}" ]]; then
    echo "[CAELUS-BUILD] FAIL — Non-deterministic build detected!" >&2
    exit 1
fi

# Generate CycloneDX SBOM offline
cargo cyclonedx --format json --override-filename caelus_carbon_formal_sbom

echo "[CAELUS-BUILD] PASS — Bit-for-bit reproducible binary verified."
