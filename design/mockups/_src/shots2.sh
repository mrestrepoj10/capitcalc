#!/bin/sh
# Every pass-2 state, as screenshots. usage: shots2.sh [file] [out dir]
unset XDG_RUNTIME_DIR
AB=/home/exedev/.local/share/pnpm/bin/agent-browser
export AGENT_BROWSER_SESSION=capit-design
D=$(cd "$(dirname "$0")/.." && pwd)
F=${1:-pass-2/workspace.html}
O=$D/${2:-pass-2/shots}
mkdir -p "$O"
shot() { # name width height query [js to run before the shot]
  $AB set viewport $2 $3 >/dev/null
  $AB open "file://$D/$F$4" >/dev/null
  $AB wait 1100 >/dev/null
  [ -n "$5" ] && $AB eval "$5" >/dev/null && $AB wait 500 >/dev/null
  $AB screenshot "$O/$1-$2x$3.png" | tail -1
}
PAUSE_T="new Promise(r=>setTimeout(()=>{document.getAnimations().forEach(a=>a.pause());r(1)},85))"
PAUSE="new Promise(r=>setTimeout(()=>{document.getAnimations().forEach(a=>a.pause());r(1)},150))"
if [ -n "$ONLY" ]; then eval "$ONLY"; exit; fi
for size in "1920 1080" "1440 900"; do
  shot 01-uc0 $size ""
  shot 02-uc3-attribute $size "?uc=uc3&tag=SCS-P-2101B&attr=rated_power_kw"
  shot 08-drawer-scorecard $size "?drawer=score"
done
shot 03-context-card 1920 1080 "?card=SCS-P-2101A,560,210"
shot 04-signin-readonly-and-signed-out 1920 1080 "?who=register:reviewer,dms:out"
shot 05-signin-no-access 1920 1080 "?who=register:planner,pid:reviewer"
shot 06-pending-approval 1920 1080 "" "(()=>{const i=document.querySelector('.om-p.blank input');i.value='125';document.querySelector('[data-om=submit]').click();return 1})()"
shot 07-drawer-message-log 1920 1080 "?drawer=log" "(()=>{broadcast('SCS-P-2101B','register');return 1})()"
shot 09-bar-picker 1440 900 "?q=P-2101"
shot 10-bar-alias 1440 900 "?q=NKS-P-69838"
shot 11-bar-no-match 1440 900 "?q=SCS-P-9999"
shot 12-no-model-object 1920 1080 "?tag=SCS-PT-2192B"
shot 13-sync-travel-midframe 1920 1080 "" "(()=>{broadcast('SCS-PT-2102A','pid');return $PAUSE_T})()"
shot 14-layout-change-midframe 1920 1080 "" "(()=>{document.documentElement.dataset.input='pointer';setUC('uc3');return $PAUSE})()"
shot 15-uc1 1920 1080 "?uc=uc1"
shot 16-uc2 1920 1080 "?uc=uc2"
shot 17-uc4 1920 1080 "?uc=uc4"
