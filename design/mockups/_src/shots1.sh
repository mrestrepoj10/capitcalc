#!/bin/sh
# Pass-1 screenshots: each direction at both sizes, plus one paused frame of the
# sync travel and one of the layout change.
unset XDG_RUNTIME_DIR
AB=/home/exedev/.local/share/pnpm/bin/agent-browser
export AGENT_BROWSER_SESSION=capit-design
D=$(cd "$(dirname "$0")/.." && pwd)
O=$D/pass-1/shots
mkdir -p "$O"
TRAVEL="(()=>{broadcast('SCS-PT-2102A','pid');return new Promise(r=>setTimeout(()=>{document.getAnimations().forEach(a=>a.pause());r(1)},110))})()"
LAYOUT="(()=>{document.documentElement.dataset.input='pointer';setUC('uc1');return new Promise(r=>setTimeout(()=>{document.getAnimations().forEach(a=>a.pause());r(1)},140))})()"
for n in a-seams b-cards c-spine; do
  for size in "1920 1080" "1440 900"; do
    set -- $size
    $AB set viewport $1 $2 >/dev/null
    $AB open "file://$D/pass-1/$n.html" >/dev/null
    $AB wait 1100 >/dev/null
    $AB screenshot "$O/$n-$1x$2.png" | tail -1
  done
  $AB set viewport 1920 1080 >/dev/null
  $AB open "file://$D/pass-1/$n.html" >/dev/null
  $AB wait 1000 >/dev/null
  $AB eval "$TRAVEL" >/dev/null
  $AB screenshot "$O/$n-travel-1920x1080.png" | tail -1
  $AB open "file://$D/pass-1/$n.html" >/dev/null
  $AB wait 1000 >/dev/null
  $AB eval "$LAYOUT" >/dev/null
  $AB screenshot "$O/$n-layout-1920x1080.png" | tail -1
done
