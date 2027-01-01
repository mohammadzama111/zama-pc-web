'use strict';
// intents.js - Roman Hindi phrasebook + 5 actions.
// Har action apna sach batata hai: jo cheez judi nahi hai, wo "juda nahi" kehta hai.

const WORKS = [
  { id: 'zama-os',   names: ['zama os', 'zamaos', 'os'], site: 'https://zamaos.vercel.app', repo: null },
  { id: 'zama-pc-web', names: ['zama pc web', 'pc web', 'ye site'], site: 'https://zama-pc-web.onrender.com', repo: 'mohammadzama111/zama-pc-web' },
  { id: 'zama-pc',   names: ['zama pc', 'pc repo'], site: null, repo: 'mohammadzama111/zama-pc' },
  { id: 'street-empire', names: ['street empire', 'game', 'khel'], site: null, repo: 'mohammadzama111/street-empire' },
  { id: 'library',   names: ['library', 'kitab', 'kitabein', 'husaini library', 'shia book library'], site: null, repo: null },
  { id: 'ahkam',     names: ['ahkam', 'ahkam seekho', 'ahkam ki video'], site: null, repo: 'mohammadzama111/ahkam-seekho', yt: '@ahkamseekho' },
  { id: 'tareekh',   names: ['islam ki tareekh', 'tareekh'], site: null, repo: null, yt: '@islam_ki_tareekh' },
  { id: 'jarvis',    names: ['jarvis'], site: null, repo: null },
  { id: 'work-hub',  names: ['work hub', 'hub'], site: null, repo: 'mohammadzama111/zama-work-hub' },
  { id: 'direct-dl', names: ['direct dl', 'downloader', 'mz player'], site: 'https://zama-direct-dl.onrender.com', repo: 'mohammadzama111/zama-direct-dl' }
];

function findWork(text) {
  const t = text.toLowerCase();
  let best = null;
  for (const w of WORKS) {
    for (const n of w.names) {
      if (t.includes(n) && (!best || n.length > best.len)) best = { work: w, len: n.length };
    }
  }
  return best ? best.work : null;
}

async function head(url, ms) {
  const t = new AbortController();
  const timer = setTimeout(() => t.abort(), ms || 12000);
  try {
    const r = await fetch(url, { method: 'GET', redirect: 'follow', signal: t.signal, headers: { 'user-agent': 'zama-pc-web' } });
    return { ok: r.ok, code: r.status };
  } catch (e) {
    return { ok: false, code: 0, err: String(e.message || e) };
  } finally { clearTimeout(timer); }
}

async function lastCommit(repo) {
  const t = new AbortController();
  const timer = setTimeout(() => t.abort(), 12000);
  try {
    const r = await fetch('https://api.github.com/repos/' + repo + '/commits?per_page=1', { signal: t.signal, headers: { 'user-agent': 'zama-pc-web', accept: 'application/vnd.github+json' } });
    if (r.status === 404) return { private: true };
    const j = await r.json();
    if (!Array.isArray(j) || !j.length) return { empty: true };
    return { sha: j[0].sha.slice(0, 7), msg: (j[0].commit.message || '').split('\n')[0], at: j[0].commit.committer.date };
  } catch (e) { return { err: String(e.message || e) }; }
  finally { clearTimeout(timer); }
}

function age(iso) {
  const ms = Date.now() - new Date(iso).getTime();
  const h = Math.floor(ms / 3600000);
  if (h < 1) return Math.max(1, Math.floor(ms / 60000)) + ' min pehle';
  if (h < 48) return h + ' ghante pehle';
  return Math.floor(h / 24) + ' din pehle';
}

async function workStatus(work) {
  const out = [];
  out.push('Kaam: ' + work.id);
  if (work.site) {
    const r = await head(work.site);
    out.push('Site: ' + (r.ok ? 'chal rahi hai (' + r.code + ')' : 'band/nahi khuli (code ' + (r.code || 'x') + ')') + ' - ' + work.site);
  } else out.push('Site: record me URL nahi hai');
  if (work.repo) {
    const c = await lastCommit(work.repo);
    if (c.private) out.push('Repo: private hai, commit info bina token nahi mil sakti');
    else if (c.sha) out.push('Repo: aakhri commit ' + c.sha + ' - "' + c.msg + '" (' + age(c.at) + ')');
    else if (c.empty) out.push('Repo: koi commit nahi');
    else out.push('Repo: check nahi hua (' + (c.err || '?') + ')');
  } else out.push('Repo: record me nahi hai');
  return out.join('\n');
}

