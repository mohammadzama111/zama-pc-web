'use strict';
// Zama Builder - templates se apni app banao (server side).
// App ka data Postgres (Neon) me, app khud /a/<slug> par chalti hai.
const crypto = require('crypto');
const zlib = require('zlib');
const fs = require('fs');
const path = require('path');

const TEMPLATES = {
  social: { name: 'Instagram jaisa', icon: '📸', blurb: 'Feed, post, like, comment, profile', tabs: ['Feed', 'Profile'] },
  chat:   { name: 'Chat / Messenger', icon: '💬', blurb: '1-1 aur group chat, realtime', tabs: ['Chats'] },
  shop:   { name: 'Shop / Store', icon: '🛍️', blurb: 'Products, cart, order', tabs: ['Shop', 'Cart', 'Orders'] },
  notes:  { name: 'Notes / Todo', icon: '📝', blurb: 'Note, todo, check-off', tabs: ['Notes'] },
  video:  { name: 'Video app', icon: '🎬', blurb: 'Video list aur player', tabs: ['Videos'] },
  quiz:   { name: 'Quiz / Learning', icon: '🎯', blurb: 'Questions, score, leaderboard', tabs: ['Quiz', 'Score'] }
};

const MAX_ITEMS = 800;
const MAX_BODY = 32 * 1024;

let pool = null;
let mem = { apps: new Map(), items: [] }; // DB na ho to memory (sirf local test)

