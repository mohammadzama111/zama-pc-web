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

// returns {kind:'reply', text} or {kind:'pc', cmd}
function route(text) {
  const raw = text.trim();
  if (/^(\/|pc\s|run\s|\$)/i.test(raw)) return { kind: 'pc', cmd: raw.replace(/^(\/|pc\s+|run\s+|\$)/i, '') };
  let act = null;
  for (const r of RULES) if (r.re.test(raw)) { act = r.act; break; }
  if (!act) return null;
  return { kind: 'intent', act, text: raw, work: findWork(raw) };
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

module.exports = { route, run, WORKS };