async function allStatus() {
  const rows = [];
  for (const w of WORKS) {
    if (!w.site) continue;
    const r = await head(w.site, 8000);
    rows.push((r.ok ? 'UP   ' : 'DOWN ') + w.id + '  ' + w.site + (r.ok ? '' : ' (code ' + (r.code || 'x') + ')'));
  }
  return rows.length ? rows.join('\n') : 'Kisi work ka URL record me nahi hai.';
}

async function deploy(work) {
  const key = 'DEPLOY_HOOK_' + work.id.toUpperCase().replace(/-/g, '_');
  const hook = (process.env[key] || '').trim();
  if (!hook) return 'Deploy hook juda nahi hai (' + key + '). Render/Vercel me hook banao, phir mujhe do - uske baad yahi se deploy chalega.';
  const r = await head(hook);
  return r.ok ? ('Deploy trigger ho gaya: ' + work.id + ' (' + r.code + ')') : ('Deploy nahi chala (code ' + (r.code || 'x') + ')');
}

async function libraryCount() {
  const u = (process.env.LIBRARY_STATS_URL || '').trim();
  if (!u) return 'Library ka stats API juda nahi hai (LIBRARY_STATS_URL). Uska endpoint do, phir aaj ka count yahin dikhega.';
  try {
    const r = await fetch(u, { headers: { 'user-agent': 'zama-pc-web' } });
    const j = await r.json();
    return 'Library aaj: ' + JSON.stringify(j).slice(0, 400);
  } catch (e) { return 'Library stats nahi mile: ' + String(e.message || e); }
}

async function channelToday(handle) {
  try {
    const page = await (await fetch('https://www.youtube.com/' + handle, { headers: { 'user-agent': 'Mozilla/5.0' } })).text();
    const m = page.match(/"channelId":"(UC[-\w]{20,24})"/);
    if (!m) return 'Channel id nahi mili (' + handle + ')';
    const feed = await (await fetch('https://www.youtube.com/feeds/videos.xml?channel_id=' + m[1], { headers: { 'user-agent': 'Mozilla/5.0' } })).text();
    const items = [...feed.matchAll(/<entry>[\s\S]*?<title>([\s\S]*?)<\/title>[\s\S]*?<published>([^<]+)<\/published>/g)].slice(0, 3);
    if (!items.length) return 'Channel par koi video nahi mili (' + handle + ')';
    const today = new Date().toISOString().slice(0, 10);
    const latest = items[0];
    const pubDay = latest[2].slice(0, 10);
    return (pubDay === today ? 'Aaj ki video lagi hai: ' : 'Aaj koi video nahi lagi. Aakhri video: ') + latest[1].trim() + ' (' + age(latest[2]) + ')';
  } catch (e) { return 'Channel check fail: ' + String(e.message || e); }
}

const RULES = [
  { re: /\b(deploy|build|publish|live karo|chadha do|daal do)\b/i, act: 'deploy' },
  { re: /\b(status|haal|kya haal|chal raha|chal rahi|zinda|kaise chal)\b/i, act: 'status' },
  { re: /\b(kitni|kitne)\b.*\b(kitab|kitabein|book|upload)\b|\b(upload count|aaj ka count)\b/i, act: 'library' },
  { re: /\b(video|vlog)\b.*\b(lagi|aayi|hai kya|aaj)\b|\baaj ka video\b/i, act: 'video' }
];

const SHELL_CMDS = ['ls','ll','la','df','du','ps','top','htop','free','uptime','whoami','id','pwd','uname','cat','head','tail','less','cd','echo','grep','rg','find','locate','mkdir','rmdir','rm','cp','mv','touch','chmod','chown','ln','tar','gzip','unzip','zip','systemctl','service','journalctl','dmesg','apt','apt-get','dpkg','snap','pip','pip3','npm','npx','node','python','python3','git','curl','wget','ping','ip','ss','netstat','nmap','docker','podman','kill','pkill','killall','psql','sqlite3','ffmpeg','tmux','screen','crontab','reboot','shutdown','lsblk','mount','lsof','stat','wc','sort','uniq','awk','sed','xrandr','xdotool','openbox','tint2','xterm','code','libreoffice'];

