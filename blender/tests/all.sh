#!/bin/sh
# Runs every Blender test file at the same time, each in its own Blender. Prints problems and one line per file.
cd "$(dirname "$0")" || exit 1
out=$(mktemp -d); trap 'rm -rf "$out"' EXIT
for f in test_*.py; do
  ( blender -b --factory-startup --python-exit-code 1 -P run.py -- "${f%.py}" > "$out/$f" 2>&1; echo $? > "$out/$f.code" ) &
done
wait
bad=0
for f in test_*.py; do
  if [ "$(cat "$out/$f.code")" = 0 ]; then echo "$f: $(grep '^Ran' "$out/$f") OK"; else bad=1; echo "$f: FAILED"; { sed -n '/^=====/,/^Ran /p' "$out/$f"; echo "--- the end of its output:"; grep -vE '^(Info|Blender|$)' "$out/$f" | tail -20; } | head -120; fi
done
[ $bad = 0 ] && echo "All Blender tests passed"
exit $bad
