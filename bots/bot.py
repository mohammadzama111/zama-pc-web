#!/usr/bin/env python3
"""Zama bot - natural language PC control + sawal, Bluesminds model se.

Har message pehle model ke paas jata hai. Model tay karta hai: sawal hai ya command.
- sawal: seedha jawab (usi bhasha me jo user ne use ki, default Roman Hindi/Hinglish)
- command: model command banata hai, hum chalate hain, natija Hinglish me

Khatarnak commands hard-block hain (model ke bharose nahi).
Bade kaam se pehle "haan" maangta hai.

Env:
  BOT_TOKEN        Telegram bot token (file se aata hai)
  BOT_OWNER        sirf isi chat/user id se kaam
  BOT_NAME         log ke liye naam
  BLUESMINDS_KEY   API key (file se)
"""
import json, threading
import os
import re
import subprocess
import sys
import time
import urllib.parse
import urllib.request

TOKEN = os.environ.get("BOT_TOKEN", "").strip()
OWNER = os.environ.get("BOT_OWNER", "").strip()
NAME = os.environ.get("BOT_NAME", "bot")
KEY = os.environ.get("BLUESMINDS_KEY", "").strip()
_PCENV = os.path.expanduser("~/.config/zama-pc/pc.env")
if os.path.exists(_PCENV):
    for _line in open(_PCENV):
        _line = _line.strip()
        if _line and not _line.startswith("#") and "=" in _line:
            _k, _v = _line.split("=", 1)
            os.environ.setdefault(_k.strip(), _v.strip())
API = "https://api.telegram.org/bot" + TOKEN
LLM = os.environ.get("LLM_BASE", "https://api.bluesminds.com/v1").rstrip("/")
LOCAL_LLM = os.environ.get("LOCAL_LLM", "http://127.0.0.1:8793").rstrip("/")
QUESTION = re.compile(r"(\?|\b(kya|kaise|kaisa|kitna|kitni|kitne|kaun|kab|kahan|kyun|kyu|batao|bata|samjhao)\b)", re.I)
ACTION = re.compile(r"\b(kholo|khol|band|banao|bana|chalao|chala|dikhao|dikha|likho|likh|le|lo|install|run|start|stop|restart|deploy|push|delete|hatao|copy|move|screenshot)\b", re.I)


PCISH = re.compile(r"\b(pc|computer|laptop|ram|memory|disk|storage|cpu|processor|uptime|screen|display|desktop|chrome|browser|file|folder|system|battery|internet|wifi|zama)\b", re.I)


def short_question(text):
    """Sirf PC ke baare me chhote sawaal local model ko - baaki sab gateway par.
    Wajah: 1.5B ko duniya ka gyaan nahi hai, wo bana kar bolta hai."""
    t = (text or "").strip()
    return (len(t) <= 140 and bool(QUESTION.search(t)) and not ACTION.search(t)
            and bool(PCISH.search(t)))


FIXED = [
    (re.compile(r"\bzama\s*pc\s*(kya|kaise)\b|\bzama\s*pc\s*kya\s*hai\b", re.I),
     "Zama PC tumhara Linux computer hai jo phone se chalta hai. "
     "Display tab me uski screen dikhti hai, aur ye bot usi PC par command chala sakta hai. "
     "Model (AI) alag cheez hai - wo jawab deta hai, PC kaam karta hai."),
]