const GREET_RE = /^(hi+|hii+|hello+|hey+|hlo|helo|salam+|assalam[ou]?\s*alaikum|namaste|namaskar|good\s*(morning|afternoon|evening|night)|yo|sup)\b/i;
const THANKS_RE = /^(thanks?|thank you|shukriya|dhanyavad|bye|good\s*bye|alvida|chalta hu|milte hain)\b/i;

// Roman Hindi sawaal -> kaunsi command chale
const QMAP = [
  { re: /\b(aaj ki tareekh|kya date|date kya|tareekh kya)\b/i, cmd: 'date' },
  { re: /\b(kitna baja|time kya|samay kya)\b/i, cmd: 'date "+%H:%M %d-%m-%Y"' },
  { re: /\b(home me kya|kaunsi files|meri files|folder me kya)\b/i, cmd: 'ls -la ~ | head -20' },
  { re: /\b(sabse badi file|badi files)\b/i, cmd: 'du -ah ~ 2>/dev/null | sort -rh | head -10' },
  { re: /\b(kernel|linux version)\b/i, cmd: 'uname -sr' },
  { re: /\b(hostname|computer ka naam)\b/i, cmd: 'hostname' },
  { re: /\b(mera ip|ip kya|ip address)\b/i, cmd: 'hostname -I' },
  { re: /\b(internet|net chal raha|online hu)\b/i, cmd: 'ping -c 2 -W 2 1.1.1.1' },
  { re: /\b(python ka version|python version)\b/i, cmd: 'python3 --version' },
  { re: /\b(node ka version|node version)\b/i, cmd: 'node --version' },
  { re: /\b(git ka version|git version)\b/i, cmd: 'git --version' },
  { re: /\b(ffmpeg ka version|ffmpeg version)\b/i, cmd: 'ffmpeg -version | head -1' },
  { re: /\b(kaun logged|kaun login|users kaun)\b/i, cmd: 'who' },
  { re: /\b(kaunsi service|services chal|service list)\b/i, cmd: 'systemctl list-units --type=service --state=running 2>/dev/null | head -15' },
  { re: /\b(docker chal|docker me kya)\b/i, cmd: 'docker ps 2>&1 | head -10' },
  { re: /\b(process|processes|kya chal raha|kaun chal raha)\b/i, cmd: 'ps -eo pid,pcpu,pmem,comm --sort=-pcpu | head -12' },
  { re: /\b(disk|jagah|space|storage|hard disk)\b/i, cmd: 'df -h /' },
  { re: /\b(memory|ram|mem)\b/i, cmd: 'free -h' },
  { re: /\b(port|ports|khula hai kya)\b/i, cmd: 'ss -tulpn' },
  { re: /\b(uptime|kitni der se chalu)\b/i, cmd: 'uptime' },
  { re: /\b(cpu)\b/i, cmd: 'top -bn1 | head -12' },
  { re: /\b(install|installed|laga hua|software|package)\b/i, cmd: "dpkg-query -W -f='${Package}\\n' | wc -l" },
  { re: /\b(files?|फाइल|folder|फोल्डर|dikhao|dikha do|list karo)\b/i, cmd: 'ls -la ~ | head -30' }
];

