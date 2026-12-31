/* Zama Builder app runtime - shell, data, tabs */
(function () {
  var A = window.APP || { slug: 'app', name: 'App', template: 'notes', accent: '#4f7cff', dark: true };
  var root = document.getElementById('root');
  var S = { tab: null, cache: {}, offline: !!A.offline, seq: 0 };
  document.documentElement.style.setProperty('--accent', A.accent);
  document.documentElement.setAttribute('data-theme', A.dark === false ? 'light' : 'dark');

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function timeAgo(t) {
    var d = Math.max(0, Date.now() - Number(t || 0)) / 1000;
    if (d < 60) return 'abhi';
    if (d < 3600) return Math.floor(d / 60) + 'm';
    if (d < 86400) return Math.floor(d / 3600) + 'h';
    return Math.floor(d / 86400) + 'd';
  }

  /* ---- offline store (downloaded app) ---- */
  function localGet(coll) {
    try { return JSON.parse(localStorage.getItem('zb:' + A.slug + ':' + coll) || '[]'); } catch (e) { return []; }
  }
  function localSet(coll, rows) {
    try { localStorage.setItem('zb:' + A.slug + ':' + coll, JSON.stringify(rows)); } catch (e) {}
  }

  /* ---- api ---- */
  function api(coll, since) {
    if (S.offline) return Promise.resolve(localGet(coll));
    return fetch('/api/app/' + A.slug + '/items?coll=' + encodeURIComponent(coll) + '&since=' + (since || 0))
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (since) return d.items || [];
        var rows = (d.items || []).map(function (x) { return { id: x.id, at: x.created_at, body: x.body, seq: x.seq }; });
        S.cache[coll] = rows;
        return rows;
      });
  }
  function add(coll, bodyObj) {
    bodyObj.at = bodyObj.at || Date.now();
    if (S.offline) {
      var rows = localGet(coll);
      var item = { id: uid(), at: Date.now(), body: bodyObj, seq: rows.length + 1 };
      rows.push(item); localSet(coll, rows);
      (S.cache[coll] = S.cache[coll] || []).push(item);
      return Promise.resolve(item);
    }
    return fetch('/api/app/' + A.slug + '/items', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ coll: coll, body: bodyObj })
    }).then(function (r) { return r.json(); }).then(function (d) {
      if (d.error) throw new Error(d.error);
      var item = { id: d.item.id, at: d.item.created_at, body: bodyObj, seq: d.item.seq };
      (S.cache[coll] = S.cache[coll] || []).push(item);
      return item;
    });
  }
  function patch(coll, id, p) {
    if (S.offline) {
      var rows = localGet(coll);
      rows.forEach(function (r) { if (r.id === id) Object.assign(r.body, p); });
      localSet(coll, rows);
      var c = (S.cache[coll] || []).find(function (r) { return r.id === id; });
      if (c) Object.assign(c.body, p);
      return Promise.resolve();
    }
    return fetch('/api/app/' + A.slug + '/items/' + id, {
      method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ patch: p })
    }).then(function (r) { return r.json(); }).then(function () {
      var c = (S.cache[coll] || []).find(function (r) { return r.id === id; });
      if (c) Object.assign(c.body, p);
    });
  }
  function del(coll, id) {
    if (S.offline) {
      localSet(coll, localGet(coll).filter(function (r) { return r.id !== id; }));
      S.cache[coll] = (S.cache[coll] || []).filter(function (r) { return r.id !== id; });
      return Promise.resolve();
    }
    return fetch('/api/app/' + A.slug + '/items/' + id, { method: 'DELETE' })
      .then(function () { S.cache[coll] = (S.cache[coll] || []).filter(function (r) { return r.id !== id; }); });
  }

  /* ---- ui ---- */
  var toastEl;
  function toast(msg) {
    if (!toastEl) { toastEl = document.createElement('div'); toastEl.className = 'toast'; document.body.appendChild(toastEl); }
    toastEl.textContent = msg; toastEl.classList.add('on');
    clearTimeout(toastEl._t); toastEl._t = setTimeout(function () { toastEl.classList.remove('on'); }, 2200);
  }
  function sheet(title, fieldsHtml, onSubmit) {
    var bg = document.createElement('div'); bg.className = 'sheet-bg';
    var sh = document.createElement('div'); sh.className = 'sheet';
    sh.innerHTML = '<div class="grab"></div><h3>' + esc(title) + '</h3>' + fieldsHtml +
      '<div style="display:flex;gap:10px;margin-top:16px"><button class="btn ghost" data-x="c">Cancel</button><button class="btn" data-x="s">Save</button></div>';
    document.body.appendChild(bg); document.body.appendChild(sh);
    requestAnimationFrame(function () { bg.classList.add('on'); sh.classList.add('on'); });
    function close() {
      bg.classList.remove('on'); sh.classList.remove('on');
      setTimeout(function () { bg.remove(); sh.remove(); }, 280);
    }
    bg.onclick = close;
    sh.querySelector('[data-x="c"]').onclick = close;
    sh.querySelector('[data-x="s"]').onclick = function () {
      var data = {};
      sh.querySelectorAll('[data-f]').forEach(function (i) { data[i.getAttribute('data-f')] = i.value.trim(); });
      if (onSubmit(data) !== false) close();
    };
    var first = sh.querySelector('input,textarea'); if (first) setTimeout(function () { first.focus(); }, 220);
    return sh;
  }

  var ctx = {
    app: A, api: api, add: add, patch: patch, del: del, toast: toast, sheet: sheet,
    esc: esc, uid: uid, timeAgo: timeAgo, go: go, rerender: rerender, cache: S.cache
  };

  function shell() {
    var T = (window.TPL || {})[A.template] || (window.TPL || {}).notes;
    var tabs = T.tabs || [['main', 'Home', '🏠']];
    root.innerHTML =
      '<div class="app">' +
        '<div class="top">' +
          '<div class="ico">' + esc(A.icon || '📱') + '</div>' +
          '<div class="tt"><h1>' + esc(A.name) + '</h1>' +
            '<div class="sub">' + esc(A.tagline || T.sub || 'Zama Builder app') + '</div></div>' +
          '<button class="icon-btn" id="refreshBtn" title="Refresh">↻</button>' +
          '<button class="icon-btn" id="themeBtn" title="Theme">◐</button>' +
        '</div>' +
        '<div class="main" id="main"></div>' +
        '<div class="tabs" id="tabs">' + tabs.map(function (t) {
          return '<button data-tab="' + t[0] + '"><span class="ti">' + t[2] + '</span>' + esc(t[1]) + '</button>';
        }).join('') + '</div>' +
      '</div>';
    document.getElementById('refreshBtn').onclick = function () {
      var T0 = (window.TPL || {})[A.template];
      (T0.needs || []).forEach(function (k) { delete S.cache[k]; });
      rerender(); toast('Refresh');
    };
    document.getElementById('themeBtn').onclick = function () {
      var d = document.documentElement.getAttribute('data-theme') === 'dark';
      document.documentElement.setAttribute('data-theme', d ? 'light' : 'dark');
    };
    document.getElementById('tabs').addEventListener('click', function (e) {
      var b = e.target.closest('[data-tab]'); if (b) go(b.getAttribute('data-tab'));
    });
    go(S.tab || tabs[0][0]);
  }
  function go(tab) {
    S.tab = tab;
    var T0 = (window.TPL || {})[A.template];
    if (T0 && T0.needs) T0.needs.forEach(function (k) { delete S.cache[k]; });
    document.querySelectorAll('#tabs button').forEach(function (b) {
      b.classList.toggle('on', b.getAttribute('data-tab') === tab);
    });
    rerender();
  }
  function rerender() {
    var T = (window.TPL || {})[A.template];
    var main = document.getElementById('main');
    if (!main || !T) return;
    var need = T.needs || [];
    var missing = need.filter(function (k) { return !S.cache[k]; });
    if (missing.length) {
      main.innerHTML = '<div class="card"><div class="skel" style="width:60%"></div><div style="height:10px"></div>' +
        '<div class="skel"></div><div style="height:10px"></div><div class="skel" style="width:80%"></div></div>';
      Promise.all(missing.map(function (k) { return api(k).catch(function () { S.cache[k] = []; }); }))
        .then(function () { rerender(); });
      return;
    }
    var out = T.render(S.tab, ctx) || '';
    if (typeof out === 'string') { main.innerHTML = out; if (T.bind) T.bind(S.tab, main, ctx); }
    else { main.innerHTML = ''; main.appendChild(out); }
  }

  /* boot */
  shell();
  window.addEventListener('online', function () { toast('Internet wapas aa gaya'); });
  window.addEventListener('offline', function () { toast('Offline - data phone me save hai'); });
})();