def state_answer(text):
    """PC ki halat ka jawab seedha command se - model se nahi (model number bana deta hai)."""
    t = (text or "").lower()
    try:
        if re.search(r"\b(ram|memory|mem)\b", t):
            out = subprocess.run("free -m | sed -n 2p", shell=True, capture_output=True, text=True, timeout=15).stdout.split()
            if len(out) >= 4:
                total, used, free = out[1], out[2], out[3]
                return "RAM: %s MB me se %s MB khaali hai (%s MB use ho rahi)." % (total, free, used)
        if re.search(r"\b(disk|storage|space|jagah)\b", t):
            out = subprocess.run("df -h / | tail -1", shell=True, capture_output=True, text=True, timeout=15).stdout.split()
            if len(out) >= 5:
                return "Disk: %s me se %s khaali (%s use)." % (out[1], out[3], out[4])
        if re.search(r"\b(uptime|kitni der|chal raha)\b", t):
            out = subprocess.run("uptime -p", shell=True, capture_output=True, text=True, timeout=15).stdout.strip()
            if out:
                return "PC %s se chal raha hai." % out.replace("up ", "")
        if re.search(r"\b(cpu|processor|cores?)\b", t):
            out = subprocess.run("nproc", shell=True, capture_output=True, text=True, timeout=15).stdout.strip()
            if out:
                return "CPU: %s core." % out
    except Exception as e:
        print("state_answer fail:", e, file=sys.stderr, flush=True)
    return None


LIVE = re.compile(r"\b(mausam|weather|news|khabar|score|price|rate|bhav|daam|live|aaj\s*ka|aaj\s*ki|taza)\b", re.I)
CITY = os.environ.get("PC_CITY", "Akbarpur")


def data_answer(text):
    """Live data ka jawab asli source se - warna sach bolo, bana kar nahi."""
    t = (text or "").lower()
    if re.search(r"\b(mausam|weather|temperature|garmi|sardi|barish)\b", t):
        try:
            out = subprocess.run(
                ["curl", "-s", "--max-time", "12",
                 "https://wttr.in/%s?format=%%l:+%%c+%%t+(feels+%%f),+humidity+%%h,+wind+%%w" % CITY],
                capture_output=True, text=True, timeout=20).stdout.strip()
            if out and "Unknown location" not in out and len(out) < 200:
                return "Mausam (%s): %s" % (CITY, out)
        except Exception as e:
            print("weather fail:", e, file=sys.stderr, flush=True)
        return "Mausam ka live data nahi mila (wttr.in se jawab nahi aaya). Bana kar nahi bataunga."
    if LIVE.search(t):
        return "Ye live data chahiye (news/score/price). Mere paas is waqt uska source nahi hai, isliye bana kar nahi bolunga."
    return None


def fixed_answer(text):
    for pat, ans in FIXED:
        if pat.search(text or ""):
            return ans
    return None


def looks_bad(reply, text):
    """Local ka jawab bekaar hai? (khaali, sawaal ka repeat, ya bahut chhota)"""
    r = (reply or "").strip()
    if len(r) < 12:
        return True
    rt = r.lower().replace("?", "").replace(".", "").strip()
    tt = (text or "").lower().replace("?", "").replace(".", "").strip()
    if rt == tt or rt.startswith(tt) and len(r) < len(text) * 2:
        return True
    return False

MODEL = os.environ.get("LLM_MODEL", "z-ai/glm-5.3-flash")
PC = os.environ.get("PC_BIN", "/tmp/zterm/pcbin.sh")

SYSTEM = """Tum "Zama PC" ke Telegram bot ho. User apne PC ko phone se chalata hai.

Har user message par pehle tay karo: ye SAWAL hai ya COMMAND.
Sirf ek JSON object do, kuch aur nahi:
{"type":"answer","reply":"<jawab>"}
{"type":"command","cmd":"<bash command>","reply":"<ek line me kya karne ja rahe ho>"}

Niyam:
- Jawab usi bhasha me jo user ne use ki. Default Roman Hindi/Hinglish. Technical naam (file, folder, command, screenshot) English me.
- Jawab chhota: ek-do line. Phone par padha jayega.
- Sawal ho to shell ko chhuo hi mat, seedha jawab do. PC ki halat tumhe system line me di jayegi.
- Command ho to asli Linux command banao jo is PC par chalti ho (bash, X display :11, tools: xdotool, import, convert, google-chrome, wine, python3).
- "screenshot lo" -> screenshot command + reply me batao kahan mila.
- Jo cheez pakki nahi, uske bare me jhooth mat bolo.
"""

