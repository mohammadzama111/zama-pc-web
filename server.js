'use strict';
// zama-pc-web - website se apne PC ko chat se chalao.
// Koi database nahi: queue memory me, history PC ke audit log se wapas aati hai.
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const intents = require('./intents');
const commands = require('./commands');
const builder = require('./builder');

/* ---- text model -----------------------------------------------------------
   Jo baat kisi pattern me nahi aati (aur jo "/" se shuru ho par command na ho) wo
   yahan aati hai. Model na mile to sirf ek line jati hai - command list kabhi nahi.
   Key env se: GEMINI_API_KEY ya OPENROUTER_API_KEY. Dono na hon to bina key wala
   endpoint try hota hai. */
const PC_SYS = 'Tum "Zama PC" ho - Mohd ke apne Ubuntu PC ka assistant, jo website se chat karta hai. '
  + 'Tum ek app ke andar ho jo PC par asli command chala sakta hai (files dekhna, folder banana, chhote kaam). '
  + 'Is liye kabhi mat kaho ki tum kuch nahi kar sakte, ya "command chalana mere bahar hai" - ye jhooth hai. '
  + 'Jo app kar sakta hai wo app khud karta hai; tumhara kaam jawab dena hai. '
  + 'Jo is app ka kaam nahi hai (jaise poora naya ludo game banana), us par SIRF EK LINE likho: '
  + '"Ye main abhi nahi kar sakta, kyunki ___" - wajah asli ho (jaise "poora ludo game banana is app ka kaam nahi"). '
  + 'Jhooth mat bolo: na apni kamzori badhao, na apni taqat. '
  + 'Koi command, koi step, koi numbered list, koi "sudo"/"apt"/"pip", koi "Enjoy" - kabhi mat likho. '
  + 'Jawab 1-2 line, Roman Hindi me, seedha.';

async function askModel(text) {
  const t = String(text || '').slice(0, 800);
  const withT = (p, ms) => {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), ms || 14000);
    return p(ac.signal).finally(() => clearTimeout(timer));
  };
  try {
    if (process.env.GEMINI_API_KEY) {
      const out = await withT(async (signal) => {
        const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=' + process.env.GEMINI_API_KEY,
          { method: 'POST', headers: { 'content-type': 'application/json' }, signal,
            body: JSON.stringify({ systemInstruction: { parts: [{ text: PC_SYS }] }, contents: [{ role: 'user', parts: [{ text: t }] }], generationConfig: { temperature: 0.4, maxOutputTokens: 220 } }) });
        if (!r.ok) throw new Error('gemini ' + r.status);
        const j = await r.json();
        const p = (((j.candidates || [])[0] || {}).content || {}).parts;
        return (p && p[0] && p[0].text) ? p[0].text.trim() : '';
      });
      if (out) return out;
    }
  } catch (e) {}
  try {
    if (process.env.OPENROUTER_API_KEY) {
      const out = await withT(async (signal) => {
        const r = await fetch('https://openrouter.ai/api/v1/chat/completions', { method: 'POST', signal,
          headers: { 'content-type': 'application/json', authorization: 'Bearer ' + process.env.OPENROUTER_API_KEY },
          body: JSON.stringify({ model: 'google/gemini-2.0-flash-exp:free', max_tokens: 220,
            messages: [{ role: 'system', content: PC_SYS }, { role: 'user', content: t }] }) });
        if (!r.ok) throw new Error('or ' + r.status);
        const j = await r.json();
        return ((((j.choices || [])[0] || {}).message) || {}).content || '';
      });
      if (out) return String(out).trim();
    }
  } catch (e) {}
  try {
    const out = await withT(async (signal) => {
      const r = await fetch('https://text.pollinations.ai/' + encodeURIComponent(PC_SYS + '\n\nUser: ' + t), { signal });
      if (!r.ok) throw new Error('pollinations ' + r.status);
      return (await r.text()).trim();
    }, 20000);
    if (out && out.length < 700) return out;
  } catch (e) {}
  return '';
}