async function init(p) {
  pool = p || null;
  if (!pool) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS bapps (
    slug TEXT PRIMARY KEY, name TEXT NOT NULL, template TEXT NOT NULL,
    config JSONB NOT NULL DEFAULT '{}'::jsonb, created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL)`);
  await pool.query(`CREATE TABLE IF NOT EXISTS bitems (
    id TEXT PRIMARY KEY, app TEXT NOT NULL, coll TEXT NOT NULL,
    body JSONB NOT NULL DEFAULT '{}'::jsonb, created_at BIGINT NOT NULL, seq BIGSERIAL)`);
  await pool.query('CREATE INDEX IF NOT EXISTS bitems_app_idx ON bitems (app, coll, seq)');
}

function slugify(s) {
  const base = String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32);
  return base || 'app';
}
function nid() { return Date.now().toString(36) + crypto.randomBytes(4).toString('hex'); }

async function getApp(slug) {
  if (!pool) return mem.apps.get(slug) || null;
  const r = await pool.query('SELECT slug,name,template,config,created_at,updated_at FROM bapps WHERE slug=$1', [slug]);
  return r.rows[0] || null;
}
async function listApps() {
  if (!pool) return Array.from(mem.apps.values());
  const r = await pool.query('SELECT slug,name,template,config,created_at,updated_at FROM bapps ORDER BY created_at DESC');
  return r.rows;
}
async function createApp(cfg) {
  const now = Date.now();
  let slug = slugify(cfg.name);
  let i = 1;
  while (await getApp(slug)) { slug = slugify(cfg.name) + '-' + (++i); }
  const app = { slug, name: String(cfg.name).slice(0, 40), template: cfg.template, config: cfg, created_at: now, updated_at: now };
  if (!pool) { mem.apps.set(slug, app); return app; }
  await pool.query('INSERT INTO bapps (slug,name,template,config,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6)',
    [slug, app.name, app.template, cfg, now, now]);
  return app;
}
async function updateApp(slug, cfg) {
  const now = Date.now();
  if (!pool) { const a = mem.apps.get(slug); if (a) a.config = cfg; return a; }
  const r = await pool.query('UPDATE bapps SET name=$2, config=$3, updated_at=$4 WHERE slug=$1 RETURNING slug,name,template,config',
    [slug, String(cfg.name || slug).slice(0, 40), cfg, now]);
  return r.rows[0] || null;
}
async function deleteApp(slug) {
  if (!pool) { mem.apps.delete(slug); mem.items = mem.items.filter(x => x.app !== slug); return; }
  await pool.query('DELETE FROM bitems WHERE app=$1', [slug]);
  await pool.query('DELETE FROM bapps WHERE slug=$1', [slug]);
}
async function listItems(app, coll, sinceSeq) {
  if (!pool) return mem.items.filter(x => x.app === app && x.coll === coll).map(x => ({ id: x.id, body: x.body, created_at: x.created_at, seq: x.seq }));
  const r = await pool.query('SELECT id,body,created_at,seq FROM bitems WHERE app=$1 AND coll=$2 AND seq>$3 ORDER BY seq ASC LIMIT 300',
    [app, coll, Number(sinceSeq) || 0]);
  return r.rows;
}
async function addItem(app, coll, bodyObj) {
  const now = Date.now();
  const id = nid();
  if (!pool) { mem.items.push({ id, app, coll, body: bodyObj, created_at: now, seq: mem.items.length + 1 }); return { id, created_at: now }; }
  const c = await pool.query('SELECT count(*)::int AS n FROM bitems WHERE app=$1', [app]);
  if (c.rows[0].n >= MAX_ITEMS) throw new Error('app bhar gayi (limit ' + MAX_ITEMS + ')');
  const r = await pool.query('INSERT INTO bitems (id,app,coll,body,created_at) VALUES ($1,$2,$3,$4,$5) RETURNING seq', [id, app, coll, bodyObj, now]);
  return { id, created_at: now, seq: r.rows[0].seq };
}
async function patchItem(app, id, patch) {
  if (!pool) {
    const it = mem.items.find(x => x.id === id && x.app === app);
    if (!it) return null;
    it.body = Object.assign({}, it.body, patch);
    return it.body;
  }
  const r = await pool.query('UPDATE bitems SET body = body || $3::jsonb WHERE id=$1 AND app=$2 RETURNING body', [id, app, patch]);
  return r.rows[0] ? r.rows[0].body : null;
}
async function delItem(app, id) {
  if (!pool) { mem.items = mem.items.filter(x => !(x.id === id && x.app === app)); return; }
  await pool.query('DELETE FROM bitems WHERE id=$1 AND app=$2', [id, app]);
}

// ---- generated app page ----
function appPage(app) {
  const c = app.config || {};
  const accent = /^#[0-9a-f]{3,8}$/i.test(String(c.accent || '')) ? c.accent : '#4f7cff';
  const cfg = JSON.stringify({ slug: app.slug, name: app.name, template: app.template, accent, tagline: c.tagline || '', icon: c.icon || (TEMPLATES[app.template] || {}).icon || '📱', dark: c.dark !== false }).replace(/</g, '\\u003c');
  const title = String(app.name).replace(/[<>&"]/g, '');
  return `<!doctype html><html lang="en" data-theme="dark"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover,maximum-scale=1">
<meta name="theme-color" content="${accent}"><meta name="apple-mobile-web-app-capable" content="yes">
<title>${title}</title>
<link rel="manifest" href="/a/${app.slug}/manifest.webmanifest">
<link rel="icon" href="/a/${app.slug}/icon.svg" type="image/svg+xml">
<style>:root{--accent:${accent}}</style>
<link rel="stylesheet" href="/apps/app.css">
</head><body>
<div id="root"><div class="boot"><div class="boot-dot"></div></div></div>
<script>window.APP=${cfg}</script>
<script src="/apps/tpl.js"></script>
<script src="/apps/tpl2.js"></script>
<script src="/apps/app.js"></script>
</body></html>`;
}
function appIcon(app) {
  const c = app.config || {};
  const accent = /^#[0-9a-f]{3,8}$/i.test(String(c.accent || '')) ? c.accent : '#4f7cff';
  const letter = (c.icon && c.icon.length <= 3) ? c.icon : String(app.name).slice(0, 1).toUpperCase();
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${accent}"/><stop offset="1" stop-color="#111827"/></linearGradient></defs><rect width="192" height="192" rx="44" fill="url(#g)"/><text x="96" y="128" font-size="96" font-family="system-ui,sans-serif" text-anchor="middle" fill="#fff">${letter.replace(/[<>&]/g, '')}</text></svg>`;
}
function manifest(app) {
  return JSON.stringify({
    name: app.name, short_name: String(app.name).slice(0, 12), start_url: '/a/' + app.slug,
    display: 'standalone', background_color: '#0b0f1a', theme_color: (app.config || {}).accent || '#4f7cff',
    icons: [{ src: '/a/' + app.slug + '/icon.svg', sizes: '192x192', type: 'image/svg+xml', purpose: 'any' }]
  });
}

