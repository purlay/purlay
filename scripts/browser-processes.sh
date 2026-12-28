#!/usr/bin/env bash
# What became of the browser's processes, for a page that stands still and then dies (#2162): Playwright says "Page crashed" and
# no more. The browsers run in a container, whose processes the runner's own kernel runs and ends.
#
#   browser-processes.sh watch <file>    writes the memory and the largest processes into <file> every ten seconds, in the
#                                        background, for as long as a job may last
#   browser-processes.sh report          prints which processes died, of what and where, and what was ended for want of memory
#
# Read the time of the signal and not of "Page crashed": the runner writes a dead process's core first, 14 to 25 seconds in
# which the page only looks as if it stood still.
set -euo pipefail

SECONDS_BETWEEN=${SECONDS_BETWEEN:-10}
LONGEST_JOB=${LONGEST_JOB:-2400}

sample() {
  date -u +%FT%TZ
  grep -E '^(MemAvailable|SwapFree):' /proc/meminfo
  # Whether anything waited for memory, which comes before the kernel ends a process for it.
  head -n 1 /proc/pressure/memory
  # Names and numbers, never a command line. `times` is the processor time spent: it tells a page that spins from one that waits.
  ps -eo pid,etimes,times,stat,rss,comm --sort=-rss | head -n 9
}

case "${1:-}" in
  watch)
    mkdir -p "$(dirname "$2")"
    export SECONDS_BETWEEN
    export -f sample
    # The time limit ends it where the runner does not.
    nohup timeout "$LONGEST_JOB" bash -c 'while sample; do sleep "$SECONDS_BETWEEN"; done' >"$2" 2>&1 </dev/null &
    ;;
  report)
    echo 'processes that died by a signal, with their stacks:'
    # Asked for nothing in particular it tells of the last one alone, so it is asked for the id every such record has.
    sudo coredumpctl info --no-pager MESSAGE_ID=fc2e22bc6ee647b6b90729ab34a250b1 || echo 'none'
    echo 'processes the kernel ended for want of memory:'
    sudo dmesg --time-format iso | grep -E 'Out of memory|oom-kill|Killed process' | tail -n 40 || echo 'none'
    ;;
  *)
    echo 'usage: browser-processes.sh watch <file> | report' >&2
    exit 2
    ;;
esac