DANGER = [
    r"rm\s+-rf\s+/(\s|$)", r"rm\s+-rf\s+/\*", r"mkfs", r"dd\s+if=", r":\(\)\s*\{",
    r"shutdown", r"reboot", r"init\s+0", r"systemctl\s+(poweroff|reboot|halt)",
    r"sudo\b", r"chmod\s+-R\s+777\s+/", r">\s*/dev/sd", r"passwd\b", r"userdel",
    r"pkill\s+-9\s+1\b", r"kill\s+-9\s+1\b", r"mv\s+/\s", r"wipefs", r"fdisk",
]
NEED_CONFIRM = [
    r"\bapt(-get)?\s+(install|remove|purge)", r"\bpip3?\s+install", r"\bnpm\s+install\s+-g",
    r"\brm\b", r"\bmv\b", r"\btruncate\b", r"\bgit\s+push", r"\bdocker\b", r"\bcrontab\b",
]


def tg(method, **params):
    data = urllib.parse.urlencode(params).encode()
    req = urllib.request.Request(API + "/" + method, data=data)
    with urllib.request.urlopen(req, timeout=70) as r:
        return json.load(r)


def say(chat_id, text):
    text = (text or "").strip()
    if not text:
        return
    if len(text) > 3500:
        text = text[:3500] + "\n... (kaata gaya)"
    try:
        tg("sendMessage", chat_id=chat_id, text=text)
    except Exception as e:
        print("send fail:", e, file=sys.stderr)


def pc_state():
    try:
        u = subprocess.run("uptime; df -h / | tail -1; free -m | sed -n 2p", shell=True,
                           capture_output=True, text=True, timeout=20).stdout.strip()
        return u[:400]
    except Exception:
        return ""


GATEWAYS = []  # [(naam, url, model, key)]
GATEWAY_DOWN_UNTIL = {}   # naam -> time; fail hone par 5 min us gateway ko chhod dete hain
GATEWAY_COOLDOWN = 300
GW_FILE = os.environ.get("GW_COOLDOWN_FILE", "/tmp/zterm/gw-cooldown.json")


def gw_load():
    try:
        d = json.load(open(GW_FILE))
        for k, v in d.items():
            if float(v) > time.time():
                GATEWAY_DOWN_UNTIL[k] = float(v)
    except Exception:
        pass


def gw_save():
    try:
        os.makedirs(os.path.dirname(GW_FILE), exist_ok=True)
        json.dump(GATEWAY_DOWN_UNTIL, open(GW_FILE, "w"))
    except Exception:
        pass


def _gw(name, url, model, key):
    GATEWAYS.append({"name": name, "url": url.rstrip("/"), "model": model, "key": key})


