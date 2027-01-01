#!/usr/bin/env python3
"""PC ka apna chat endpoint ka dimaag: site ka chat yahan aata hai.

Site -> /api/command (kind=chat) -> pc-cloud.py poller -> ye script -> bots/bot.py ki chain
(Bluesminds -> Gemini -> pollinations -> local 1.5B -> saaf "nahi mila").
Key sirf PC par rehti hai; Render par kuch nahi jaata.

Use: pc-chat.py <base64 text>
"""
import base64
import importlib.util
import os
import subprocess
import sys

BOT = "/workspace/zama-pc-web/bots/bot.py"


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
