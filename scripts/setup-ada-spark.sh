#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TOOLCHAIN_ROOT="${HOME}/.caelus-toolchains"
ALIRE_BIN_DIR="${TOOLCHAIN_ROOT}/alire/bin"
ALR_BIN="${ALIRE_BIN_DIR}/alr"

find_latest_bin() {
  local prefix="$1"
  local marker="$2"
  local roots=(
    "${HOME}/.local/share/alire/toolchains"
    "${HOME}/.local/share/alire/releases"
    "${HOME}/.local/share/alire/dependencies"
    "${HOME}/.cache/alire/toolchains"
    "${HOME}/.cache/alire/releases"
    "${HOME}/.cache/alire/dependencies"
    "${TOOLCHAIN_ROOT}"
  )
  for r in "${roots[@]}"; do
    [[ -d "$r" ]] || continue
    for d in $(ls -1dt "${r}/${prefix}"* 2>/dev/null || true); do
      if [[ -x "${d}/bin/${marker}" ]]; then
        echo "${d}/bin"
        return 0
      fi
    done
  done
  return 1
}

GNAT_BIN="$(find_latest_bin gnat gcc || true)"
GPR_BIN="$(find_latest_bin gprbuild gprbuild || true)"
PROVE_BIN="$(find_latest_bin gnatprove gnatprove || true)"

if [[ -z "$GNAT_BIN" || -z "$GPR_BIN" || -z "$PROVE_BIN" ]]; then
  if ! command -v alr >/dev/null 2>&1 && [[ ! -x "$ALR_BIN" ]]; then
    mkdir -p "$ALIRE_BIN_DIR"
    TMP_ZIP="${TOOLCHAIN_ROOT}/alr-2.1.1-bin-x86_64-linux.zip"
    echo "[CAELUS SPARK] Downloading Alire 2.1.1 for Linux x86_64..."
    curl -fsSL "https://github.com/alire-project/alire/releases/download/v2.1.1/alr-2.1.1-bin-x86_64-linux.zip" -o "$TMP_ZIP"
    unzip -oq "$TMP_ZIP" -d "${TOOLCHAIN_ROOT}/alire"
    chmod +x "$ALR_BIN"
  fi

  ALR_CMD="${ALR_BIN}"
  command -v alr >/dev/null 2>&1 && ALR_CMD="$(command -v alr)"

  "$ALR_CMD" --non-interactive index --update-all || true
  "$ALR_CMD" --non-interactive toolchain --select gnat_native gprbuild
  (
    cd "${REPO_ROOT}/crates/caelus_spark_gate"
    "$ALR_CMD" --non-interactive get --only gnatprove=16.2.0 --dirname "${TOOLCHAIN_ROOT}/gnatprove_pkg" || true
  )
  if [[ -d "${HOME}/.local/share/alire" ]] || [[ -d "${HOME}/.cache/alire" ]] || [[ -d "${TOOLCHAIN_ROOT}" ]]; then
    for z in $(find "${HOME}/.local/share/alire" "${HOME}/.cache/alire" "${TOOLCHAIN_ROOT}" -name "gnatprove*.tar*" -o -name "gnatprove*.zip" 2>/dev/null || true); do
      mkdir -p "${TOOLCHAIN_ROOT}/gnatprove_extracted"
      case "$z" in
        *.zip) unzip -oq "$z" -d "${TOOLCHAIN_ROOT}/gnatprove_extracted" ;;
        *.tar*) tar -xf "$z" -C "${TOOLCHAIN_ROOT}/gnatprove_extracted" ;;
      esac
    done
  fi

  # Also allow alr exec inside crates/caelus_spark_gate to materialize gnatprove release cache
  (
    cd "${REPO_ROOT}/crates/caelus_spark_gate"
    "$ALR_CMD" --non-interactive exec -- gnatprove --version || true
  )

  GNAT_BIN="$(find_latest_bin gnat gcc || true)"
  GPR_BIN="$(find_latest_bin gprbuild gprbuild || true)"
  PROVE_BIN="$(find_latest_bin gnatprove gnatprove || true)"