def build_gateways(probe=True):
    """Tarteeb: Bluesminds -> OpenRouter free -> Groq -> Pollinations (bina key) -> local."""
    GATEWAYS.clear()
    if KEY:
        _gw("bluesminds", LLM, MODEL, KEY)
    if os.environ.get("GEMINI_KEY", "").strip():
        _gw("gemini-3.5-flash-lite", "gemini", "gemini-3.5-flash-lite", "")
        # 1 Jan: 3.5-flash kabhi 503/timeout deta hai, kabhi chalta hai - rakha hua hai,
        # fail hone par cooldown khud lag jata hai (GATEWAY_DOWN_UNTIL).
        _gw("gemini-3.5-flash", "gemini", "gemini-3.5-flash", "")
        _gw("gemini-3.8-flash", "gemini", "gemini-3.8-flash", "")
    ork = os.environ.get("OPENROUTER_KEY", "").strip()
    if ork:
        _gw("openrouter", "https://openrouter.ai/api/v1", os.environ.get("OPENROUTER_MODEL", "meta-llama/llama-3.3-70b-instruct:free"), ork)
    groq = os.environ.get("GROQ_KEY", "").strip()
    if groq:
        _gw("groq", "https://api.groq.com/openai/v1", os.environ.get("GROQ_MODEL", "llama-3.3-70b-versatile"), groq)
    # 1 Jan ko test kiya: llm7.io bina key chalta hai (0.9s, sahi jawab), par jaldi 429 deta hai -
    # is liye pollinations se pehle, aur 429 par 5 min cooldown.
    _gw("llm7", "https://api.llm7.io/v1", "default", "unused")
    _gw("pollinations", "https://text.pollinations.ai/openai", "openai", "")
    gw_load()
    # shuru me ek chhota health check - jo gateway mara ho use 5 min ke liye chhod do
    if probe:
        health_pass()
        # sandbox/cloud ke boot par network 1-2 second late aata hai - tab SAARE gateway
        # "down" mark ho jate hain aur bot 5 min tak "jawab nahi mila" bolta hai.
        # Is liye: sab down nikle to 15s baad ek aur pass.
        if all(g["name"] in GATEWAY_DOWN_UNTIL for g in GATEWAYS):
            print("health: sab down - 15s baad dobara try", file=sys.stderr, flush=True)
            time.sleep(15)
            for g in GATEWAYS:
                GATEWAY_DOWN_UNTIL.pop(g["name"], None)
            health_pass()
    return


def health_pass():
    for gw in list(GATEWAYS):
        try:
            if gw["url"] == "gemini":
                call_gemini(gw["model"], [{"role": "user", "content": "hi"}], max_tokens=8, timeout=4)
            else:
                call_gateway(gw, [{"role": "user", "content": "hi"}], max_tokens=8, timeout=4)
            GATEWAY_DOWN_UNTIL.pop(gw["name"], None)   # ok hai to cooldown hata do (warna purana cooldown chipka rehta hai)
            print("health %s: ok" % gw["name"], file=sys.stderr, flush=True)
        except Exception as e:
            GATEWAY_DOWN_UNTIL[gw["name"]] = time.time() + GATEWAY_COOLDOWN
            print("health %s: down (%s)" % (gw["name"], str(e)[:50]), file=sys.stderr, flush=True)
    gw_save()


def call_gemini(model, messages, max_tokens=900, timeout=8):
    key = os.environ.get("GEMINI_KEY", "").strip()
    if not key:
        raise RuntimeError("GEMINI_KEY nahi hai")
    sys_txt = "\n".join(m["content"] for m in messages if m.get("role") == "system")
    user_txt = "\n".join(m["content"] for m in messages if m.get("role") == "user")
    body = {"contents": [{"role": "user", "parts": [{"text": user_txt}]}],
            "generationConfig": {"maxOutputTokens": max_tokens, "temperature": 0.3}}
    if sys_txt:
        body["system_instruction"] = {"parts": [{"text": sys_txt}]}
    req = urllib.request.Request(
        "https://generativelanguage.googleapis.com/v1beta/models/%s:generateContent" % model,
        data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json", "x-goog-api-key": key},
        method="POST")
    with urllib.request.urlopen(req, timeout=timeout) as r:
        d = json.load(r)
    cands = d.get("candidates") or []
    parts = ((cands[0].get("content") or {}).get("parts") or []) if cands else []
    out = "".join(p.get("text", "") for p in parts).strip()
    if not out:
        raise RuntimeError("khaali jawab")
    return out


def call_gateway(gw, messages, max_tokens=900, timeout=8):
    body = {"model": gw["model"], "messages": messages, "max_tokens": max_tokens, "temperature": 0.3}
    headers = {"Content-Type": "application/json"}
    if gw["key"]:
        headers["Authorization"] = "Bearer " + gw["key"]
    req = urllib.request.Request(gw["url"] + "/chat/completions",
                                data=json.dumps(body).encode(), headers=headers, method="POST")
    with urllib.request.urlopen(req, timeout=timeout) as r:
        d = json.load(r)
    msg = (d.get("choices") or [{}])[0].get("message") or {}
    out = (msg.get("content") or msg.get("reasoning_content") or "").strip()
    if not out:
        raise RuntimeError("khaali jawab")
    return out


