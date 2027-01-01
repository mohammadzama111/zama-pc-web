# Jarvis bot ko Render par chalana (cloud, 24x7)

Sandbox har 1-2 minute me pause hota hai, is liye bot wahan nahi chal sakta. Render par free web service chalti hai.

## Service
- Type: Web Service (Python), repo `mohammadzama111/zama-pc-web`, branch `dev` (merge ke baad `main`).
- Build command: `echo no-deps`  (bot sirf Python standard library use karta hai)
- Start command: `python3 bots/render_app.py`
- Health check path: `/health` (plain text - uptime, kaun model up hai, heartbeat ki aakhri line)
- Python: `runtime.txt` me 3.11.9 pin kiya hai (Render default badal jata hai)

## Env (Render > Environment)
- `BOT_TOKEN` - @BotFather se (jo `bots/bot-jarvis.sh` me hai)
- `BOT_OWNER` - `7982839899`
- `BOT_NAME` - `Zama_Jarvis_bot`
- `GEMINI_KEY` - chain ka pehla zinda model
- (optional) `BLUESMINDS_KEY`, `OPENROUTER_KEY`, `GROQ_KEY`
- `BOT_HEARTBEAT` - `/tmp/bot-heartbeat.txt` (Render par /tmp likhne layak hai)

## Free service sota hai
Render free web service 15 min bina traffic ke so jati hai. Is liye `.github/workflows/bot-ping.yml`
har 10 min `/ping` par request bhejta hai (GitHub Actions, isi repo me, koi naya account nahi).

## Sach
- Render par **local model nahi** milega (wo sandbox ke andar hai). Chain: gemini-3.5-flash-lite -> gemini-3.5-flash -> gemini-3.8-flash -> llm7 -> pollinations.
- PC band hone ka koi matlab nahi bacha - bot cloud par hai. "PC so raha hai" wali baat sirf website ke chat par lagti hai.
- Telegram par jawab aane ka asli proof: owner khud bot ko ek message bheje aur jawab aaye. Bot khud ko message nahi bhej sakta.
