#!/bin/sh
# Screenshot a mockup at both sizes. usage: shoot.sh <html path relative to mockups> <out dir> <name> [query]
unset XDG_RUNTIME_DIR
AB=/home/exedev/.local/share/pnpm/bin/agent-browser
export AGENT_BROWSER_SESSION=capit-design
D=$(cd "$(dirname "$0")/.." && pwd)
mkdir -p "$D/$2"
for size in "1920 1080" "1440 900"; do
  set -- "$1" "$2" "$3" "$4" $size
  $AB set viewport $5 $6 >/dev/null
  $AB open "file://$D/$1$4" >/dev/null
  $AB wait 1100 >/dev/null
  $AB screenshot "$D/$2/$3-$5x$6.png" | tail -1
done
