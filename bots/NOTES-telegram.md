# Telegram bot - sach (1 Jan 2027)

## Bot kahan chalta hai
`bots/bot.py` sirf PC par chalta hai (boot.sh: `bash bots/bot-jarvis.sh`).
Token, owner id aur keys env se aate hain (`bots/bot-jarvis.sh`, `~/.config/zama-pc/pc.env`) - repo me koi key nahi.

## PC band/so jaye to Telegram par kya hota hai
**Kuch nahi aata. Chup.** Bot PC ke andar hi chalta hai, is liye PC gaya to bot bhi gaya.
Telegram par koi "PC so raha hai" message nahi aata - wo message sirf website ke chat me hai
(`public/index.html`: "PC so raha hai… 1-2 minute me jag jayega").

Iska matlab: Telegram par jawab na aana do cheezon me se kuch bhi ho sakta hai -
PC soya hua hai, ya sandbox pause se bot mar gaya (boot.sh dobara chalane par wapas aata hai).
User ko ye farq pata nahi chalta, is liye ye baat usko saaf batani chahiye.

Aage ka rasta (abhi nahi kiya): ek chhota always-on relay jo sirf itna kahe "PC so raha hai" -
wo extra service hai, owner ki marzi ke bina nahi.

## Model chain (1 Jan 2027 ka asli test)
Tarteeb: bluesminds -> gemini-3.5-flash-lite -> gemini-3.5-flash -> gemini-3.8-flash -> llm7 -> pollinations -> local.

Us din ka naapa hua sach:
- bluesminds: down (read timeout) - poore din
- gemini-3.5-flash-lite: ok, 0.4s, sahi jawab  <- filhaal akela bharosemand
- gemini-3.5-flash: 503 / timeout (bech bech me)
- gemini-3.8-flash: 429
- llm7.io (bina key): ek baar 0.9s me sahi jawab, phir 429 - last-ditch ke liye
- pollinations: 402 payment required (model=openai wala GET kabhi chalta hai, jawab bakwas)
- HF router: 403 (token me inference scope nahi)
- local Qwen 1.5B: jawab deta hai, ~9.6s, jawab ghalat - sirf aakhri sahara

3 bharpoor fallback chahiye to free API keys chahiye (Groq / Cerebras / OpenRouter) -
naya account banane se pehle owner se poochna hai.