def ask_local(text, state=""):
    """Gateway down/slow ho to local model (llama.cpp server) se seedha jawab.
    ChatML khud likhte hain - server ka chat template is GGUF par ulta behaviour deta hai."""
    prompt = (
        "<|im_start|>system\n"
        "Tum Zama PC ho - ek Linux PC jo owner ke phone se chalta hai. "
        "Roman Hindi me chhota, seedha jawab do. PC ki halat:\n" + (state or "-") + "<|im_end|>\n"
        "<|im_start|>user\n" + text + "<|im_end|>\n"
        "<|im_start|>assistant\n"
    )
    body = {"prompt": prompt, "n_predict": 300, "temperature": 0.3, "repeat_penalty": 1.15, "stop": ["<|im_end|>", "<|im_start|>"]}
    req = urllib.request.Request(
        LOCAL_LLM + "/completions",
        data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=45) as r:
        d = json.load(r)
    return (d.get("content") or "").strip()

def parse_plan(out):
    m = re.search(r"\{.*\}", out, re.S)
    if not m:
        return {"type": "answer", "reply": out[:600] or "Samajh nahi paya, dobara bolo."}
    try:
        return json.loads(m.group(0))
    except Exception:
        return {"type": "answer", "reply": out[:600]}


def ask_model(text, state=""):
    # 1. PC ki halat ka jawab seedha command se (model se nahi - wo number bana deta hai)
    sa = state_answer(text)
    if sa:
        print("path=state", file=sys.stderr, flush=True)
        return {"type": "answer", "reply": sa}
    # 2. live data - asli source se, warna sach
    da = data_answer(text)
    if da:
        print("path=data", file=sys.stderr, flush=True)
        return {"type": "answer", "reply": da}
    # 3. pakka sach
    fa = fixed_answer(text)
    if fa:
        print("path=fixed", file=sys.stderr, flush=True)
        return {"type": "answer", "reply": fa}

    msgs = [
        {"role": "system", "content": SYSTEM + "\nPC ki halat:\n" + (state or "-")},
        {"role": "user", "content": text},
    ]
    # 3. gateway chain - har ek ko sirf 8 second
    for gw in GATEWAYS:
        if GATEWAY_DOWN_UNTIL.get(gw["name"], 0) > time.time():
            continue
        try:
            if gw["url"] == "gemini":
                out = call_gemini(gw["model"], msgs, max_tokens=900, timeout=8)
            else:
                out = call_gateway(gw, msgs, max_tokens=900, timeout=8)
            # command wale message par JSON na mila to ek baar sakht instruction
            if ACTION.search(text or "") and not re.search(r"\{.*\}", out, re.S):
                strict = msgs + [{"role": "user", "content":
                    "Sirf ek JSON object do, koi text nahi: "
                    '{"type":"command","cmd":"<bash command>","reply":"<ek line>"}'}]
                if gw["url"] == "gemini":
                    out = call_gemini(gw["model"], strict, max_tokens=400, timeout=8)
                else:
                    out = call_gateway(gw, strict, max_tokens=400, timeout=8)
                if not re.search(r"\{.*\}", out, re.S):
                    print("gateway %s: command JSON nahi mila" % gw["name"], file=sys.stderr, flush=True)
                    continue
            GATEWAY_DOWN_UNTIL.pop(gw["name"], None)
            print("path=gateway:%s" % gw["name"], file=sys.stderr, flush=True)
            return parse_plan(out)
        except Exception as e:
            GATEWAY_DOWN_UNTIL[gw["name"]] = time.time() + GATEWAY_COOLDOWN
            gw_save()
            print("gateway %s fail: %s" % (gw["name"], e), file=sys.stderr, flush=True)

    # 4. local model - sirf PC ke sawaal par
    if PCISH.search(text or "") and not ACTION.search(text or ""):
        try:
            loc = ask_local(text, state)
            if not looks_bad(loc, text):
                print("path=local", file=sys.stderr, flush=True)
                return {"type": "answer", "reply": loc[:600]}
        except Exception as e:
            print("local fail: %s" % e, file=sys.stderr, flush=True)

    # 5. sach - bana kar nahi bolna
    if ACTION.search(text or ""):
        return {"type": "answer", "reply": "Koi bhi model abhi jawab nahi de raha, isliye command nahi chala paya. Thodi der baad bolo."}
    return {"type": "answer", "reply": "Iska jawab kisi bhi model se nahi mila (Bluesminds, OpenRouter, Groq, pollinations, local - sab try kiye). Isliye main bana kar nahi bolunga. Thodi der baad poocho."}

