#!/usr/bin/env python3
"""Zama Jarvis bot - Render (cloud) par chalane ke liye.

Do kaam ek saath:
  1. Telegram polling (bot.py ka main loop) ek thread me
  2. ek chhota HTTP server jo /health par aakhri heartbeat line deta hai
     (Render free service ko zinda rakhne ke liye bahar se ping isi par aata hai)

Env: BOT_TOKEN (zaroori), BOT_OWNER, GEMINI_KEY (ya baaki chain keys), PORT (Render deta hai).
"""
import json, os, sys, threading, time, importlib.util
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("bot", os.path.join(HERE, "bot.py"))
bot = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bot)

STATE = {"started": time.time(), "last_ping": None, "pings": 0, "last_health": ""}


def _beat_line():
    try:
        with open(bot.HEARTBEAT) as f:
            return f.read().strip()
    except Exception:
        return ""


class H(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *a):
        pass

    def _send(self, code, body, ctype="text/plain; charset=utf-8"):
        b = body.encode() if isinstance(body, str) else body
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(b)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(b)

    def do_GET(self):
        p = self.path.split("?")[0]
        if p in ("/health", "/"):
            up = sorted(g["name"] for g in bot.GATEWAYS
                        if bot.GATEWAY_DOWN_UNTIL.get(g["name"], 0) <= time.time())
            down = sorted(n for n, t in bot.GATEWAY_DOWN_UNTIL.items() if t > time.time())
            mins = int((time.time() - STATE["started"]) // 60)
            # plain text - seedha phone par padha ja sake, JSON ke andar chhupa na ho
            lines = [
                "Zama Jarvis bot - zinda hai",
                "uptime: %d min" % mins,
                "bot: %s (owner %s)" % (bot.NAME, bot.OWNER),
                "models up: %s" % (", ".join(up) or "-"),
                "models down: %s" % (", ".join(down) or "-"),
                "heartbeat: %s" % (_beat_line() or "(abhi nahi likhi)"),
                "checked: %s" % time.strftime("%Y-%m-%d %H:%M:%S"),
            ]
            return self._send(200, "\n".join(lines) + "\n")
        if p == "/health.json":
            up = sorted(g["name"] for g in bot.GATEWAYS
                        if bot.GATEWAY_DOWN_UNTIL.get(g["name"], 0) <= time.time())
            down = sorted(n for n, t in bot.GATEWAY_DOWN_UNTIL.items() if t > time.time())
            d = {"ok": True, "bot": bot.NAME, "owner": bot.OWNER,
                 "up_seconds": int(time.time() - STATE["started"]),
                 "models_up": up, "models_down": down,
                 "heartbeat": _beat_line(),
                 "pings": STATE["pings"], "last_ping": STATE["last_ping"],
                 "checked_at": time.strftime("%Y-%m-%d %H:%M:%S")}
            return self._send(200, json.dumps(d, ensure_ascii=False), "application/json; charset=utf-8")
        if p == "/ping":
            STATE["pings"] += 1
            STATE["last_ping"] = time.strftime("%Y-%m-%d %H:%M:%S")
            return self._send(200, "pong")
        return self._send(404, "nahi mila")


def serve():
    port = int(os.environ.get("PORT", "8080"))
    srv = ThreadingHTTPServer(("0.0.0.0", port), H)
    print("health server :%d par chalu" % port, flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    threading.Thread(target=serve, daemon=True).start()
    bot.main()
