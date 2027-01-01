#!/bin/bash
# Zama PC: X display + desktop + agents. Idempotent - X window state se check karta hai.
export DISPLAY=:11
export PC_WEB_URL=https://zama-pc-web.onrender.com
[ -f "$HOME/.config/zama-pc/pc.env" ] && . "$HOME/.config/zama-pc/pc.env"
TOK="${PC_DEVICE_TOKEN:-}"
[ -n "$TOK" ] || { echo "PC_DEVICE_TOKEN nahi mila (~/.config/zama-pc/pc.env)"; exit 1; }
cd /workspace/zama-pc-web || exit 1
PORTABLE_PATH="$HOME/.local/bin:/workspace/opt/jdk/bin:/workspace/opt/godot"
export PATH="$PORTABLE_PATH:$PATH"

# 1. X server
if ! xdpyinfo -display :11 >/dev/null 2>&1; then
  setsid nohup Xvfb :11 -screen 0 1280x720x24 -nolisten tcp >/tmp/zterm/xvfb.log 2>&1 < /dev/null &
fi
# X ke taiyar hone tak ruko (warna xdotool "Failed creating new xdo instance" deta hai)
for i in $(seq 1 20); do
  xdpyinfo -display :11 >/dev/null 2>&1 && break
  sleep 1
done
# retry ek baar: sandbox wake ke turant baad Xvfb late start hota hai
if ! xdpyinfo -display :11 >/dev/null 2>&1; then
  pkill -f 'Xvfb :11' 2>/dev/null
  sleep 2
  setsid nohup Xvfb :11 -screen 0 1280x720x24 -nolisten tcp >/tmp/zterm/xvfb.log 2>&1 < /dev/null &
  for i in $(seq 1 25); do
    xdpyinfo -display :11 >/dev/null 2>&1 && break
    sleep 1
  done
fi

# 2. FIFO
[ -p /tmp/zterm/cmd.fifo ] || { rm -f /tmp/zterm/cmd.fifo; mkfifo /tmp/zterm/cmd.fifo; }

# 3. window manager (X se check: _NET_SUPPORTING_WM_CHECK)
if ! xprop -root _NET_SUPPORTING_WM_CHECK 2>/dev/null | grep -q 'window id'; then
  setsid nohup xfwm4 --replace >/tmp/zterm/wm.log 2>&1 < /dev/null &
  sleep 2
fi

# 4. panel
if [ -z "$(xdotool search --class tint2 2>/dev/null | head -1)" ]; then
  setsid nohup tint2 >/tmp/zterm/tint2.log 2>&1 < /dev/null &
  sleep 2
fi

# 5. terminal window
if [ -z "$(xdotool search --name 'Command Prompt' 2>/dev/null | head -1)" ]; then
  setsid nohup env GTK_THEME=Adwaita:dark xfce4-terminal --title="Command Prompt" --hide-menubar --hide-toolbar --hide-scrollbar \
    --command="/tmp/zterm/term.sh" \
    >/tmp/zterm/term.log 2>&1 < /dev/null &
  sleep 5
  TW=$(xdotool search --name "Command Prompt" | head -1)
  [ -n "$TW" ] && xdotool windowsize "$TW" 1280 688 && xdotool windowmove "$TW" 0 0
fi

# 6. display agent
if [ -z "$(ps -eo args | grep -c '^python3 pc-display-agent.py$' | grep -v '^0$')" ]; then
  PC_CAPTURE='DISPLAY=:11 xwd -root -silent > /tmp/zterm/cap.xwd && python3 /workspace/tools/xwdcap.py /tmp/zterm/cap.xwd /tmp/zterm/cap.png >/dev/null && convert /tmp/zterm/cap.png -quality 65 -resize 1280x720 jpg:-'
  setsid nohup env PC_WEB_URL=$PC_WEB_URL PC_DEVICE_TOKEN=$TOK PC_DISPLAY=:11 PC_FPS=12 PC_GEOM=960x540 PC_SCREEN=1280x720 PC_QUALITY=55 \
    PC_CAPTURE="$PC_CAPTURE" python3 pc-display-agent.py >/tmp/zterm/agent.log 2>&1 < /dev/null &
