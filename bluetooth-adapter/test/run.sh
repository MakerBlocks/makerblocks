#!/bin/bash
# The parts that need no ESP32, on this computer.
set -euo pipefail
cd "$(dirname "$0")"
out=$(mktemp -d); trap 'rm -rf "$out"' EXIT
check=-fsanitize=address,undefined
echo 'int main(void) { return 0; }' | ${CC:-cc} $check -x c -o "$out/x" - 2>/dev/null || { check=; echo "(without the memory checks: libasan is not installed)"; }
${CC:-cc} -O1 -g -Wall -Wextra $check -o "$out/t" test_stream.c ../main/stream.c -lm
"$out/t"