// ---- minimal zip (source download) ----
function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = (crc ^ buf[i]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function zip(files) {
  const locals = [], centrals = [];
  let off = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8');
    const raw = Buffer.from(f.data, 'utf8');
    const comp = zlib.deflateRawSync(raw);
    const crc = crc32(raw);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(raw.length, 22);
    lh.writeUInt16LE(name.length, 26);
    locals.push(lh, name, comp);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(raw.length, 24);
    ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(off, 42);
    centrals.push(ch, name);
    off += 30 + name.length + comp.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([Buffer.concat(locals), cd, end]);
}

function sourceFiles(app) {
  const cfg = JSON.stringify(app.config || {}, null, 2);
  const readme = `# ${app.name}\n\nZama Builder se bani app (${app.template}).\n\n- Live: /a/${app.slug}\n- Ye source apne PC par bhi chala sakte ho: is folder me\n\n\`\`\`\nnode server.js\n# phir kholo http://localhost:8099\n\`\`\`\n\nData app ke andar hi (browser me) save hota hai, is liye PC par bhi chalti hai.\n`;
  return [
    { name: 'README.md', data: readme },
    { name: 'app.config.json', data: cfg },
    { name: 'index.html', data: offlineHtml(app) },
    { name: 'server.js', data: OFFLINE_SERVER }
  ];
}

// standalone single-file app (offline, data in browser)
function offlineHtml(app) {
  if (!APP_JS || !TPL_JS) loadAssets();
  const c = app.config || {};
  const accent = /^#[0-9a-f]{3,8}$/i.test(String(c.accent || '')) ? c.accent : '#4f7cff';
  const cfg = JSON.stringify({ slug: app.slug, name: app.name, template: app.template, accent, tagline: c.tagline || '', icon: c.icon || '📱', dark: c.dark !== false, offline: true }).replace(/</g, '\\u003c');
  return `<!doctype html><html lang="en" data-theme="dark"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${String(app.name).replace(/[<>&]/g, '')}</title>
<style>:root{--accent:${accent}}</style><style>${APP_CSS}</style></head><body>
<div id="root"><div class="boot"><div class="boot-dot"></div></div></div>
<script>window.APP=${cfg}</script><script>${TPL_JS}</script><script>${APP_JS}</script></body></html>`;
}

const OFFLINE_SERVER = `const http=require('http'),fs=require('fs'),path=require('path');
const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml'};
http.createServer((q,s)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';
const f=path.join(__dirname,p);fs.readFile(f,(e,b)=>{if(e){s.writeHead(404);return s.end('not found')}
s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream'});s.end(b)})}).listen(process.env.PORT||8099,()=>console.log('app: http://localhost:'+(process.env.PORT||8099)));
`;

let APP_CSS = '', TPL_JS = '', APP_JS = '';
function loadAssets() {
  const P = path.join(__dirname, 'public', 'apps');
  const rd = f => { try { return fs.readFileSync(path.join(P, f), 'utf8'); } catch (e) { return ''; } };
  APP_CSS = rd('app.css'); TPL_JS = rd('tpl.js') + '\n' + rd('tpl2.js'); APP_JS = rd('app.js');
}

// ---- request handler ----
function make(ctx) {
  const { send, body, isUser } = ctx;
  loadAssets();
  return async function handle(req, res, p, u) {
    // ---- generated app page ----
    let m = p.match(/^\/a\/([a-z0-9-]+)\/?(manifest\.webmanifest|icon\.svg)?$/);
    if (m) {
      const app = await getApp(m[1]);
      if (!app) { res.writeHead(404, { 'content-type': 'text/html; charset=utf-8' }); return res.end('<h1>App nahi mili</h1>'); }
      const kind = m[2];
      if (kind === 'manifest.webmanifest') {
        const b = Buffer.from(manifest(app));
        res.writeHead(200, { 'content-type': 'application/manifest+json', 'content-length': b.length });
        return res.end(b);
      }
      if (kind === 'icon.svg') {
        const b = Buffer.from(appIcon(app));
        res.writeHead(200, { 'content-type': 'image/svg+xml', 'content-length': b.length, 'cache-control': 'public, max-age=300' });
        return res.end(b);
      }
      const b = Buffer.from(appPage(app));
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-length': b.length, 'cache-control': 'no-cache' });
      return res.end(b);
    }

    // ---- app data (public: app ke users ke liye) ----
    m = p.match(/^\/api\/app\/([a-z0-9-]+)\/(info|items)$/);
    if (m) {
      const app = await getApp(m[1]);
      if (!app) return send(res, 404, { error: 'app nahi mili' });
      if (m[2] === 'info' && req.method === 'GET') {
        return send(res, 200, { slug: app.slug, name: app.name, template: app.template, config: app.config });
      }
      if (m[2] === 'items' && req.method === 'GET') {
        const items = await listItems(app.slug, String(u.searchParams.get('coll') || ''), u.searchParams.get('since'));
        return send(res, 200, { items });
      }
      if (m[2] === 'items' && req.method === 'POST') {
        const b = await body(req, MAX_BODY);
        const coll = String(b.coll || '');
        if (!/^[a-z]{2,16}$/.test(coll)) return send(res, 400, { error: 'coll galat' });
        const obj = b.body && typeof b.body === 'object' ? b.body : {};
        if (JSON.stringify(obj).length > MAX_BODY) return send(res, 413, { error: 'bahut bada' });
        const it = await addItem(app.slug, coll, obj);
        return send(res, 200, { ok: true, item: it });
      }
    }
    m = p.match(/^\/api\/app\/([a-z0-9-]+)\/items\/([A-Za-z0-9]+)$/);
    if (m) {
      const app = await getApp(m[1]);
      if (!app) return send(res, 404, { error: 'app nahi mili' });
      if (req.method === 'PATCH' || req.method === 'POST') {
        const b = await body(req, MAX_BODY);
        const out = await patchItem(app.slug, m[2], b.patch || b || {});
        return send(res, 200, { ok: true, body: out });
      }
      if (req.method === 'DELETE') { await delItem(app.slug, m[2]); return send(res, 200, { ok: true }); }
    }

    // ---- builder api (login zaroori) ----
    if (p === '/api/builder/templates' && req.method === 'GET') return send(res, 200, { templates: TEMPLATES });
    if (p === '/api/builder/apps' && req.method === 'GET') {
      if (!isUser(req)) return send(res, 401, { error: 'login karo' });
      const apps = await listApps();
      return send(res, 200, { apps: apps.map(a => ({ slug: a.slug, name: a.name, template: a.template, config: a.config, created_at: a.created_at })) });
    }
    if (p === '/api/builder/create' && req.method === 'POST') {
      if (!isUser(req)) return send(res, 401, { error: 'login karo' });
      const b = await body(req, 16 * 1024);
      if (!TEMPLATES[b.template]) return send(res, 400, { error: 'template galat' });
      if (!String(b.name || '').trim()) return send(res, 400, { error: 'naam do' });
      const cfg = {
        name: String(b.name).trim().slice(0, 40), template: b.template,
        tagline: String(b.tagline || '').slice(0, 80),
        accent: /^#[0-9a-f]{3,8}$/i.test(String(b.accent || '')) ? b.accent : '#4f7cff',
        icon: String(b.icon || '').slice(0, 3), dark: b.dark !== false,
        seed: b.seed !== false
      };
      const app = await createApp(cfg);
      if (cfg.seed) await seedApp(app.slug, app.template, cfg);
      return send(res, 200, { ok: true, app: { slug: app.slug, name: app.name, template: app.template, config: app.config } });
    }
    m = p.match(/^\/api\/builder\/app\/([a-z0-9-]+)$/);
    if (m && req.method === 'PATCH') {
      if (!isUser(req)) return send(res, 401, { error: 'login karo' });
      const b = await body(req, 16 * 1024);
      const a = await updateApp(m[1], Object.assign({ name: m[1] }, b));
      return send(res, 200, { ok: true, app: a });
    }
    if (m && req.method === 'DELETE') {
      if (!isUser(req)) return send(res, 401, { error: 'login karo' });
      await deleteApp(m[1]);
      return send(res, 200, { ok: true });
    }
    m = p.match(/^\/api\/builder\/app\/([a-z0-9-]+)\/source\.zip$/);
    if (m) {
      if (!isUser(req)) return send(res, 401, { error: 'login karo' });
      const app = await getApp(m[1]);
      if (!app) return send(res, 404, { error: 'app nahi mili' });
      const buf = zip(sourceFiles(app));
      res.writeHead(200, {
        'content-type': 'application/zip',
        'content-disposition': 'attachment; filename="' + app.slug + '-source.zip"',
        'content-length': buf.length
      });
      return res.end(buf);
    }
    return false;
  };
}

// naye app me thoda asli content, taaki khaali na lage
async function seedApp(slug, template, cfg) {
  const n = cfg.name;
  const S = {
    social: [
      ['posts', { author: n, text: 'Pehli post! Ye app ' + n + ' ki hai.', img: '', color: cfg.accent, likes: 0, at: Date.now() }]
    ],
    chat: [
      ['msgs', { conv: 'seed-welcome', from: n, text: 'Namaste! Ye tumhari nayi chat app hai.', at: Date.now() }]
    ],
    shop: [
      ['products', { name: 'Sample product', price: 199, desc: 'Apna pehla product add karo (Shop tab me + dabao).', emoji: '📦', at: Date.now() }]
    ],
    notes: [
      ['notes', { text: 'Pehla note - yahan apne kaam likho', done: false, at: Date.now() }]
    ],
    video: [
      ['videos', { title: 'Pehla video', url: '', note: 'Videos tab me + dabao, YouTube link ya mp4 daalo', at: Date.now() }]
    ],
    quiz: [
      ['quiz', { q: 'Zama Builder kis kaam aata hai?', a: ['App banane', 'Khana banane', 'Gaadi chalane'], correct: 0, at: Date.now() }]
    ]
  };
  const rows = S[template] || [];
  for (const [coll, body] of rows) {
    if (coll === 'msgs') {
      const c = await addItem(slug, 'convs', S.chat[0][1]);
      await addItem(slug, 'msgs', Object.assign({}, body, { conv: c.id }));
    } else await addItem(slug, coll, body);
  }
}

module.exports = { TEMPLATES, init, make, sourceFiles, appPage, zip };
