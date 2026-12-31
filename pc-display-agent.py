#!/usr/bin/env python3
"""pc-display-agent - PC ki asli screen site par bhejta hai, mouse/keyboard wapas lagata hai.

pc ke ANDAR chalta hai (rootfs me), is liye ise pc-display-stream host script se chalao.
PC par koi inbound port nahi khulta - sab kuch outbound HTTP hai.

Env:
  PC_WEB_URL, PC_DEVICE_TOKEN  (zaroori)
  PC_DISPLAY=:1  PC_GEOM=1280x720  PC_FPS=3  PC_QUALITY=65
  PC_CAPTURE   (optional) apna capture command, PNG stdout par de
  PC_XDOTOOL   (optional) xdotool ka path
"""
import base64
import hashlib
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request

URL = (os.environ.get("PC_WEB_URL") or "").rstrip("/")
TOK = (os.environ.get("PC_DEVICE_TOKEN") or "").strip()
DISP = os.environ.get("PC_DISPLAY") or ":1"
GEOM = os.environ.get("PC_GEOM") or "1280x720"
FPS = float(os.environ.get("PC_FPS") or 6)
QUAL = os.environ.get("PC_QUALITY") or "65"
CAPTURE = os.environ.get("PC_CAPTURE") or ""
XDOTOOL = os.environ.get("PC_XDOTOOL") or (shutil.which("xdotool") or "xdotool")
os.environ["DISPLAY"] = DISP

W, H = (GEOM.split("x") + ["720"])[:2]
W, H = int(W), int(H)


def post(path, obj, timeout=12):
    data = json.dumps(obj).encode()
    r = urllib.request.Request(URL + path, data=data, method="POST",
                               headers={"Authorization": "Bearer " + TOK, "Content-Type": "application/json"})
    with urllib.request.urlopen(r, timeout=timeout) as resp:
        return json.loads(resp.read().decode() or "{}")


def get(path, timeout=12):
    r = urllib.request.Request(URL + path, headers={"Authorization": "Bearer " + TOK})
    with urllib.request.urlopen(r, timeout=timeout) as resp:
        raw = resp.read()
        return json.loads(raw.decode() or "{}") if raw else {}


def grab():
    if CAPTURE:
        png = subprocess.run(CAPTURE, shell=True, capture_output=True, timeout=20).stdout
    else:
        png = subprocess.run(["import", "-window", "root", "png:-"], capture_output=True, timeout=20).stdout
    if not png:
        return b""
    jpg = subprocess.run(["convert", "-", "-quality", QUAL, "-resize", "%dx%d" % (W, H), "jpg:-"],
                         input=png, capture_output=True, timeout=20).stdout
    return jpg


def apply(ev):
    t = ev.get("t")
    x, y = int(ev.get("x") or 0), int(ev.get("y") or 0)
    try:
        if t == "move":
            subprocess.run([XDOTOOL, "mousemove", str(x), str(y)], timeout=5, capture_output=True)
        elif t == "click":
            b = int(ev.get("b") or 1)
            subprocess.run([XDOTOOL, "mousemove", str(x), str(y)], timeout=5, capture_output=True)
            subprocess.run([XDOTOOL, "click", str(b)], timeout=5, capture_output=True)
        elif t == "down":
            subprocess.run([XDOTOOL, "mousemove", str(x), str(y)], timeout=5, capture_output=True)
            subprocess.run([XDOTOOL, "mousedown", str(int(ev.get("b") or 1))], timeout=5, capture_output=True)
        elif t == "up":
            subprocess.run([XDOTOOL, "mouseup", str(int(ev.get("b") or 1))], timeout=5, capture_output=True)
        elif t == "scroll":
            dy = int(ev.get("dy") or 0)
            btn = "4" if dy > 0 else "5"
            for _ in range(min(10, max(1, abs(dy)))):
                subprocess.run([XDOTOOL, "click", btn], timeout=5, capture_output=True)
        elif t == "key":
            k = ev.get("k") or ""
            if k:
                subprocess.run([XDOTOOL, "key", k], timeout=5, capture_output=True)
        elif t == "text":
            s = ev.get("s") or ""
            if s:
                subprocess.run([XDOTOOL, "type", "--", s], timeout=10, capture_output=True)
    except Exception as e:
        print("input fail:", e, file=sys.stderr)


def main():
    if not URL or not TOK:
        sys.exit("PC_WEB_URL aur PC_DEVICE_TOKEN chahiye")
    print("display agent chalu ->", URL, "| display", DISP, GEOM, "| fps", FPS)
    interval = 1.0 / max(0.5, FPS)
    fails = 0
    last_hash = ""
    last_post = 0.0
    sent = 0
    force = True
    while True:
        started = time.time()
        try:
            jpg = grab()
            if jpg:
                h = hashlib.sha1(jpg).hexdigest()
                # screen na badli ho to frame dobara mat bhejo (bandwidth bachao, input ke waqt turant bhejo)
                # screen na badli ho to bhi har 20 sec me ek keepalive frame
                # (server 12 sec baad frame ko stale maan leta hai -> Display tab khaali ho jata hai)
                stale = (time.time() - last_post) > 20
                if force or h != last_hash or stale:
                    post("/api/display/frame", {"jpeg": base64.b64encode(jpg).decode(), "w": W, "h": H})
                    last_hash = h
                    last_post = time.time()
                    sent += 1
                    force = False
                fails = 0
            res = get("/api/display/input?wait=0", timeout=6)
            events = res.get("events") or []
            for ev in events:
                apply(ev)
            if events:
                force = True  # input ke baad turant naya frame
        except urllib.error.HTTPError as e:
            print("http", e.code, file=sys.stderr)
            time.sleep(2)
        except Exception as e:
            fails += 1
            if fails in (1, 5) or fails % 30 == 0:
                print("loop fail (%d): %s" % (fails, e), file=sys.stderr)
            time.sleep(min(1 + fails, 10))
        left = interval - (time.time() - started)
        if left > 0:
            time.sleep(left)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\nband")
