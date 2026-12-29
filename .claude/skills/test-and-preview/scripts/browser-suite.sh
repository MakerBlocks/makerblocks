#!/bin/bash
# browser-suite.sh <folder for the logs>: the editor's Chromium tests in four parts at the same time, on the build in build/
set -uo pipefail
[ $# = 1 ] || { echo "browser-suite.sh <folder for the logs>"; exit 64; }
mkdir -p "$1"; logs=$(cd "$1" && pwd)
cd "$(dirname "$0")/../../../../openblocks/packages/scratch-gui" || exit 1
parts=()
for i in 1 2 3 4; do
    CI=1 PLAYWRIGHT_JUNIT_OUTPUT_NAME="$logs/junit$i.xml" npx playwright test --project=chromium --workers=2 --timeout=90000 \
        --shard="$i/4" --reporter=line --output="$logs/out$i" </dev/null >"$logs/part$i.log" 2>&1 &
    parts+=($!)
done
failed=0
for i in 1 2 3 4; do
    wait "${parts[i-1]}"; code=$?
    [ $code = 0 ] || failed=1
    echo "part $i exit $code"; tail -4 "$logs/part$i.log"
done
exit $failed
