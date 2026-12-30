#!/bin/bash
# build.sh [host] [dsp|mp3 ...]: the native modules of the editor's packs, for each kind of processor, into the packs' folders; and for this
# computer into build/, for tests/. One .mpy fits every firmware with the same MicroPython .mpy version, so a change here needs no
# new firmware. Needs MicroPython (MPY_DIR, else ../../.tools/micropython) and ESP-IDF's compilers (IDF_TOOLS_PATH).
#   xtensa  ESP32 and ESP32-S3 (built for the ESP32, whose instructions the S3 has too)
#   rv32    ESP32-C3, ESP32-C6 and ESP32-P4, without floating point
#   rv32f   ESP32-P4 only: minimp3 needs its floating-point unit to keep up
set -euo pipefail
cd "$(dirname "$0")"
export MPY_DIR=${MPY_DIR:-$PWD/../../.tools/micropython}
TOOLS=${IDF_TOOLS_PATH:-$HOME/.espressif}/tools
PATH=$(printf '%s:' "$TOOLS"/xtensa-esp-elf/*/xtensa-esp-elf/bin "$TOOLS"/riscv32-esp-elf/*/riscv32-esp-elf/bin)$PATH
PACK=../../openblocks/packages/makerblocks-boards/packs/audio-streams
only=
[ "${1:-}" != host ] || { only=1; shift; } # for this computer alone: what tests/ need, without ESP-IDF
[ $# -gt 0 ] || set -- dsp mp3

one() { # module name ARCH cross-compiler flags
    make -s MODULE="$1" ARCH="$3" CROSS="$4" FLAGS="$5" BUILD="build/$1-$2" MOD="makerblocks_$1_$2" >"build/$1-$2.log" 2>&1 ||
        { cat "build/$1-$2.log"; return 1; }
}
mkdir -p build
# mpy_ld.py's two Python packages, in a folder of their own when the system's Python has none
if ! python3 -c "import elftools, ar" 2>/dev/null; then
    [ -d build/venv ] || { python3 -m venv build/venv && build/venv/bin/pip -q install pyelftools ar; }
    PATH=$PWD/build/venv/bin:$PATH
fi
for module in "$@"; do
    one "$module" x64 x64 "" ""
    mkdir -p build/host
    mv "makerblocks_${module}_x64.mpy" "build/host/makerblocks_$module.mpy"
    [ -z "$only" ] || continue
    one "$module" xtensa xtensawin xtensa-esp32-elf- ""
    if [ "$module" = mp3 ]; then
        one "$module" rv32f rv32imc riscv32-esp-elf- "-march=rv32imafc -mabi=ilp32"
    else
        one "$module" rv32 rv32imc riscv32-esp-elf- ""
    fi
done
[ -z "$only" ] || exit 0
mkdir -p "$PACK"
mv makerblocks_*_*.mpy "$PACK"
ls -l "$PACK"/*.mpy
