#!/bin/bash
# Zama PC watchdog: har 45 second me dekhta hai ki key process zinda hain;
# jo mara ho use boot.sh se wapas uthata hai (boot.sh idempotent hai).
# Sandbox pause ke baad poora tree mar jata hai - us case me agli wake par
# boot.sh chalega (ye script bhi wahin se uthta hai).
LOG=/tmp/zterm/watchdog.log
mkdir -p /tmp/zterm
boot=/tmp/zterm/boot.sh
[ -x "$boot" ] || boot=/workspace/zama-pc-web/pc-boot.sh

need_restart() {
  local bots poller agent serve ui llama
  bots=$(ps -eo args | grep -c '^python3 -u bot.py$')
  poller=$(ps -eo args | grep -c '^python3 pc-cloud.py$')
  agent=$(ps -eo args | grep -c '^python3 pc-display-agent.py$')
  serve=$(ps -eo args | grep -c 'bin/jarvis serve$')
  ui=$(ps -eo args | grep -c '^python3 /workspace/zama-pc-web/jarvis-ui.py$')
  llama=$(ps -eo args | awk '$1 ~ /llama-server$/' | wc -l)
  xdpyinfo -display :11 >/dev/null 2>&1 || return 0
  [ "$bots" -ge 2 ] || return 0
  [ "$poller" -ge 1 ] || return 0
  [ "$agent" -ge 1 ] || return 0
  [ "$serve" -ge 1 ] || return 0
  [ "$ui" -ge 1 ] || return 0
  [ "$llama" -ge 1 ] || return 0
  return 1
}

while true; do
  if need_restart; then
    echo "$(date '+%F %T') kuch mara hai - boot.sh chala raha hoon" >> "$LOG"
    bash "$boot" >> "$LOG" 2>&1
  fi
  sleep 45
done
