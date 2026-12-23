#!/bin/bash
# Checks Kâhin's proofs and compiles the Rattle program to public/rattle/kahin.elf.
#
#   ./build.sh          both
#   ./build.sh proofs   only the proofs
#
# It needs x86-64 Linux, rustup, gcc, 15 GB of memory and about 35 minutes on 4 cores (21 of them once,
# to build Rattle's proof checker). RATTLE may name a checkout of Rattle at the pinned commit.
set -euo pipefail
cd "$(dirname "$0")"

commit=3237c1496bb7566637d2bacf51c67d8c984d4e56
if [ ! -e .rattle ]; then
  if [ -n "${RATTLE:-}" ]; then
    ln -s "$(realpath "$RATTLE")" .rattle
  else
    git init -q .rattle
    git -C .rattle fetch -q --depth 1 https://github.com/anthropics/rattle "$commit"
    git -C .rattle checkout -q FETCH_HEAD
  fi
fi
[ "$(git -C .rattle rev-parse HEAD)" = "$commit" ] || { echo "error: .rattle isn't at $commit" >&2; exit 1; }
[ -x .rattle/antt/target/release/antt-core ] ||
  env -C .rattle/antt cargo build --release -p antt -p antt-core
PATH=$(realpath .rattle)/antt/target/release:$PATH

python3 gen.py
ANTT_CACHE_DIR=$(mktemp -d)
export ANTT_CACHE_DIR
antt check src
# Again with the slower kernel that is itself proved, on the files that the first one wrote.
for name in window_promise cert_delay_promise cert_stay_promise water_promise wave_promise \
  window_unknown cert_unknown delay_promise earliest_is; do
  said=$(antt-core --kernel both --allow-native-ext nat --show "kahin.Kahin.$name" "$ANTT_CACHE_DIR")
  [[ "$said" == *"axioms: none"* ]] || { echo "error: $name was not accepted, or rests on an axiom" >&2; exit 1; }
done
echo "the proofs are accepted"
[ "${1:-}" != proofs ] || exit 0

cat > crates <<END
core $(realpath .rattle)/rattle/library/core/src/lib.rt
os rt/os/lib.rt
kahin rt/kahin/main.rt os
END
rm -rf .work && mkdir .work
JOBS=${JOBS:-3} WORK=$PWD/.work .rattle/rattle/reference/stage0/stage0.sh --unproved crates ../../public/rattle/kahin.elf 2>&1 |
  grep -v '^skipped '
sha256sum ../../public/rattle/kahin.elf
