# Jarvis bot ko Mohd ke apne computer par chalana (backup rasta)

Render (cloud) primary hai. Ye guide tab ke liye hai jab bot uske ghar ke computer par chalana ho.
Zaroorat: Python 3.9+, internet, aur wahi BOT_TOKEN jo @BotFather ne diya.

## 1. Files
- `bot.py`, `render_app.py` (health server, optional par achha hai)
- `env.example` -> copy kar ke `.env` banao aur values bharo (BOT_TOKEN, BOT_OWNER, GEMINI_KEY)
- Bot sirf Python standard library use karta hai - koi pip install nahi.

## 2. Linux (systemd, hamesha chalu)
```
sudo mkdir -p /opt/zama-bot && sudo cp bot.py render_app.py .env /opt/zama-bot/
sudo tee /etc/systemd/system/zama-bot.service > /dev/null <<'EOF'
[Unit]
Description=Zama Jarvis bot
After=network-online.target
Wants=network-online.target

[Service]
WorkingDirectory=/opt/zama-bot
EnvironmentFile=/opt/zama-bot/.env
ExecStart=/usr/bin/python3 /opt/zama-bot/render_app.py
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload && sudo systemctl enable --now zama-bot
systemctl status zama-bot --no-pager
```

## 3. Windows (NSSM - sabse aasan)
1. nssm.exe download karo (nssm.cc), phir admin cmd:
```
nssm install ZamaBot "C:\Python312\python.exe" "C:\zama-bot\render_app.py"
nssm set ZamaBot AppDirectory C:\zama-bot
nssm set ZamaBot AppEnvironmentExtra BOT_TOKEN=... BOT_OWNER=7982839899 GEMINI_KEY=...
nssm set ZamaBot AppExit Default Restart
nssm start ZamaBot
```
2. Ya Task Scheduler: "At log on" trigger, action = python.exe render_app.py, aur
   Settings me "If the task fails, restart every 1 minute" + "Run whether user is logged on or not".

## 4. Zinda hai ya nahi
- Browser me: `http://localhost:8080/health` -> JSON (uptime, models_up, heartbeat).
- Ya heartbeat file: `BOT_HEARTBEAT` (default `/tmp/bot-heartbeat.txt`, Windows par `C:\zama-bot\heartbeat.txt`).

## 5. Sach
- Uske computer par local model (llama.cpp) bhi chal sakta hai - tab chain ke aakhir me local bhi zinda rahega.
- Computer band hua to bot bhi band. Telegram par koi message nahi aayega (chup) - ye baat user ko pehle bata dena.