const PORT = process.env.PORT || 8080;
function readDbUrl() {
  const env = (process.env.DATABASE_URL || '').trim();
  if (env) return env;
  for (const f of ['/etc/secrets/DATABASE_URL', './DATABASE_URL']) {
    try { const t = fs.readFileSync(f, 'utf8').trim(); if (t) return t; } catch (e) {}
  }
  return '';
}
const DATABASE_URL = readDbUrl();
let pool = null;
try {
  if (DATABASE_URL) { const { Pool } = require('pg'); pool = new Pool({ connectionString: DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 3 }); }
} catch (e) { console.error('pg load fail', e.message); }
const SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const DEVICE_TOKEN = (process.env.DEVICE_TOKEN || '').trim() || crypto.randomBytes(24).toString('hex');
const SESSION_DAYS = 30;
const OUT_CAP = 8192;
const MAX_JOBS = 300;
const POLLER_ALIVE_MS = 45000;

// password DB me (scrypt hash). DB na ho to memory me (sirf local test).
let memHash = '';

const jobs = new Map();      // id -> job
const order = [];            // ids, purane pehle
let waiters = [];            // long-poll resolvers
let lastSeen = 0;
let lastPoll = 0;   // sirf command poller ka waqt - display agent ise nahi badalta
const loginTries = new Map();

// --- display (screen stream) ---
const disp = { on: false, w: 0, h: 0, seq: 0, jpeg: '', at: 0 };
let frameWaiters = [];
const sseClients = new Set();  // display stream (SSE) - phone ko frames push hote hain, poll nahi
let inputQueue = [];
let inputWaiters = [];
const DISP_ALIVE_MS = 12000;
let sysInfo = null;   // PC ke asli numbers (pc-cloud.py bhejta hai)

function pushFrame(f) {
  disp.jpeg = f.jpeg; disp.w = f.w; disp.h = f.h; disp.seq = f.seq; disp.at = now(); disp.on = true;
  const list = frameWaiters; frameWaiters = [];
  for (const w of list) { try { w(); } catch (e) {} }
  if (sseClients.size) {
    const msg = 'data: ' + JSON.stringify({ seq: disp.seq, w: disp.w, h: disp.h, jpeg: disp.jpeg }) + '\n\n';
    for (const c of sseClients) { try { c.write(msg); } catch (e) { sseClients.delete(c); } }
  }
}
function takeInput() {
  if (!inputQueue.length) return null;
  const out = inputQueue; inputQueue = [];
  return out;
}