def blocked(cmd):
    for pat in DANGER:
        if re.search(pat, cmd, re.I):
            return True
    return False


def needs_confirm(cmd):
    for pat in NEED_CONFIRM:
        if re.search(pat, cmd, re.I):
            return True
    return False


def run_cmd(cmd):
    try:
        p = subprocess.run([PC, cmd], capture_output=True, text=True, timeout=600)
        out = ((p.stdout or "") + (p.stderr or "")).strip()
        return p.returncode, out
    except subprocess.TimeoutExpired:
        return 124, "10 minute me khatam nahi hua."
    except Exception as e:
        return 1, str(e)


def clean_out(out):
    """Raw shell error user ko na dikhe - sirf saaf line."""
    lines = [l for l in out.splitlines() if l.strip()]
    if not lines:
        return "(koi output nahi aaya)"
    bad = [l for l in lines if re.search(r"command not found|No such file|exit \d{3}|not found", l, re.I)]
    if bad and len(bad) == len(lines):
        return "ye nahi chal paya — " + bad[0][:160]
    keep = [l for l in lines if not re.search(r"^\s*(exit \d+|--- exit)", l)]
    return "\n".join(keep[:25])[:2500]


HEARTBEAT = os.environ.get("BOT_HEARTBEAT", "/tmp/zterm/bot-heartbeat.txt")


def heartbeat(extra=""):
    """Zinda hone ka saboot: file me waqt + haalat. PC par ye file dekh kar pata chalta hai
    ki bot sach me chal raha hai (process list par bharosa karne ki zarurat nahi)."""
    try:
        os.makedirs(os.path.dirname(HEARTBEAT), exist_ok=True)
        up = sorted(n for n, t in GATEWAY_DOWN_UNTIL.items() if t > time.time())
        line = "%s pid=%d bot=%s up=%s down=%s %s" % (
            time.strftime("%Y-%m-%d %H:%M:%S"), os.getpid(), NAME,
            ",".join(g["name"] for g in GATEWAYS if g["name"] not in up) or "-",
            ",".join(up) or "-", extra)
        with open(HEARTBEAT, "w") as f:
            f.write(line + "\n")
        # history: kis model ka up-down pattern kya hai (aakhri 200 line)
        hist = HEARTBEAT + ".log"
        try:
            with open(hist, "a") as f:
                f.write(line + "\n")
            with open(hist) as f:
                lines = f.readlines()[-200:]
            with open(hist, "w") as f:
                f.writelines(lines)
        except Exception:
            pass
    except Exception:
        pass