fi

if [[ -z "$GNAT_BIN" ]] && command -v gnatmake >/dev/null 2>&1; then
  GNAT_BIN="$(dirname "$(command -v gnatmake)")"
fi
if [[ -z "$GPR_BIN" ]] && command -v gprbuild >/dev/null 2>&1; then
  GPR_BIN="$(dirname "$(command -v gprbuild)")"
fi
if [[ -z "$PROVE_BIN" ]] && command -v gnatprove >/dev/null 2>&1; then
  PROVE_BIN="$(dirname "$(command -v gnatprove)")"
fi

if [[ -z "$GNAT_BIN" || -z "$GPR_BIN" || -z "$PROVE_BIN" ]]; then
  echo "FAIL-CLOSED: GNAT / GPRbuild / GNATprove binaries missing." >&2
  exit 1
fi

export GNAT_BIN_DIR="$GNAT_BIN"
export GPRBUILD_BIN_DIR="$GPR_BIN"
export GNATPROVE_BIN_DIR="$PROVE_BIN"
export PATH="${PROVE_BIN}:${GPR_BIN}:${GNAT_BIN}:${PATH}"

if [[ -n "${GITHUB_PATH:-}" ]]; then
  echo "$GNAT_BIN" >> "$GITHUB_PATH"
  echo "$GPR_BIN" >> "$GITHUB_PATH"
  echo "$PROVE_BIN" >> "$GITHUB_PATH"
fi

PROVE_ROOT="$(dirname "$PROVE_BIN")"
RTS_SYS_ADS="$(find "${PROVE_ROOT}/libexec/spark/lib/gcc" -name "system.ads" 2>/dev/null | head -n 1 || true)"
if [[ -n "$RTS_SYS_ADS" ]]; then
  export CAELUS_SPARK_RTS="$(dirname "$(dirname "$RTS_SYS_ADS")")"
  if [[ -n "${GITHUB_ENV:-}" ]]; then
    echo "CAELUS_SPARK_RTS=${CAELUS_SPARK_RTS}" >> "$GITHUB_ENV"
  fi
fi

GPR_PROJECT="${REPO_ROOT}/crates/caelus_spark_gate/caelus_safety_gate.gpr"
mkdir -p "${REPO_ROOT}/crates/caelus_spark_gate/lib" "${REPO_ROOT}/crates/caelus_spark_gate/obj"
"${GPR_BIN}/gprbuild" -p -c -P "$GPR_PROJECT"
"${GNAT_BIN}/ar" rcs "${REPO_ROOT}/crates/caelus_spark_gate/lib/libcaelus_safety_gate.a" "${REPO_ROOT}/crates/caelus_spark_gate/obj/caelus_safety_gate.o"
"${PROVE_BIN}/gnatprove" -P "$GPR_PROJECT" --level=2 --prover=z3,cvc5,altergo

PROVE_OUT="${REPO_ROOT}/crates/caelus_spark_gate/obj/gnatprove/gnatprove.out"
TOTAL_LINE="$(grep -E '^[[:space:]]*Total[[:space:]]+[0-9]+' "$PROVE_OUT" | head -n 1 || true)"
if [[ -z "$TOTAL_LINE" ]]; then
  echo "FAIL-CLOSED: Missing Total summary line in $PROVE_OUT" >&2
  exit 1
fi
LAST_COL="$(echo "$TOTAL_LINE" | awk '{print $NF}')"
if [[ "$LAST_COL" != "." ]]; then
  echo "FAIL-CLOSED: Unproved VCs detected: $TOTAL_LINE" >&2
  exit 1
fi

echo "[CAELUS SPARK] Verified 0 unproved VCs: $TOTAL_LINE"
