#!/usr/bin/env python3
"""pc-cloud - PC ko website se chalao (poller).

PC par chalta hai, bahar se koi port nahi khulta. Ye khud site se poochta hai:
"koi kaam hai?" -> kaam milta hai -> zama-pc ke `pc` wrapper se chalata hai ->
output wapas site par. History local audit log me rehti hai.

Chalane se pehle:
    export PC_WEB_URL=https://<site>
    export PC_DEVICE_TOKEN=<site ke Setup panel se>
    python3 pc-cloud.py

Env (optional):
    PC_BIN=/path/to/pc        (default: pc PATH me)
    PC_AUDIT=~/.local/share/zama-pc/audit.jsonl
    PC_TIMEOUT=600            (seconds, per command)
    PC_OUT_CAP=8192           (bytes)
"""
import json
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

URL = (os.environ.get("PC_WEB_URL") or "").rstrip("/")
TOKEN = (os.environ.get("PC_DEVICE_TOKEN") or "").strip()
PC = os.environ.get("PC_BIN") or "pc"
AUDIT = os.path.expanduser(os.environ.get("PC_AUDIT") or "~/.local/share/zama-pc/audit.jsonl")
TIMEOUT = int(os.environ.get("PC_TIMEOUT") or 600)
OUT_CAP = int(os.environ.get("PC_OUT_CAP") or 8192)
WAIT = 25

# Ye commands kabhi nahi chalengi - galti se bhi nahi.
BLOCK = [
    r"\brm\s+(-[a-zA-Z]*\s+)*-?[a-zA-Z]*[rR][a-zA-Z]*\s+/(\s|$)",
    r"\brm\s+-[a-zA-Z]*[rR][a-zA-Z]*f?\s+/\*",
    r"\bmkfs(\.\w+)?\b",
    r"\bdd\s+[^\n]*\bof=/dev/(sd|nvme|vd|hd)",
    r"\b(shutdown|reboot|poweroff|halt)\b",
    r"\binit\s+[06]\b",
    r"\bwipefs\b",
    r"\bfdisk\b|\bsfdisk\b|\bparted\b",
    r":\s*\(\s*\)\s*\{.*\};?\s*:",
    r"\bchmod\s+-R\s+0?777\s+/\s*$",
    r"\bchown\s+-R\s+\S+\s+/\s*$",
    r">\s*/dev/(sd|nvme|vd)",
    r"\b(apt|apt-get)\s+(remove|purge)\s+--?auto-remove\s+(libc6|systemd|linux-image)",
    r"\bmv\s+/\s+/dev/null",
    r"\bcrontab\s+-r\b",
    r"\buserdel\s+-r\s+root\b",
]
BLOCK_RE = [re.compile(p, re.IGNORECASE) for p in BLOCK]


def blocked(cmd):
    for rx in BLOCK_RE:
        if rx.search(cmd):
            return rx.pattern
    return None


def req(path, data=None, timeout=70, wait=False):
    url = URL + path
    body = None
    headers = {"Authorization": "Bearer " + TOKEN}
    if data is not None:
        body = json.dumps(data).encode()
        headers["Content-Type"] = "application/json"
    r = urllib.request.Request(url, data=body, headers=headers, method="POST" if data is not None else "GET")
    try:
        with urllib.request.urlopen(r, timeout=timeout) as resp:
            if resp.status == 204:
                return None
            raw = resp.read()
            return json.loads(raw.decode() or "{}")
    except urllib.error.HTTPError as e:
        if e.code == 204:
            return None
        detail = ""
        try:
            detail = e.read().decode()[:200]
        except Exception:
            pass
        raise RuntimeError("HTTP %s %s %s" % (e.code, path, detail))


def audit_add(rec):
    try:
        os.makedirs(os.path.dirname(AUDIT), exist_ok=True)
        with open(AUDIT, "a", encoding="utf-8") as f:
            f.write(json.dumps(rec, ensure_ascii=False) + "\n")
    except Exception as e:
        print("audit likhne me dikkat:", e, file=sys.stderr)


def audit_tail(n=50):
    try:
        with open(AUDIT, "r", encoding="utf-8") as f:
            lines = f.readlines()[-n:]
    except FileNotFoundError:
        return []
    out = []
    for ln in lines:
        try:
            out.append(json.loads(ln))
        except Exception:
            pass
    return out


