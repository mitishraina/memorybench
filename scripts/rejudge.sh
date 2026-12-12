#!/bin/bash
# Phase 3: judge the saved answers again, with no new search or answer calls (no Supermemory cost).
#   G1 = corrected gold answers (experiments/gold_corrections.json), judge as before (temp 0, 1 vote)
#   J1 = original gold answers, judge 3 times at temp 1, majority wins
# Usage: bash scripts/rejudge.sh g1|j1
# Each run gets a copy named <source>-g1 or <source>-j1. Safe to re-run: it resumes where it stopped.
set -u
cd "$(dirname "$0")/.."
VARIANT=${1:?usage: rejudge.sh g1|j1}
JUDGE=gemini-3.5-flash-lite
case "$VARIANT" in
  g1) FLAGS="--judge-temperature 0 --gold-file experiments/gold_corrections.json" ;;
  j1) FLAGS="--judge-temperature 1 --judge-votes 3" ;;
  *) echo "unknown variant: $VARIANT"; exit 1 ;;
esac
SOURCES="lite-s1 lite-s2 lite-s3 alt-s1 alt-s2 alt-s3 fail-lite fail-lite-s2 fail-lite-s3 fail-alt-s1 fail-alt-s2 fail-alt-s3"

done_count() { python3 -I -c "
import json
q=json.load(open('data/runs/$1/checkpoint.json'))['questions'].values()
print(sum(x['phases']['evaluate']['status']=='completed' for x in q), len(q))"; }

for src in $SOURCES; do
  run="$src-$VARIANT"
  [ -d "data/runs/$run" ] || bun run scripts/copy-run.ts "$src" "$run" evaluate >/dev/null
  for attempt in $(seq 1 20); do
    bun run src/index.ts run -r "$run" -f evaluate -j "$JUDGE" $FLAGS --concurrency 1 >> "data/runs/$run/rejudge.log" 2>&1
    read d t <<< "$(done_count "$run")"
    echo "$(date +%H:%M) $run attempt $attempt: $d/$t judged"
    [ "$d" = "$t" ] && break
    sleep 30   # Gemini free-tier rate limit: wait and resume
  done
  [ "$d" = "$t" ] || { echo "Stopped at $run (probably the daily Gemini quota). Run the same command later to resume."; exit 1; }
done
echo "All $VARIANT runs judged."