function looksLikeShell(raw) {
  const first = raw.split(/\s+/)[0].toLowerCase().replace(/^.*\//, '');
  return SHELL_CMDS.indexOf(first) >= 0;
}

// returns {kind:'pc', cmd} | {kind:'intent', ...} | {kind:'reply', text}
function route(text) {
  const raw = String(text || '').trim();
  if (!raw) return { kind: 'reply', text: 'Kuch likho.' };
  // "/" ka matlab: user jaan boojh kar command de raha hai.
  // 1) pehle Roman Hindi mapping, 2) phir command list, 3) warna saaf jawab.
  // "/" ya "$" se shuru ho to sirf nishaan hatao - baaki aam Hinglish ki tarah samjho
  const hadSlash = /^(\/|\$)/.test(raw);
  const body = hadSlash ? raw.replace(/^(\/|\$)\s*/, '').trim() : raw;
  if (hadSlash) {
    for (const q of QMAP) if (q.re.test(body)) return { kind: 'pc', cmd: q.cmd, asked: body };
    if (looksLikeShell(body)) return { kind: 'pc', cmd: body, forced: true };
    // aage aam raste par bhejo (kholo / sawaal / saaf jawab) - list kabhi nahi
  }
  if (GREET_RE.test(body)) return { kind: 'reply', text: 'Salam! Main Zama PC hun. Kya karna hai? PC ki haalat poochho ("disk kitni bachi hai", "kaunsa process chalu hai"), ya seedha command "/df -h" likho.' };
  if (THANKS_RE.test(body)) return { kind: 'reply', text: 'Theek hai. Kuch aur chahiye to batao.' };
  // Roman Hindi sawaal pehle - warna "python ka version" jaisa sawaal shell command ban jata hai
  for (const q of QMAP) if (q.re.test(body)) return { kind: 'pc', cmd: q.cmd, asked: body };
  if (looksLikeShell(body)) return { kind: 'pc', cmd: body };
  // "chrome kholo" / "open firefox" / "band karo chrome"
  const kh = body.match(/^(?:kholo|khol do|open|chalao|chala do|start)\s+(.+)$/i) || body.match(/^(.+?)\s+(?:kholo|khol do|open karo|chalao)$/i);
  if (kh) {
    const word = kh[1].trim();
    if (/^[a-zA-Z0-9._-]+$/.test(word)) {   // sirf ek app ka naam - "ye script chalao" jaisa jumla nahi
      const ALIAS = { chrome: 'google-chrome', browser: 'google-chrome', terminal: 'xfce4-terminal',
                      files: 'xfce4-terminal', notepad: 'wine /workspace/wine-apps/notepadpp/notepad++.exe' };
      const app = ALIAS[word.toLowerCase()] || word;
      return { kind: 'pc', cmd: 'DISPLAY=:11 ' + app + ' >/dev/null 2>&1 &', asked: body };
    }
  }
  const band = body.match(/^(?:band karo|band|kill)\s+(.+)$/i);
  if (band) {
    const word = band[1].trim();
    if (/^[a-zA-Z0-9._-]+$/.test(word)) {
      const ALIAS = { chrome: 'google-chrome', browser: 'google-chrome', terminal: 'xfce4-terminal' };
      const app = ALIAS[word.toLowerCase()] || word;
      return { kind: 'pc', cmd: 'pkill -f ' + app + ' 2>/dev/null; echo band', asked: body };
    }
  }
  let act = null;
  for (const r of RULES) if (r.re.test(raw)) { act = r.act; break; }
  if (act) {
    const work = findWork(raw);
    if (!work && (act === 'status' || act === 'deploy')) {
      return { kind: 'reply', text: act === 'status'
        ? 'Kis kaam ka status? Naam likho - jaise "game ka status", "library ka status". Ya PC ki haalat poochho: "disk kitni bachi hai".'
        : 'Kaunsa kaam deploy karna hai? Naam likho.' };
    }
    return { kind: 'intent', act, text: raw, work };
  }
  // aakhri rasta: model se jawab (server ka askModel). Model na chale to wahi ek line.
  return { kind: 'chat', text: body };
}

// raw output ko Roman Hindi ek-do line me - UI ise upar dikhata hai, raw neeche fold me
function summarize(cmd, out) {
  const t = String(cmd || '').trim();
  const o = String(out || '');
  const lines = o.split('\n').filter(l => l.trim());
  if (!lines.length) return '';
  const err = lines.find(l => /command not found|No such file or directory|Permission denied|is not installed/i.test(l));
  if (err) return 'Ye command PC par nahi chali: ' + String(cmd).slice(0, 60) + ' - ' + err.replace(/^bash: (line [0-9]+: )?/, '').replace(/^\/bin\/sh: [0-9]+: /, '').trim();
  if (/^(ps|top)\b/.test(t)) {
    const rows = lines.slice(1).map(l => l.trim().split(/\s+/)).filter(p => p.length >= 4);
    if (!rows.length) return '';
    const names = [];
    rows.forEach(r => { const n = r[r.length - 1]; if (names.indexOf(n) < 0) names.push(n); });
    const top = rows[0];
    return rows.length + ' process chal rahe hain: ' + names.slice(0, 8).join(', ') + (names.length > 8 ? ' aur bhi' : '') + '. Sabse zyada CPU: ' + top[top.length - 1] + ' (' + top[1] + '%).';
  }
  if (/^df\b/.test(t)) {
    const p = lines.find(l => /\d+%/.test(l));
    if (!p) return '';
    const f = p.trim().split(/\s+/);
    const i = f.findIndex(x => /^\d+%$/.test(x));
    if (i < 3) return '';
    return 'Disk ' + f[i] + ' bhara hai - ' + f[i - 2] + ' use hua, ' + f[i - 1] + ' khaali (total ' + f[i - 3] + ').';
  }
  if (/^free\b/.test(t)) {
    const p = lines.find(l => /^Mem:/.test(l.trim()));
    if (!p) return '';
    const f = p.trim().split(/\s+/);
    return 'RAM: total ' + f[1] + ', use ' + f[2] + ', khaali ' + (f.length >= 7 ? f[6] : f[3]) + '.';
  }
  if (/^(ss|netstat)\b/.test(t)) {
    const n = Math.max(0, lines.length - 1);
    return n ? n + ' port khule hain (poori list neeche).' : 'Koi port khula nahi mila.';
  }
  if (/^uptime\b/.test(t)) return 'PC chalu hai: ' + lines[0].replace(/\s+/g, ' ').trim();
  if (/^(whoami|hostname)\b/.test(t)) return 'User: ' + lines[0].trim();
  if (/dpkg-query/.test(t)) return 'PC me ' + (lines[0].trim() || '?') + ' packages install hain.';
  if (/^date\b/.test(t)) return 'Abhi: ' + lines[0].trim();
  if (/^ls\b/.test(t)) {
    const names = lines.filter(l => !/^total /.test(l)).map(l => l.trim().split(/\s+/).slice(-1)[0]).filter(n => n && n !== '.' && n !== '..');
    return names.length + ' cheezein hain: ' + names.slice(0, 10).join(', ') + (names.length > 10 ? ' ...' : '') + '.';
  }
  if (/^ping\b/.test(t)) {
    const ok = /0% packet loss|1 received|2 received|3 received/.test(o);
    return ok ? 'Internet chal raha hai (ping chala).' : 'Internet nahi chal raha (ping fail).';
  }
  if (/^uname\b/.test(t)) return 'System: ' + lines[0].trim();
  if (/^hostname\b/.test(t)) return 'Computer ka naam: ' + lines[0].trim();
  if (/--version|-version/.test(t)) return lines[0].trim();
  if (/^who\b/.test(t)) return lines.length ? lines.length + ' user logged in: ' + lines.map(l => l.split(/\s+/)[0]).join(', ') : 'Koi logged in nahi.';
  if (/^du\b/.test(t)) return 'Sabse badi cheezein (top 10) neeche detail me.';
  if (/^systemctl\b/.test(t)) return (lines.length - 1) + ' services chal rahi hain (detail neeche).';
  if (/^docker\b/.test(t)) return lines.length > 1 ? 'Docker me ' + (lines.length - 1) + ' container dikh rahe hain.' : 'Docker me koi container nahi chal raha.';
  return '';
}

async function run(intent) {
  if (intent.act === 'status') {
    if (!intent.work) return 'Kaunsa kaam? Naam likho - jaise "game ka status", "library ka status", "zama os ka status".';
    return await workStatus(intent.work);
  }
  if (intent.act === 'deploy') {
    if (!intent.work) return 'Kaunsa kaam deploy karna hai? Naam likho.';
    return await deploy(intent.work);
  }
  if (intent.act === 'allstatus') return await allStatus();
  if (intent.act === 'library') return await libraryCount();
  if (intent.act === 'video') {
    const w = intent.work && intent.work.yt ? intent.work : WORKS.find(x => x.yt);
    return await channelToday(w.yt);
  }
  return 'samajh nahi aaya';
}

module.exports = { route, run, summarize, WORKS };