def run(cmd):
    started = time.time()
    try:
        p = subprocess.run([PC, cmd], capture_output=True, text=True, timeout=TIMEOUT)
        out = (p.stdout or "") + (("\n[stderr]\n" + p.stderr) if p.stderr else "")
        code = p.returncode
    except subprocess.TimeoutExpired:
        out = "%d minute me khatam nahi hua - band kar diya" % (TIMEOUT // 60)
        code = 124
    except FileNotFoundError:
        out = "pc wrapper nahi mila (%s). zama-pc ka setup.sh chalao." % PC
        code = 127
    except Exception as e:
        out = "chalane me error: %s" % e
        code = 1
    ms = int((time.time() - started) * 1000)
    out = out.strip() or "(koi output nahi)"
    if len(out) > OUT_CAP:
        out = out[:OUT_CAP] + "\n... (kaata gaya, %d bytes)" % len(out)
    return out, code, ms


def sync():
    items = audit_tail(50)
    if not items:
        return
    try:
        r = req("/api/sync", {"items": items})
        print("history bheji:", (r or {}).get("added", 0))
    except Exception as e:
        print("sync fail:", e, file=sys.stderr)




KNOWN_CMDS = set("""ls ll la cd pwd cat head tail grep rg find ps top htop df du free uptime whoami id
uname date echo which command python python3 pip pip3 node npm npx git apt apt-get sudo curl wget tar
gzip zip unzip mkdir rmdir rm cp mv touch chmod chown ln nano vim vi code ffmpeg ffprobe convert
sqlite3 docker podman systemctl journalctl service dmesg history env export kill pkill killall nohup
ssh scp rsync psql less more stat wc sort uniq awk sed xrandr xdotool openbox tint2 xterm libreoffice
make clear bash sh snap dpkg ping ip ss netstat nmap tmux screen crontab reboot shutdown lsblk mount
lsof reboot who am i""".split())


FLAG_CMDS = set("""apt apt-get pip pip3 npm npx git docker systemctl snap dpkg tar ffmpeg sed awk
find grep mount ln chmod useradd curl wget python3 node ffprobe""".split())


def looks_natural(cmd):
    """Insaan ka sawaal shell me na jaye.
    Rule: / se shuru ho to chalega. 2+ word ho aur pehla word jaana-pehchaana na ho to block.
    4+ word ho, koi shell chinh (| ; & $ ( ) > <) na ho, doosra word flag (-x) na ho, aur
    pehla word package/tool wala na ho -> block (jaise "make a ludo type android game")."""
    c = (cmd or "").strip()
    if not c:
        return True
    if c.startswith("/"):
        return False
    parts = c.split()
    if len(parts) >= 2 and parts[0] not in KNOWN_CMDS and not any(ch in c for ch in "|;&$()><"):
        return True
    if (len(parts) >= 4 and not any(ch in c for ch in "|;&$()><")
            and parts[0] not in FLAG_CMDS and not parts[1].startswith("-")):
        return True
    return False

def sysinfo():
    """PC ke asli numbers - kuch bhi bana hua nahi."""
    import os
    out = {}
    try:
        cores = 0
        with open("/proc/cpuinfo") as f:
            cores = sum(1 for line in f if line.startswith("processor"))
        out["cores"] = cores
    except Exception:
        out["cores"] = os.cpu_count() or 0
    try:
        with open("/proc/loadavg") as f:
            out["load"] = float(f.read().split()[0])
    except Exception:
        out["load"] = 0.0
    try:
        with open("/proc/meminfo") as f:
            m = {}
            for line in f:
                k, v = line.split(":", 1)
                m[k] = int(v.strip().split()[0])
        # /proc/meminfo kB deta hai; site bytes maanti hai - isliye 1024 se multiply
        out["ramTotal"] = m.get("MemTotal", 0) * 1024
        out["ramUsed"] = (m.get("MemTotal", 0) - m.get("MemAvailable", m.get("MemFree", 0))) * 1024
    except Exception:
        out["ramTotal"] = out["ramUsed"] = 0
    try:
        st = os.statvfs("/")
        out["diskTotal"] = st.f_blocks * st.f_frsize
        out["diskUsed"] = (st.f_blocks - st.f_bfree) * st.f_frsize
    except Exception:
        out["diskTotal"] = out["diskUsed"] = 0
    try:
        with open("/proc/uptime") as f:
            out["uptime"] = int(float(f.read().split()[0]))
    except Exception:
        out["uptime"] = 0
    try:
        out["kernel"] = os.uname().release
    except Exception:
        out["kernel"] = ""
    out["cpu"] = round(min(100.0, (out.get("load") or 0) * 100.0 / max(1, out.get("cores") or 1)), 1)
    return out


SW_LIST = ["python3", "node", "npm", "java", "gcc", "g++", "git", "ffmpeg", "libreoffice",
           "nmap", "aircrack-ng", "sqlmap", "hydra", "curl", "wget", "convert", "sqlite3",
           "godot", "blender", "krita"]


def swcheck():
    """Kaun sa software asli me laga hai - command -v se, jhooth nahi."""
    import shutil
    out = {}
    for name in SW_LIST:
        out[name] = bool(shutil.which(name))
    return out


def sys_loop():
    import threading
    while True:
        try:
            payload = sysinfo()
            payload["sw"] = swcheck()
            req("/api/sys", payload, timeout=10)
        except Exception:
            pass
        time.sleep(5)

def main():
    if not URL or not TOKEN:
        sys.exit("PC_WEB_URL aur PC_DEVICE_TOKEN set karo (site ke Setup panel se)")
    print("pc-cloud chalu ->", URL)
    print("pc wrapper:", PC, "| audit:", AUDIT)
    sync()
    try:
        import threading
        threading.Thread(target=sys_loop, daemon=True).start()
    except Exception as e:
        print("sys thread nahi chala:", e, file=sys.stderr)
    idle = 0
    while True:
        try:
            r = req("/api/poll?wait=%d" % WAIT, timeout=WAIT + 20)
        except KeyboardInterrupt:
            print("\nband kiya")
            return
        except Exception as e:
            idle += 1
            if idle in (1, 5) or idle % 60 == 0:
                print("poll fail (%d): %s" % (idle, e), file=sys.stderr)
            time.sleep(min(3 + idle, 20))
            continue
        idle = 0
        if not r or not r.get("job"):
            continue
        job = r["job"]
        cmd = job.get("cmd", "")
        jid = job.get("id", "")
        print(">>", cmd)
        if job.get("kind") == "chat":
            # site ka chat: PC ka apna model chain (bots/bot.py), key sirf PC par
            import base64 as _b64
            txt = job.get("text") or ""
            try:
                p2 = subprocess.run(
                    [sys.executable, "/workspace/zama-pc-web/pc-chat.py", _b64.b64encode(txt.encode()).decode()],
                    capture_output=True, text=True, timeout=120,
                    env=dict(os.environ, DISPLAY=os.environ.get("DISPLAY", ":11")))
                out = (p2.stdout or "").strip() or "Jawab nahi mila."
            except subprocess.TimeoutExpired:
                out = "Jawab 2 minute me nahi aaya. Dobara bolo."
            print("chat:", out[:200])
            try:
                req("/api/result", {"id": jid, "output": out[:4000] or "Jawab nahi mila.", "code": 0, "ms": 0})
            except Exception as e:
                print("chat result bhejne me dikkat:", e, file=sys.stderr)
            continue
        forced = cmd.strip().startswith("/")
        if forced:
            cmd = cmd.strip()[1:].strip()
        if not forced and looks_natural(cmd):
            # insaan ka sawaal shell me nahi chalega - seedha jawab
            msg = ('Maine ye samjha: "' + cmd + '". Ye meri command list me nahi hai, is liye kuch nahi chalaya.\n'
                   'Command chahiye to saaf command likho, jaise /ls -la ya /df -h.')
            print("rok diya (natural language):", cmd)
            try:
                req("/api/result", {"id": jid, "output": msg, "code": 0, "ms": 0})
            except Exception as e:
                print("result bhejne me dikkat:", e, file=sys.stderr)
            continue
        hit = blocked(cmd)
        if hit:
            out, code, ms = "Ye command band hai (safety blocklist).", 126, 0
        else:
            out, code, ms = run(cmd)
        print(out[:400])
        rec = {"id": jid, "cmd": cmd, "output": out, "code": code, "ms": ms, "at": int(time.time() * 1000)}
        audit_add(rec)
        for attempt in range(5):
            try:
                req("/api/result", {"id": jid, "output": out, "code": code, "ms": ms})
                break
            except Exception as e:
                print("result bhejne me dikkat (%d): %s" % (attempt + 1, e), file=sys.stderr)
                time.sleep(2 + attempt * 2)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\nband kiya")
