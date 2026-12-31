#!/bin/bash
# Build MicroPython as WebAssembly for the simulator, from the MicroPython commit our board firmware is built from
# (board-firmware/Makefile): once plain, and once with LVGL for the boards whose firmware draws with it.
#
# Usage: scripts/build-wasm.sh [work dir]      (default: ~/.cache/makerblocks/simulator-wasm)
#
# scripts/micropython/simulator.patch changes the webassembly port: the simulator's clock and events stand behind sleep and
# the interpreter's poll, and the loader takes a compiled module. It also lets viper code run as bytecode (modules/sim_viper).
# LVGL, its binding, our fonts and our picture type are those of the firmware: the same commits, patches and settings. The
# QR codes are read by the library the firmware has, quirc. The native modules of the packs (board-firmware/natmods) are built
# in (modules/sim_natmods). The results go to wasm/, with wasm/SHA256SUMS and the licences of
# what is in them.
#
# Needs: git, make, python3, awk, a C compiler, and the Emscripten SDK that makerblocks-mpy-cross/scripts/build-wasm.sh installs.
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
PKG=$(dirname "$HERE")
REPO=$(cd "$PKG/../../.." && pwd)
FIRMWARE=$REPO/board-firmware
OUT=$PKG/wasm
WORK=${1:-$HOME/.cache/makerblocks/simulator-wasm}
EMSDK_DIR=${EMSDK_DIR:-$HOME/.cache/makerblocks/emsdk}
EMSDK_VERSION=7.0.5
MP_REPO=${MP_REPO:-https://github.com/micropython/micropython.git}
MP_SHA=483a622c44df09ef52c32381fddf0a32d605b9fd
LV_BINDING_REPO=${LV_BINDING_REPO:-https://github.com/lvgl/lv_binding_micropython.git}
LV_BINDING_SHA=032dda4b7e8419702a4b9c4c8748a4d85d51be61
QUIRC_REPO=${QUIRC_REPO:-https://github.com/dlbeer/quirc.git}
QUIRC_SHA=542848dd6b9b0eaa9587bbf25b9bc67bd8a71fca # v1.2, as board-firmware/components/makerblocks_vision has

for sha in "$MP_SHA" "$LV_BINDING_SHA"; do
  grep -q "$sha" "$FIRMWARE/Makefile" || {
    echo "build-wasm.sh: board-firmware/Makefile pins another MicroPython or LVGL binding than $sha" >&2
    exit 1
  }
done
# shellcheck disable=SC1091
source "$EMSDK_DIR/emsdk_env.sh" >/dev/null 2>&1
EMCC_VERSION=$(emcc --version | head -1)
case "$EMCC_VERSION" in
  *" $EMSDK_VERSION "*) ;;
  *) echo "build-wasm.sh: expected emcc $EMSDK_VERSION, got: $EMCC_VERSION" >&2; exit 1 ;;
esac

# fetch <tree> <repository> <commit>: the commit, without changes of an earlier build
fetch() {
  if [ ! -d "$1/.git" ]; then
    git init -q "$1"
    git -C "$1" remote add origin "$2"
  fi
  git -C "$1" cat-file -e "$3^{commit}" 2>/dev/null || git -C "$1" fetch -q --depth 1 origin "$3"
  git -C "$1" checkout -q --force --detach "$3"
}

TREE=$WORK/micropython
fetch "$TREE" "$MP_REPO" "$MP_SHA"
git -C "$TREE" apply "$HERE/micropython/simulator.patch"
[ -e "$TREE/lib/micropython-lib/README.md" ] || git -C "$TREE" submodule --quiet update --init --depth 1 lib/micropython-lib

LVB=$WORK/lv_binding_micropython
fetch "$LVB" "$LV_BINDING_REPO" "$LV_BINDING_SHA"
[ -e "$LVB/lvgl/lvgl.h" ] && [ -e "$LVB/pycparser/README.rst" ] ||
  git -C "$LVB" submodule --quiet update --init --depth 1 lvgl pycparser
for patch in "$FIRMWARE"/patches/lv_binding/*.patch "$HERE/micropython/lv_binding.patch"; do
  git -C "$LVB" apply "$patch"
done

fetch "$WORK/quirc" "$QUIRC_REPO" "$QUIRC_SHA"

# The firmware's own C modules a screen needs, with rules for make
rm -rf "$WORK/modules"
mkdir -p "$WORK/modules"
cp -r "$FIRMWARE/cmodules/makerblocks_fonts" "$FIRMWARE/cmodules/makerblocks_image" "$WORK/modules/"
# shellcheck disable=SC2016
echo 'SRC_USERMOD_LIB_C += $(sort $(wildcard $(USERMOD_DIR)/*.c))' > "$WORK/modules/makerblocks_fonts/micropython.mk"

JOBS=${JOBS:-$(nproc 2>/dev/null || echo 4)}
SOURCE_DATE_EPOCH=$(git -C "$TREE" log -1 --format=%ct)
export SOURCE_DATE_EPOCH
make -C "$TREE/mpy-cross" -j"$JOBS" >/dev/null
mkdir -p "$OUT"

# build <variant> <name in wasm/> <folders of C modules>
build() {
  rm -rf "$WORK/build"
  make -C "$TREE/ports/webassembly" -j"$JOBS" BUILD="$WORK/build" VARIANT_DIR="$HERE/micropython/$1" \
    USER_C_MODULES="$3" MICROPY_MANIFEST_LV_BINDING_DIR="$LVB" QUIRC_DIR="$WORK/quirc" \
    NATMODS_DIR="$FIRMWARE/natmods" >/dev/null
  cp "$WORK/build/micropython.mjs" "$OUT/$2.mjs"
  cp "$WORK/build/micropython.wasm" "$OUT/$2.wasm"
  chmod 644 "$OUT/$2".*
}
build variant micropython "$HERE/micropython/modules"
build variant-lvgl micropython-lvgl "$HERE/micropython/modules $HERE/micropython/modules-lvgl $WORK/modules $LVB"

LIBS=$LVB/lvgl/src/libs
FONTS=$LVB/lvgl/scripts/built_in_font/font_license
{
  echo "micropython.wasm and micropython-lvgl.wasm contain MicroPython and minimp3; micropython-lvgl.wasm also contains LVGL"
  echo "with libraries and fonts that come with it, LVGL's binding for MicroPython, and quirc. Their licences:"
  for entry in "MicroPython=$TREE/LICENSE" "minimp3=$FIRMWARE/natmods/mp3/LICENSE.minimp3" \
    "LVGL binding for MicroPython=$LVB/LICENSE" "LVGL=$LVB/lvgl/LICENCE.txt" \
    "LodePNG=$LIBS/lodepng/LICENSE.txt" "TJpgDec=$LIBS/tjpgd/LICENSE.txt" "gifdec=$LIBS/gif/LICENSE.txt" \
    "QR Code generator=$LIBS/qrcode/LICENSE.txt" "code128=$LIBS/barcode/LICENSE.txt" \
    "printf=$LVB/lvgl/src/stdlib/builtin/LICENSE_SPRINTF.txt" "Montserrat=$FONTS/Montserrat/OFL.txt" \
    "Font Awesome=$FONTS/FontAwesome5/LICENSE.txt" "quirc=$WORK/quirc/LICENSE"; do
    printf '\n==== %s ====\n\n' "${entry%%=*}"
    tr -d '\r' < "${entry#*=}"
  done
  printf '\n==== UNSCII ====\n\nBitmap fonts by Viznut (http://viznut.fi/unscii/), in the public domain.\n'
} > "$OUT/LICENSES.txt"
cat > "$OUT/BUILD-INFO.txt" <<EOF
Built by scripts/build-wasm.sh; do not edit.
emcc: $EMCC_VERSION
micropython: https://github.com/micropython/micropython.git ($MP_SHA) with scripts/micropython/simulator.patch
lvgl: https://github.com/lvgl/lv_binding_micropython.git ($LV_BINDING_SHA) with board-firmware/patches/lv_binding and
  scripts/micropython/lv_binding.patch
quirc: https://github.com/dlbeer/quirc.git ($QUIRC_SHA)
EOF
(cd "$OUT" && sha256sum BUILD-INFO.txt LICENSES.txt micropython*.mjs micropython*.wasm > SHA256SUMS)
ls -l "$OUT"