function now() { return Date.now(); }
function id8() { return crypto.randomBytes(9).toString('hex'); }
function hashPass(pass) {
  const salt = crypto.randomBytes(16).toString('hex');
  const h = crypto.scryptSync(String(pass), salt, 64).toString('hex');
  return salt + ':' + h;
}
function verifyPass(pass, stored) {
  if (!stored || stored.indexOf(':') < 0) return false;
  const [salt, h] = stored.split(':');
  const got = crypto.scryptSync(String(pass), salt, 64).toString('hex');
  return eq(got, h);
}
async function getHash() {
  if (!pool) return memHash;
  const r = await pool.query('SELECT pass FROM auth WHERE id = 1');
  return r.rows.length ? r.rows[0].pass : '';
}
async function setHash(v) {
  if (!pool) { memHash = v; return; }
  await pool.query('INSERT INTO auth (id, pass, updated_at) VALUES (1, $1, $2) ON CONFLICT (id) DO UPDATE SET pass = $1, updated_at = $2', [v, Date.now()]);
}
async function ensureSchema() {
  if (!pool) return;
  await pool.query('CREATE TABLE IF NOT EXISTS auth (id INT PRIMARY KEY, pass TEXT NOT NULL, updated_at BIGINT NOT NULL)');
  await pool.query('CREATE TABLE IF NOT EXISTS audit (id BIGSERIAL PRIMARY KEY, ts BIGINT NOT NULL, cmd TEXT, code INT, ms INT, output TEXT)');
}
function looksExternal(cmd) {
  const scan = /\b(nmap|nikto|sqlmap|hydra|gobuster|whatweb|masscan|tcpdump)\b/i;
  if (!scan.test(cmd)) return false;
  const ip = cmd.match(/\b(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})\b/g) || [];
  const isPublic = (a) => {
    const p = a.split('.').map(Number);
    if (p[0] === 10 || p[0] === 127) return false;
    if (p[0] === 192 && p[1] === 168) return false;
    if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return false;
    if (p[0] === 169 && p[1] === 254) return false;
    return true;
  };
  return ip.some(isPublic);
}
function eq(a, b) {
  const A = Buffer.from(String(a)), B = Buffer.from(String(b));
  return A.length === B.length && crypto.timingSafeEqual(A, B);
}
function sign(exp) { return exp + '.' + crypto.createHmac('sha256', SECRET).update(String(exp)).digest('base64url'); }
function checkSession(v) {
  if (!v) return false;
  const i = v.indexOf('.');
  if (i < 0) return false;
  const exp = Number(v.slice(0, i));
  if (!Number.isFinite(exp) || exp < now()) return false;
  return eq(v, sign(exp));
}
function cookies(req) {
  const out = {};
  const raw = req.headers.cookie || '';
  raw.split(';').forEach(p => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}
function send(res, code, obj, headers) {
  const body = Buffer.from(JSON.stringify(obj));
  res.writeHead(code, Object.assign({
    'content-type': 'application/json; charset=utf-8',
    'content-length': body.length,
    'cache-control': 'no-store'
  }, headers || {}));
  res.end(body);
}
function body(req, limit) {
  return new Promise((resolve, reject) => {
    let n = 0; const chunks = [];
    req.on('data', c => {
      n += c.length;
      if (n > (limit || 64 * 1024)) { reject(new Error('too big')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}
function bearer(req) {
  const h = req.headers.authorization || '';
  if (!h.startsWith('Bearer ')) return '';
  return h.slice(7).trim();
}
function isDevice(req) { return eq(bearer(req), DEVICE_TOKEN); }
function isUser(req) { return checkSession(cookies(req).zama); }

function addJob(job) {
  if (jobs.has(job.id)) return jobs.get(job.id);
  jobs.set(job.id, job);
  order.push(job.id);
  while (order.length > MAX_JOBS) {
    const old = order.shift();
    jobs.delete(old);
  }
  return job;
}
function publicJob(j) {
  return {
    id: j.id, cmd: j.cmd, status: j.status, output: j.output || '',
    code: j.code === undefined ? null : j.code, ms: j.ms || 0,
    created: j.created, finished: j.finished || 0, summary: j.summary || ''
  };
}
function sinceJobs(t) {
  return order.map(i => jobs.get(i)).filter(j => j && j.created > t).map(publicJob);
}
function takeNext() {
  for (const i of order) {
    const j = jobs.get(i);
    if (j && j.status === 'queued') {
      j.status = 'running'; j.started = now();
      if (j.run) j.pcCmd = j.run;
      return j;
    }
  }
  return null;
}
function wakeWaiters() {
  const list = waiters; waiters = [];
  for (const w of list) {
    const j = takeNext();
    if (j) w(j);
    else waiters.push(w);
  }
}

const PUBLIC = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.apk': 'application/vnd.android.package-archive' };


const SSE_SNIPPET = `<script>
(function(){
  if (!window.EventSource) return;
  try { if (sessionStorage.getItem('sseFallback') === '1') return; } catch (e) {}
  var origFetch = window.fetch, es = null, fails = 0, started = false;
  function el(id){ return document.getElementById(id); }
  function paint(d){
    var im = el('dispImg'); if (!im || !d || !d.jpeg) return;
    im.src = 'data:image/jpeg;base64,' + d.jpeg;
    im.classList.remove('hide');
    var ov = el('dispOverlay'); if (ov) ov.classList.add('hide');
    var st = el('dispState'); if (st && d.w && d.h) st.textContent = d.w + '\u00d7' + d.h;
    var dot = el('dispDot'); if (dot) dot.className = 'dot on';
  }
  window.fetch = function(u){
    if (String(u).indexOf('/api/display/frame') === 0) return new Promise(function(){});
    return origFetch.apply(this, arguments);
  };
  function restore(){
    try { if (es) es.close(); } catch (e) {}
    es = null; window.fetch = origFetch;
    try { sessionStorage.setItem('sseFallback', '1'); } catch (e) {}
    try { location.reload(); } catch (e) {}
  }
  function start(){
    if (started) return; started = true;
    try { es = new EventSource('/api/display/stream'); } catch (e) { restore(); return; }
    var n = 0, t0 = Date.now();
    es.onmessage = function(ev){
      try {
        var d = JSON.parse(ev.data); paint(d); n++;
        var dt = (Date.now() - t0) / 1000;
        if (dt >= 2) { var f = el('dispFps'); if (f) f.textContent = 'fps: ' + (n / dt).toFixed(1); n = 0; t0 = Date.now(); }
      } catch (e) {}
    };
    es.onerror = function(){ fails++; if (fails >= 3) restore(); };
  }
  function maybe(){ if (el('dispImg') && !es) start(); }
  setInterval(maybe, 800); maybe();
})();
</script>`;

function serveStatic(req, res, urlPath) {
  const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const file = path.join(PUBLIC, rel);
  if (!file.startsWith(PUBLIC)) { send(res, 403, { error: 'no' }); return; }
  fs.readFile(file, (err, buf) => {
    if (err) { send(res, 404, { error: 'not found' }); return; }
    if (rel === 'index.html' && buf.indexOf('dispImg') !== -1 && buf.indexOf('EventSource') === -1) {
      // display stream (SSE) inject: poll ki jagah push - fps 3 se 10+ tak
      const html = buf.toString('utf8').replace('</body>', SSE_SNIPPET + '</body>');
      buf = Buffer.from(html);
    }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'content-length': buf.length, 'cache-control': 'no-cache' });
    res.end(buf);
  });
}

let builderHandle = null;

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const p = u.pathname;
  try {
    if (p === '/api/health') { return send(res, 200, { ok: true, up: Math.round(process.uptime()) }); }

    // Zama Apps wrapper APK ka version (app khud check karti hai)
    if (p === '/api/version') {
      return send(res, 200, { app: 'zama-apps', versionCode: 2, versionName: '1.1', apk: '/zama-apps.apk', notes: 'Per-app link + in-app update check' });
    }

    // ---- Zama Builder (apni app banao) ----
    if (!builderHandle) builderHandle = builder.make({ send, body, isUser });
    if ((await builderHandle(req, res, p, u)) !== false) return;

    if (p === '/api/setup' && req.method === 'POST') {
      // Setup hamesha band, jab tak Render env me ALLOW_SETUP=1 na ho.
      // Password set hone ke baad DB reset ho jaye to bhi route dobara na khule.
      if (process.env.ALLOW_SETUP !== '1') return send(res, 403, { error: 'setup band hai' });
      // DB na juda ho to password set karne mat do - warna password memory me chala jayega
      // aur agle deploy par gum ho jayega (yahi ek baar hua hai).
      if (!pool) return send(res, 503, { error: 'database se connection nahi - password abhi set nahi hoga. Data safe hai, thodi der baad try karo.' });
      let cur = '';
      try { cur = await getHash(); }
      catch (e) { return send(res, 503, { error: 'database se connection nahi - password abhi set nahi hoga. (' + String(e.message || e).slice(0, 60) + ')' }); }
      if (cur) return send(res, 409, { error: 'password pehle se set hai' });
      const b = await body(req);
      const pass = String(b.pass || '');
      if (pass.length < 6) return send(res, 400, { error: 'kam se kam 6 character' });
      await setHash(hashPass(pass));
      const exp = now() + SESSION_DAYS * 86400000;
      return send(res, 200, { ok: true }, { 'set-cookie': 'zama=' + encodeURIComponent(sign(exp)) + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + (SESSION_DAYS * 86400) + '; Secure' });
    }

    if (p === '/api/change' && req.method === 'POST') {
      if (!isUser(req)) return send(res, 401, { error: 'login karo' });
      const b = await body(req);
      const cur = await getHash();
      if (!verifyPass(String(b.old || ''), cur)) return send(res, 403, { error: 'purana password galat' });
      const np = String(b.new || '');
      if (np.length < 6) return send(res, 400, { error: 'kam se kam 6 character' });
      await setHash(hashPass(np));
      return send(res, 200, { ok: true });
    }

    if (p === '/api/login' && req.method === 'POST') {
      const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
      const t = loginTries.get(ip) || { n: 0, ts: now() };
      if (now() - t.ts > 60000) { t.n = 0; t.ts = now(); }
      t.n++; loginTries.set(ip, t);
      if (t.n > 8) return send(res, 429, { error: 'bahut zyada koshish, 1 minute baad' });
      const b = await body(req);
      const cur = await getHash();
      if (!cur) return send(res, 409, { error: 'pehle password banao' });
      if (!verifyPass(String(b.pass || ''), cur)) return send(res, 401, { error: 'galat password' });
      const exp = now() + SESSION_DAYS * 86400000;
      return send(res, 200, { ok: true }, { 'set-cookie': 'zama=' + encodeURIComponent(sign(exp)) + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + (SESSION_DAYS * 86400) + '; Secure' });
    }

    if (p === '/api/logout' && req.method === 'POST') {
      return send(res, 200, { ok: true }, { 'set-cookie': 'zama=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Secure' });
    }

    // ---- sys stats (PC device bhejta hai, site dikhati hai) ----
    if (p === '/api/sys' && req.method === 'POST') {
      if (!isDevice(req)) return send(res, 401, { error: 'device token galat' });
      lastSeen = now(); lastPoll = now();
      const b = await body(req, 64 * 1024);
      sysInfo = { at: now(), kernel: String(b.kernel || ''), cores: Number(b.cores || 0),
        load: Number(b.load || 0), cpu: Number(b.cpu || 0),
        ramTotal: Number(b.ramTotal || 0), ramUsed: Number(b.ramUsed || 0),
        diskTotal: Number(b.diskTotal || 0), diskUsed: Number(b.diskUsed || 0),
        uptime: Number(b.uptime || 0), sw: (b.sw && typeof b.sw === 'object') ? b.sw : null };
      return send(res, 200, { ok: true });
    }

    if (p === '/api/state' && req.method === 'GET') {
      const authed = isUser(req);
      const needsSetup = !(await getHash());
      return send(res, 200, {
        authed,
        needsSetup,
        pc: !!(lastPoll && (now() - lastPoll) < POLLER_ALIVE_MS),
        display: !!(disp.on && (now() - disp.at) < DISP_ALIVE_MS),
        // "online" ka matlab: poller bhi zinda aur display agent bhi frame bhej raha ho.
        // Sirf poller zinda hone par "PC online" dikhana Mohd ko dhoka deta tha.
        online: !!(lastSeen && (now() - lastSeen) < POLLER_ALIVE_MS) && !!(disp.on && (now() - disp.at) < DISP_ALIVE_MS),
        lastSeen,
        db: !!pool,
        sys: authed ? (sysInfo && (now() - sysInfo.at) < 30000 ? sysInfo : null) : null,
        jobs: authed ? sinceJobs(Number(u.searchParams.get('since') || 0)) : []
      });
    }

    // ---- display: PC side ----
    if (p === '/api/display/frame' && req.method === 'POST') {
      if (!isDevice(req)) return send(res, 401, { error: 'device token galat' });
      lastSeen = now();
      const b = await body(req, 2 * 1024 * 1024);
      if (!b.jpeg) return send(res, 400, { error: 'jpeg chahiye' });
      pushFrame({ jpeg: String(b.jpeg), w: Number(b.w || 0), h: Number(b.h || 0), seq: Number(b.seq || disp.seq + 1) });
      return send(res, 200, { ok: true, seq: disp.seq });
    }
    if (p === '/api/display/input' && req.method === 'GET') {
      if (!isDevice(req)) return send(res, 401, { error: 'device token galat' });
      lastSeen = now();
      // display agent hi input poll karta hai - isliye ye poll display ko zinda maanta hai
      // (warna hash-skip ki wajah se static screen par frame stale ho jata tha)
      if (disp.on) disp.at = now();
      const q = takeInput();
      if (q) return send(res, 200, { events: q });
      const wait = Math.min(Number(u.searchParams.get('wait') || 15), 25) * 1000;
      let done = false;
      const finish = (ev) => { if (done) return; done = true; clearTimeout(timer); inputWaiters = inputWaiters.filter(x => x !== finish); send(res, 200, { events: ev }); };
      const timer = setTimeout(() => finish([]), wait);
      inputWaiters.push(finish);
      req.on('close', () => { if (!done) { done = true; clearTimeout(timer); inputWaiters = inputWaiters.filter(x => x !== finish); } });
      return;
    }
    if (p === '/api/display/off' && req.method === 'POST') {
      if (!isDevice(req)) return send(res, 401, { error: 'device token galat' });
      disp.on = false; disp.jpeg = '';
      return send(res, 200, { ok: true });
    }

    // ---- display: browser side ----
    if (p === '/api/display' && req.method === 'GET') {
      if (!isUser(req)) return send(res, 401, { error: 'login karo' });
      return send(res, 200, {
        on: !!(disp.on && (now() - disp.at) < DISP_ALIVE_MS),
        w: disp.w, h: disp.h, seq: disp.seq, at: disp.at
      });
    }
    if (p === '/api/display/stream' && req.method === 'GET') {
      if (!isUser(req)) return send(res, 401, { error: 'login karo' });
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no'
      });
      res.write(': hi\n\n');
      sseClients.add(res);
      if (disp.seq && (now() - disp.at) < DISP_ALIVE_MS) {
        try { res.write('data: ' + JSON.stringify({ seq: disp.seq, w: disp.w, h: disp.h, jpeg: disp.jpeg }) + '\n\n'); } catch (e) {}
      }
      const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch (e) {} }, 15000);
      req.on('close', () => { clearInterval(ping); sseClients.delete(res); });
      return;
    }
    if (p === '/api/display/frame' && req.method === 'GET') {
      if (!isUser(req)) return send(res, 401, { error: 'login karo' });
      const since = Number(u.searchParams.get('since') || 0);
      const alive = () => disp.on && (now() - disp.at) < DISP_ALIVE_MS;
      if (disp.seq > since && alive()) return send(res, 200, { seq: disp.seq, w: disp.w, h: disp.h, jpeg: disp.jpeg });
      if (!alive()) return send(res, 204, {});
      const wait = Math.min(Number(u.searchParams.get('wait') || 10), 20) * 1000;
      let done = false;
      const finish = () => {
        if (done) return; done = true; clearTimeout(timer);
        frameWaiters = frameWaiters.filter(x => x !== finish);
        if (disp.seq > since && alive()) send(res, 200, { seq: disp.seq, w: disp.w, h: disp.h, jpeg: disp.jpeg });
        else send(res, 204, {});
      };
      const timer = setTimeout(finish, wait);
      frameWaiters.push(finish);
      req.on('close', () => { if (!done) { done = true; clearTimeout(timer); frameWaiters = frameWaiters.filter(x => x !== finish); } });
      return;
    }
    if (p === '/api/display/input' && req.method === 'POST') {
      if (!isUser(req)) return send(res, 401, { error: 'login karo' });
      const b = await body(req);
      const ev = { t: String(b.t || ''), x: Number(b.x || 0), y: Number(b.y || 0), b: Number(b.b || 1),
        k: String(b.k || ''), s: String(b.s || ''), dy: Number(b.dy || 0) };
      if (!['move', 'click', 'down', 'up', 'scroll', 'key', 'text'].includes(ev.t)) return send(res, 400, { error: 'event galat' });
      inputQueue.push(ev);
      if (inputQueue.length > 200) inputQueue = inputQueue.slice(-200);
      const w = inputWaiters; inputWaiters = [];
      for (const f of w) { try { f(takeInput()); } catch (e) {} }
      return send(res, 200, { ok: true });
    }

    if (p === '/api/commands' && req.method === 'GET') {
      if (!isUser(req)) return send(res, 401, { error: 'login karo' });
      return send(res, 200, { commands: commands.CATALOG });
    }

    if (p === '/api/run' && req.method === 'POST') {
      if (!isUser(req)) return send(res, 401, { error: 'login karo' });
      const b = await body(req);
      const c = commands.byId(String(b.id || ''));
      if (!c) return send(res, 404, { error: 'command nahi mila' });
      if (c.kind === 'pc') {
        const job = addJob({ id: id8(), cmd: c.phrase, status: 'queued', created: now(), output: '' });
        job.run = c.pc;
        wakeWaiters();
        return send(res, 200, { id: job.id, job: publicJob(job) });
      }
      const job = addJob({ id: id8(), cmd: c.phrase, status: 'running', created: now(), output: '' });
      intents.run({ kind: 'intent', act: c.act, text: c.phrase, work: c.work ? intents.WORKS.find(w => w.id === c.work) : intents.WORKS.find(w => w.id === 'ahkam') })
        .then(txt => { job.output = String(txt).slice(0, OUT_CAP); job.code = 0; job.status = 'done'; job.finished = now(); })
        .catch(e => { job.output = 'intent fail: ' + String(e && e.message || e); job.code = 1; job.status = 'done'; job.finished = now(); });
      return send(res, 200, { id: job.id, job: publicJob(job) });
    }

    if (p === '/api/device' && req.method === 'GET') {
      if (!isUser(req)) return send(res, 401, { error: 'login karo' });
      return send(res, 200, { deviceToken: DEVICE_TOKEN });
    }

    if (p === '/api/say' && req.method === 'POST') {
      if (!isUser(req)) return send(res, 401, { error: 'login karo' });
      const b = await body(req);
      const text = String(b.text || '').trim();
      if (!text) return send(res, 400, { error: 'khaali command' });
      if (text.length > 2000) return send(res, 400, { error: 'command bahut lambi' });
      const r = intents.route(text);
      if (r && r.kind === 'intent') {
        const job = addJob({ id: id8(), cmd: text, status: 'running', created: now(), output: '' });
        intents.run(r).then(txt => {
          job.output = String(txt).slice(0, OUT_CAP); job.code = 0; job.status = 'done'; job.finished = now();
        }).catch(e => {
          job.output = 'intent fail: ' + String(e && e.message || e); job.code = 1; job.status = 'done'; job.finished = now();
        });
        return send(res, 200, { id: job.id, job: publicJob(job) });
      }
      if (r && r.kind === 'reply') {
        const job = addJob({ id: id8(), cmd: text, status: 'running', created: now(), output: '' });
        job.output = r.text; job.code = 0; job.status = 'done'; job.finished = now();
        return send(res, 200, { id: job.id, job: publicJob(job) });
      }
      if (r && r.kind === 'chat') {
        // Chat PC ke apne dimaag se hota hai (PC par model key hai). Site sirf relay hai.
        const pollerAlive = lastPoll && (now() - lastPoll) < POLLER_ALIVE_MS;
        const job = addJob({ id: id8(), cmd: r.text, status: 'queued', created: now(), output: '' });
        job.kind = 'chat';
        job.chatText = String(r.text || '').slice(0, 1500);
        if (!pollerAlive) {
          job.status = 'done'; job.code = 0; job.finished = now();
          job.output = 'PC abhi so raha hai, thodi der me try karo.';
          return send(res, 200, { id: job.id, job: publicJob(job) });
        }
        wakeWaiters();
        return send(res, 200, { id: job.id, job: publicJob(job) });
      }
      const cmd = r && r.kind === 'pc' ? r.cmd : text;
      const forced = !!(r && r.kind === 'pc' && r.forced);
      const pollerAlive = lastPoll && (now() - lastPoll) < POLLER_ALIVE_MS;
      if (!pollerAlive) return send(res, 409, { error: 'PC offline hai - PC par `python3 pc-cloud.py` chalu karo. Command queue me nahi daali.' });
      if (looksExternal(cmd)) return send(res, 403, { error: 'Ye command kisi doosre ke host/network par lagti hai. Sirf apne system par. (IP/host hata do)' });
      const job = addJob({ id: id8(), cmd: text, status: 'queued', created: now(), output: '' });
      job.run = cmd;
      job.forced = forced;
      wakeWaiters();
      return send(res, 200, { id: job.id, job: publicJob(job) });
    }

    // --- PC poller (device token) ---
    // --- doosri sites ke liye chat (Jarvis website) - key se bandha hua ---
    if (p === '/api/chat' && req.method === 'POST') {
      const key = String(req.headers['x-chat-key'] || '');
      if (!process.env.CHAT_KEY || key !== process.env.CHAT_KEY) {
        return send(res, 401, { error: 'chat key galat' });
      }
      const b = await body(req);
      const text = String(b.text || '').trim().slice(0, 1500);
      if (!text) return send(res, 400, { error: 'khaali message' });
      const alive = lastPoll && (now() - lastPoll) < POLLER_ALIVE_MS;
      if (!alive) {
        return send(res, 200, { ok: false, error: 'pc_sleeping', reply: 'PC abhi so raha hai, thodi der me try karo.' });
      }
      const job = addJob({ id: id8(), cmd: text, status: 'queued', created: now(), output: '' });
      job.kind = 'chat';
      job.chatText = text;
      wakeWaiters();
      const deadline = Date.now() + 22000;
      while (Date.now() < deadline) {
        if (job.status === 'done') {
          return send(res, 200, { ok: true, reply: String(job.output || '').slice(0, 4000) || 'Jawab nahi mila.' });
        }
        await new Promise(r => setTimeout(r, 300));
      }
      return send(res, 200, { ok: false, error: 'timeout', reply: 'Jawab thodi der me nahi aaya. Dobara bolo.' });
    }

    if (p === '/api/poll' && req.method === 'GET') {
      if (!isDevice(req)) return send(res, 401, { error: 'device token galat' });
      lastSeen = now();
      const j = takeNext();
      if (j) return send(res, 200, { job: { id: j.id, cmd: j.pcCmd || j.cmd, kind: j.kind || '', text: j.chatText || '' } });
      const wait = Math.min(Number(u.searchParams.get('wait') || 25), 30) * 1000;
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        waiters = waiters.filter(w => w !== onJob);
        send(res, 204, {});
      }, wait);
      const onJob = (job) => {
        if (done) return;
        done = true; clearTimeout(timer);
        lastSeen = now(); lastPoll = now();
        send(res, 200, { job: { id: job.id, cmd: job.pcCmd || job.cmd, kind: job.kind || '', text: job.chatText || '' } });
      };
      waiters.push(onJob);
      req.on('close', () => {
        if (done) return;
        done = true; clearTimeout(timer);
        waiters = waiters.filter(w => w !== onJob);
      });
      return;
    }

    if (p === '/api/result' && req.method === 'POST') {
      if (!isDevice(req)) return send(res, 401, { error: 'device token galat' });
      lastSeen = now();
      const b = await body(req, 512 * 1024);
      const j = jobs.get(String(b.id || ''));
      if (!j) return send(res, 404, { error: 'job nahi mila' });
      let out = String(b.output || '');
      if (out.length > OUT_CAP) out = out.slice(0, OUT_CAP) + '\n... (kaata gaya, ' + String(b.output).length + ' bytes)';
      j.output = out; j.code = (b.code === undefined || b.code === null) ? null : Number(b.code);
      j.ms = Number(b.ms || 0); j.status = 'done'; j.finished = now();
      try { j.summary = intents.summarize(j.run || j.cmd, out); } catch (e) { j.summary = ''; }
      if (pool) pool.query('INSERT INTO audit (ts, cmd, code, ms, output) VALUES ($1,$2,$3,$4,$5)', [j.finished, j.cmd, j.code, j.ms, out]).catch(() => {});
      return send(res, 200, { ok: true });
    }

    if (p === '/api/sync' && req.method === 'POST') {
      if (!isDevice(req)) return send(res, 401, { error: 'device token galat' });
      lastSeen = now();
      const b = await body(req, 512 * 1024);
      const items = Array.isArray(b.items) ? b.items.slice(-50) : [];
      let n = 0;
      for (const it of items) {
        if (!it || !it.id) continue;
        addJob({
          id: String(it.id), cmd: String(it.cmd || ''), status: 'done',
          created: Number(it.at || now()), output: String(it.output || '').slice(0, OUT_CAP),
          code: it.code === undefined || it.code === null ? null : Number(it.code),
          ms: Number(it.ms || 0), finished: Number(it.at || now())
        });
        n++;
      }
      return send(res, 200, { ok: true, added: n });
    }

    if (p.startsWith('/api/')) return send(res, 404, { error: 'no such api' });
    return serveStatic(req, res, p);
  } catch (e) {
    return send(res, 400, { error: String(e && e.message || e) });
  }
});

ensureSchema().then(() => builder.init(pool)).then(() => {
  server.listen(PORT, () => console.log('zama-pc-web on ' + PORT + (pool ? ' (postgres)' : ' (memory - no DATABASE_URL)')));
}).catch(e => { console.error('db setup fail:', e.message); process.exit(1); });
