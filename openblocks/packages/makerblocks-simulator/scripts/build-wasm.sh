#!/bin/bash
# Build MicroPython as WebAssembly for the simulator, from the MicroPython commit our board firmware is built from
# (board-firmware/Makefile).
#
# Usage: scripts/build-wasm.sh [work dir]      (default: ~/.cache/makerblocks/simulator-wasm)
#
# scripts/micropython/simulator.patch changes the webassembly port only: the simulator's clock and events stand behind sleep and
# the interpreter's poll, and the loader takes a compiled module. The results go to wasm/, with wasm/SHA256SUMS.
#
# Needs: git, make, python3, a C compiler, and the Emscripten SDK that makerblocks-mpy-cross/scripts/build-wasm.sh installs.
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
PKG=$(dirname "$HERE")
REPO=$(cd "$PKG/../../.." && pwd)
WORK=${1:-$HOME/.cache/makerblocks/simulator-wasm}
EMSDK_DIR=${EMSDK_DIR:-$HOME/.cache/makerblocks/emsdk}
EMSDK_VERSION=7.0.5
MP_REPO=${MP_REPO:-https://github.com/micropython/micropython.git}
MP_SHA=483a622c44df09ef52c32381fddf0a32d605b9fd

grep -q "$MP_SHA\|${MP_SHA:0:10}" "$REPO/board-firmware/Makefile" || {
  echo "build-wasm.sh: board-firmware/Makefile pins another MicroPython than $MP_SHA" >&2
  exit 1
}
# shellcheck disable=SC1091
source "$EMSDK_DIR/emsdk_env.sh" >/dev/null 2>&1
EMCC_VERSION=$(emcc --version | head -1)
case "$EMCC_VERSION" in
  *" $EMSDK_VERSION "*) ;;
  *) echo "build-wasm.sh: expected emcc $EMSDK_VERSION, got: $EMCC_VERSION" >&2; exit 1 ;;
esac

TREE=$WORK/micropython
if [ ! -d "$TREE/.git" ]; then
  git init -q "$TREE"
  git -C "$TREE" remote add origin "$MP_REPO"
fi
git -C "$TREE" cat-file -e "$MP_SHA^{commit}" 2>/dev/null || git -C "$TREE" fetch -q --depth 1 origin "$MP_SHA"
git -C "$TREE" checkout -q --force --detach "$MP_SHA"
git -C "$TREE" apply "$HERE/micropython/simulator.patch"
[ -e "$TREE/lib/micropython-lib/README.md" ] || git -C "$TREE" submodule --quiet update --init --depth 1 lib/micropython-lib

JOBS=${JOBS:-$(nproc 2>/dev/null || echo 4)}
SOURCE_DATE_EPOCH=$(git -C "$TREE" log -1 --format=%ct)
export SOURCE_DATE_EPOCH
make -C "$TREE/mpy-cross" -j"$JOBS" >/dev/null
rm -rf "$WORK/build"
make -C "$TREE/ports/webassembly" -j"$JOBS" BUILD="$WORK/build" VARIANT_DIR="$HERE/micropython/variant" >/dev/null

mkdir -p "$PKG/wasm"
cp "$WORK/build/micropython.mjs" "$WORK/build/micropython.wasm" "$PKG/wasm/"
chmod 644 "$PKG"/wasm/micropython.*
cat > "$PKG/wasm/BUILD-INFO.txt" <<EOF
Built by scripts/build-wasm.sh; do not edit.
emcc: $EMCC_VERSION
micropython: https://github.com/micropython/micropython.git ($MP_SHA) with scripts/micropython/simulator.patch
EOF
(cd "$PKG/wasm" && sha256sum BUILD-INFO.txt micropython.mjs micropython.wasm > SHA256SUMS)
ls -l "$PKG/wasm"
