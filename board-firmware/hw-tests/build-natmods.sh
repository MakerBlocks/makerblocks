#!/bin/bash
# Rebuild the test modules in natmods/ (each chip) with @makerblocks/native-build, and compare them with
# natmods/SHA256SUMS. Off-board: no board is touched. Needs Node 22 and `npm ci` done in openblocks/.
#
#   build-natmods.sh --out DIR [--write]
#
# Inputs, from the environment (see README.md, "The test modules"):
#   CLANG_WASM_RISCV, CLANG_WASM_XTENSA   clang.wasm for each chip (not .gz)
#   HEADERS_C3, HEADERS_S3, HEADERS_P4     makerblocks-esp32c3-abi1.headers.tar.gz, makerblocks-esp32s3-abi1.headers.tar.gz,
#                                          makerblocks-esp32p4-abi1001.headers.tar.gz
#   DS18B20_CPP                            ds18b20.cpp of github.com/DFRobot/pxt-ds18b20 (MIT)
#   SEN55_CPP                              sen55.cpp of github.com/bsiever/pxt-sen55 (MIT)
#   FEATURES1_C                            examples/natmod/features1/features1.c of MicroPython 1.29 (MIT)
# The Pybit's IR.cpp (github.com/siyeenove/pxt_pybit, MIT) is the importer's test fixture in this repo,
# and the two probes are in natmods/src.
#
# Exit 0 when every module rebuilt byte for byte as committed; 1 otherwise (then --write copies the new
# ones into natmods/ and rewrites SHA256SUMS: do that only for a new ABI, and test them on the boards).
set -eu
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
REPO=$(cd "$HERE/../.." && pwd)
NB=$REPO/openblocks/packages/makerblocks-native-build
IR=$REPO/openblocks/packages/makerblocks-makecode-import/test/fixtures/siyeenove_pxt_pybit/IR.cpp
out=""; write=0
while [ $# -gt 0 ]; do
  case "$1" in
    --out) out=${2:?}; shift 2;;
    --write) write=1; shift;;
    *) sed -n '2,17p' "$0"; exit 64;;
  esac
done
[ -n "$out" ] || { sed -n '2,17p' "$0"; exit 64; }
for v in CLANG_WASM_RISCV CLANG_WASM_XTENSA HEADERS_C3 HEADERS_S3 HEADERS_P4 DS18B20_CPP SEN55_CPP FEATURES1_C; do
  [ -f "${!v:-}" ] || { echo "build-natmods: set $v to an existing file" >&2; exit 64; }
done
mkdir -p "$out"
out=$(cd "$out" && pwd)
cd "$NB"
node_build() { node --experimental-strip-types --no-warnings "$@" | tail -n 1; }
# rv32imafc is the ESP32-P4: the C3's architecture for MicroPython, but floats go in FPU registers (ABI 1001).
for spec in rv32imc:CLANG_WASM_RISCV:HEADERS_C3:esp32c3-abi1 xtensawin:CLANG_WASM_XTENSA:HEADERS_S3:esp32s3-abi1 \
            rv32imafc:CLANG_WASM_RISCV:HEADERS_P4:esp32p4-abi1001; do
  IFS=: read -r arch cv hv chip <<<"$spec"
  common=(--clang-wasm "${!cv}" --headers "${!hv}" --firmware "firmware/makerblocks-$chip.json")
  for m in "pybit_infrared:$IR" "ds18b20:$DS18B20_CPP" "sen55:$SEN55_CPP" \
           "shimprobe:$HERE/natmods/src/shimprobe.cpp" "strprobe:$HERE/natmods/src/strprobe.cpp"; do
    node_build scripts/build-module.ts "${common[@]}" --module "${m%%:*}" --out "$out/$arch-${m%%:*}" "${m#*:}"
    install -D -m 644 "$out/$arch-${m%%:*}/${m%%:*}.mpy" "$out/natmods/$arch/${m%%:*}.mpy"
  done
  node_build scripts/build-natmod.ts "${common[@]}" --module features1 --out "$out/$arch-features1" "$FEATURES1_C"
  install -D -m 644 "$out/$arch-features1/features1.mpy" "$out/natmods/$arch/features1.mpy"
done
# A module for the C3, which the P4 must refuse (hwtest.py, suite abi).
cp "$out/natmods/rv32imc/shimprobe.mpy" "$out/natmods/rv32imafc/c3probe.mpy"
cd "$out/natmods"
if sha256sum --quiet -c "$HERE/natmods/SHA256SUMS"; then
  echo "build-natmods: all modules identical to natmods/SHA256SUMS"
  exit 0
fi
echo "build-natmods: the rebuilt modules differ from natmods/SHA256SUMS" >&2
if [ $write = 1 ]; then
  for a in rv32imc xtensawin rv32imafc; do mkdir -p "$HERE/natmods/$a"; cp "$a"/*.mpy "$HERE/natmods/$a/"; done
  (cd "$HERE/natmods" && sha256sum rv32imc/*.mpy xtensawin/*.mpy rv32imafc/*.mpy > SHA256SUMS)
  echo "build-natmods: copied into natmods/ and rewrote SHA256SUMS" >&2
fi
exit 1