fi

# 7. poller
if [ -z "$(ps -eo args | grep -c '^python3 pc-cloud.py$' | grep -v '^0$')" ]; then
  setsid nohup env PC_BIN=/tmp/zterm/pcbin.sh PC_WEB_URL=$PC_WEB_URL PC_DEVICE_TOKEN=$TOK \
    python3 pc-cloud.py >/tmp/zterm/poller.log 2>&1 < /dev/null &
fi


# 8. telegram bot (Zama_Jarvis_bot) - sirf owner chat
if [ -z "$(ps -eo args | grep -c '^python3 -u bot.py$' | grep -v '^0$' | head -1)" ] || [ "$(ps -eo args | grep -c '^python3 -u bot.py$')" -lt 2 ]; then
  setsid nohup /workspace/zama-pc-web/bots/bot-jarvis.sh >/tmp/zterm/bot-jarvis.log 2>&1 < /dev/null &
fi


# 9. telegram bot (Zama_pc_bot) - sirf owner chat
if [ "$(ps -eo args | grep -c '^python3 -u bot.py$')" -lt 2 ]; then
  setsid nohup /workspace/zama-pc-web/bots/bot-pc.sh >/tmp/zterm/bot-pc.log 2>&1 < /dev/null &
fi


# 10. jarvis serve (OpenJarvis HTTP API - bot aur console isi se baat karte hain)
if [ -z "$(ps -eo args | grep -c 'bin/jarvis serve$' | grep -v '^0$')" ]; then
  setsid nohup /tmp/zterm/jarvis-serve.sh >/tmp/zterm/jarvis-serve.log 2>&1 < /dev/null &
fi


# 11. jarvis UI (PC par chat page, phone ke Display tab se dikhta hai)
if [ -z "$(ps -eo args | grep -c '^python3 /workspace/zama-pc-web/jarvis-ui.py$' | grep -v '^0$')" ]; then
  setsid nohup python3 /workspace/zama-pc-web/jarvis-ui.py >/tmp/zterm/jarvis-ui.log 2>&1 < /dev/null &
fi

# 12. local model (llama.cpp server, Qwen 1.5B) - internet/gateway down ho to bhi jawab
if [ "$(ps -eo args | awk '$1 ~ /llama-server$/' | wc -l)" -lt 1 ]; then
  setsid nohup /workspace/opt/llamacpp/llama-b13865/llama-server \
    -m /workspace/models/qwen2.5-1.5b-q4km.gguf -c 2048 -t 1 --jinja \
    --host 127.0.0.1 --port 8793 >/tmp/zterm/llama-server.log 2>&1 < /dev/null &
fi

# 13. watchdog (mara hua process khud uthata hai)
if [ "$(ps -eo args | grep -c '^bash /workspace/zama-pc-web/pc-watchdog.sh$')" -lt 1 ]; then
  setsid nohup bash /workspace/zama-pc-web/pc-watchdog.sh >/tmp/zterm/watchdog.out 2>&1 < /dev/null &
fi

sleep 6
echo "wm=$([ -n "$(xprop -root _NET_SUPPORTING_WM_CHECK 2>/dev/null | grep 'window id')" ] && echo ok || echo NO) panel=$([ -n "$(xdotool search --class tint2 2>/dev/null | head -1)" ] && echo ok || echo NO) term=$([ -n "$(xdotool search --name 'Command Prompt' 2>/dev/null | head -1)" ] && echo ok || echo NO)"
echo "poller=$(ps -eo args | grep -c '^python3 pc-cloud.py$') agent=$(ps -eo args | grep -c '^python3 pc-display-agent.py$')"
