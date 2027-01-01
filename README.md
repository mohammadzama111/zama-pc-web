# zama-pc-web

Apne PC ko website se chalao - chat ki tarah. Phone se kuch bhi likho, command tumhare PC par chalti hai, output usi chat me wapas aata hai.

Ye [zama-pc](https://github.com/mohammadzama111/zama-pc) ke saath chalta hai: command `pc` wrapper ke andar chalti hai (root Ubuntu, host ko chhue bina).

## Kaise kaam karta hai

- Website (ye Node app) chat page + API deta hai.
- PC par `pc-cloud.py` chalta hai. Wo **khud** site se poochta hai "koi kaam hai?" - PC par koi port nahi khulta, public IP ki zaroorat nahi.
- Queue memory me hai; koi database nahi. History PC ke local audit log me rehti hai aur poller connect hote hi wapas site par aa jati hai.
- Login: passphrase (sirf tum). PC ke liye alag device token.

## PC par setup (ek dafa)

```bash
export PC_WEB_URL=https://<site>
export PC_DEVICE_TOKEN=<site ke Setup panel se>
python3 pc-cloud.py
```

`PC_BIN` se wrapper ka raasta, `PC_AUDIT` se audit file, `PC_TIMEOUT` (default 600s) - sab env se.

## Safety

- Blocklist: `rm -rf /`, `mkfs`, `dd if=... of=/dev/sdX`, `shutdown`/`reboot`, fork bomb, `wipefs`/`fdisk`, `crontab -r` wagairah kabhi nahi chalte.
- Har command ka timeout (default 10 min), output 8 KB tak.
- Har command local audit log me - id, command, exit code, time.

## Env (server)

| env | matlab |
|---|---|
| `APP_PASS` | login passphrase (zaroori) |
| `DEVICE_TOKEN` | PC ka token; na do to server khud banata hai aur Setup panel me dikhata hai |
| `SESSION_SECRET` | cookie sign karne ke liye |
| `PORT` | default 8080 |

## Local test

```bash
APP_PASS=testpass node server.js
# doosre terminal me:
PC_WEB_URL=http://localhost:8080 PC_DEVICE_TOKEN=<token> PC_BIN=./fake-pc python3 pc-cloud.py
```

## PC watchdog

`pc-watchdog.sh` har 45 second check karta hai ki PC ke process zinda hain; jo mara ho use `pc-boot.sh` se wapas uthata hai.