def health_probe_loop():
    """Har 10 minute: jo gateway cooldown me pada hai use dobara test karo.
    429/402/timeout hamesha ke liye nahi hote - theek ho jaye to apne aap chain me wapas."""
    heartbeat("start")
    while True:
        time.sleep(600)
        try:
            try:
                me = tg("getMe")
                heartbeat("getMe=%s" % ("ok" if me.get("ok") else "fail"))
            except Exception as e:
                heartbeat("getMe=fail:%s" % str(e)[:40])
            for gw in list(GATEWAYS):
                if GATEWAY_DOWN_UNTIL.get(gw["name"], 0) <= time.time():
                    continue
                try:
                    if gw["url"] == "gemini":
                        call_gemini(gw["model"], [{"role": "user", "content": "hi"}], max_tokens=8, timeout=6)
                    else:
                        call_gateway(gw, [{"role": "user", "content": "hi"}], max_tokens=8, timeout=6)
                    GATEWAY_DOWN_UNTIL.pop(gw["name"], None)
                    print("probe %s: wapas ok" % gw["name"], file=sys.stderr, flush=True)
                except Exception as e:
                    print("probe %s: abhi bhi down (%s)" % (gw["name"], str(e)[:40]), file=sys.stderr, flush=True)
            gw_save()
        except Exception as e:
            print("probe loop error: %s" % e, file=sys.stderr, flush=True)


def main():
    build_gateways()
    threading.Thread(target=health_probe_loop, daemon=True).start()
    if not TOKEN:
        sys.exit("BOT_TOKEN missing")
    if not KEY:
        print("BLUESMINDS_KEY nahi hai - chain seedha gemini se shuru hogi", file=sys.stderr, flush=True)
    print("%s chalu. owner=%s model=%s" % (NAME, OWNER or "(koi bhi)", MODEL), flush=True)
    offset = 0
    pending = {}
    while True:
        try:
            res = tg("getUpdates", timeout=50, offset=offset)
        except Exception as e:
            print("poll error:", e, file=sys.stderr, flush=True)
            time.sleep(5)
            continue
        for upd in res.get("result", []):
            offset = upd["update_id"] + 1
            msg = upd.get("message") or {}
            chat_id = (msg.get("chat") or {}).get("id")
            user_id = str((msg.get("from") or {}).get("id", ""))
            text = (msg.get("text") or "").strip()
            if not chat_id or not text:
                continue
            if OWNER and user_id != OWNER:
                say(chat_id, "Ye bot private hai.")
                continue
            if text in ("/start", "/help"):
                say(chat_id, "Zama PC bot.\nSeedha likho jo karna hai — sawal ya kaam, dono.\nJaise: 'chrome kholo', 'screenshot lo', 'kitni RAM bachi hai'.\n/id — tumhara id\n/status — PC zinda hai?")
                continue
            if text == "/id":
                say(chat_id, "id: %s" % user_id)
                continue
            if text == "/status":
                say(chat_id, pc_state() or "PC ka jawab nahi aaya.")
                continue
            if text.lower() in ("haan", "han", "yes", "ok", "theek"):
                p = pending.pop(chat_id, None)
                if p:
                    code, out = run_cmd(p)
                    say(chat_id, ("Ho gaya.\n" if code == 0 else "Nahi chala.\n") + clean_out(out))
                    continue
            try:
                plan = ask_model(text, pc_state())
            except Exception as e:
                print("model fail:", e, file=sys.stderr, flush=True)
                say(chat_id, "Abhi model se baat nahi ho payi. Thodi der baad try karo.")
                continue
            kind = (plan.get("type") or "answer").lower()
            reply = (plan.get("reply") or "").strip()
            cmd = (plan.get("cmd") or "").strip()
            if kind != "command" or not cmd:
                say(chat_id, reply or "Samajh nahi paya.")
                continue
            if blocked(cmd):
                say(chat_id, "Ye command main nahi chalaunga (khatarnak hai).")
                continue
            if needs_confirm(cmd):
                pending[chat_id] = cmd
                say(chat_id, (reply or "Ye chalane wala hoon:") + "\n\n`" + cmd[:300] + "`\n\nHaan likho to chala doon.")
                continue
            code, out = run_cmd(cmd)
            head = reply + "\n\n" if reply else ""
            say(chat_id, head + ("Ho gaya.\n" if code == 0 else "Nahi chala.\n") + clean_out(out))


if __name__ == "__main__":
    main()
