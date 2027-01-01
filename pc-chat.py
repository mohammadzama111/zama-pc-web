#!/usr/bin/env python3
"""PC ka apna chat endpoint ka dimaag: site ka chat yahan aata hai.

Site -> /api/command (kind=chat) -> pc-cloud.py poller -> ye script -> bots/bot.py ki chain
(Bluesminds -> Gemini -> pollinations -> local 1.5B -> saaf "nahi mila").
Key sirf PC par rehti hai; Render par kuch nahi jaata.

Use: pc-chat.py <base64 text>
"""
import base64
import importlib.util
import json
import os
import re
import subprocess
import sys
import time

BOT = "/workspace/zama-pc-web/bots/bot.py"
PROJECTS = "/workspace/user-projects"
BUILD = re.compile(r"\b(banao|bana|banado|bana\s*do|likho|likh\s*do|create|build|site|website|script|app)\b", re.I)
BUILD_SYS = (
    "Tum ek builder ho. User jo maange uske liye chhoti, kaam karti project banao. "
    "Sirf ek JSON object do, kuch aur nahi: "
    '{"files":[{"path":"index.html","content":"<poora code>"}],"run":"<command ya khaali>","reply":"<ek line Roman Hindi>"}. '
    "Niyam: 1 se 6 file, har file 40 KB se chhoti. path simple aur relative (index.html, style.css, main.py) - "
    "kabhi / se shuru nahi, kabhi .. nahi. run me sirf wahi command jo is folder me chalti ho (jaise python3 main.py), "
    "warna khaali string. Koi bahana nahi, koi markdown nahi - sirf JSON."
)


def pick_gateway(bot, msgs, max_tokens=2000, timeout=25):
    for gw in bot.GATEWAYS:
        if bot.GATEWAY_DOWN_UNTIL.get(gw["name"], 0) > time.time():
            continue
        try:
            if gw["url"] == "gemini":
                return bot.call_gemini(gw["model"], msgs, max_tokens=max_tokens, timeout=timeout)
            return bot.call_gateway(gw, msgs, max_tokens=max_tokens, timeout=timeout)
        except Exception:
            continue
    return None


def safe_path(root, rel):
    rel = (rel or "").strip().lstrip("/")
    if not rel or ".." in rel.split("/"):
        return None
    full = os.path.normpath(os.path.join(root, rel))
    if not full.startswith(root + os.sep):
        return None
    return full


def build_files(bot, text):
    """User ke kehne par asli files banao aur chala kar dikhao. Na ho to None."""
    out = pick_gateway(bot, [{"role": "system", "content": BUILD_SYS},
                             {"role": "user", "content": text}])
    if not out:
        return None
    m = re.search(r"\{.*\}", out, re.S)
    if not m:
        return None
    try:
        j = json.loads(m.group(0))
    except Exception:
        return None
    files = j.get("files") or []
    if not isinstance(files, list) or not files or len(files) > 8:
        return None
    slug = re.sub(r"[^a-z0-9]+", "-", text.lower())[:40].strip("-") or "kaam"
    root = os.path.join(PROJECTS, time.strftime("%Y%m%d-%H%M%S") + "-" + slug)
    written = []
    for f in files:
        path = safe_path(root, f.get("path"))
        content = f.get("content")
        if not path or not isinstance(content, str) or len(content) > 40000:
            continue
        os.makedirs(os.path.dirname(path) or root, exist_ok=True)
        with open(path, "w") as fh:
            fh.write(content)
        written.append(os.path.relpath(path, root))
    if not written:
        return None
    lines = ["Bana diya: " + os.path.basename(root), "Files: " + ", ".join(written[:8])]
    run = (j.get("run") or "").strip()
    if run and len(run) < 200:
        try:
            p = subprocess.run(run, shell=True, cwd=root, capture_output=True, text=True,
                               timeout=60, env=dict(os.environ, DISPLAY=":11"))
            o = ((p.stdout or "") + (p.stderr or "")).strip()
            lines.append("Chalaya: " + run + " -> " + (o[:300] if o else "(output nahi)"))
        except subprocess.TimeoutExpired:
            lines.append("Chalaya: " + run + " -> 60 second me khatam nahi hua")
    idx = os.path.join(root, "index.html")
    if os.path.exists(idx):
        try:
            subprocess.Popen(["google-chrome", "file://" + idx], env=dict(os.environ, DISPLAY=":11"),
                             start_new_session=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            lines.append("PC ki screen par khol diya (Display tab me dekho).")
        except Exception:
            pass
        lines.append("File: file://" + idx)
    if j.get("reply"):
        lines.insert(0, str(j["reply"])[:200])
    return "\n".join(lines)


def load_bot():
    spec = importlib.util.spec_from_file_location("zbot", BOT)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


def pc_state():
    try:
        return subprocess.run("free -m | sed -n 2p; df -h / | tail -1; uptime -p",
                              shell=True, capture_output=True, text=True, timeout=10).stdout.strip()[:400]
    except Exception:
        return ""


def main():
    if len(sys.argv) < 2:
        print("khaali message")
        return 2
    try:
        text = base64.b64decode(sys.argv[1]).decode("utf-8", "replace").strip()
    except Exception:
        print("message padha nahi ja saka")
        return 2
    if not text:
        print("khaali message")
        return 2
    if len(text) > 1500:
        text = text[:1500]

    bot = load_bot()
    bot.build_gateways(probe=False)
    if BUILD.search(text) and len(text) < 400:
        built = build_files(bot, text)
        if built:
            print(built[:2500])
            return 0
    plan = bot.ask_model(text, pc_state())
    kind = (plan.get("type") or "answer").lower()

    if kind == "command":
        cmd = (plan.get("cmd") or "").strip()
        reply = (plan.get("reply") or "").strip()
        if not cmd:
            print(reply or "Command samajh nahi aaya.")
            return 0
        if bot.blocked(cmd):
            print("Ye command band hai (safety blocklist).")
            return 0
        if bot.needs_confirm(cmd):
            print((reply + "\n\n" if reply else "") + "Ye command pehle confirm karni padegi: " + cmd)
            return 0
        env = dict(os.environ, DISPLAY=":11")
        if cmd.rstrip().endswith("&"):
            # background app (chrome jaisa): chala do, output ka intezaar mat karo
            try:
                subprocess.Popen(cmd, shell=True, start_new_session=True, env=env,
                                 stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                 stdin=subprocess.DEVNULL)
                print((reply or "Chala diya.") + "\n\n(background me chala - output nahi aayega)")
                return 0
            except Exception as e:
                print("Nahi chala: " + str(e)[:200])
                return 0
        try:
            p = subprocess.run(cmd, shell=True, capture_output=True, text=True, timeout=60,
                               start_new_session=True, env=env)
            out = ((p.stdout or "") + (p.stderr or "")).strip()
        except subprocess.TimeoutExpired:
            print((reply + "\n\n" if reply else "") + "Command 90 second me khatam nahi hua.")
            return 0
        out = bot.clean_out(out) if out else "(koi output nahi)"
        print((reply + "\n\n" if reply else "") + out[:2000])
        return 0

    print((plan.get("reply") or "").strip() or "Samajh nahi aaya, phir se bolo.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
