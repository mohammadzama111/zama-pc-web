/* Zama Builder templates - part 2: notes, video, quiz */
window.TPL = window.TPL || {};

/* ---------------- NOTES / TODO ---------------- */
window.TPL.notes = {
  sub: 'Notes aur todo',
  needs: ['notes'],
  tabs: [['notes', 'Notes', 'note']],
  render: function (tab, c) {
    var all = (c.cache.notes || []).slice().reverse();
    var open = all.filter(function (n) { return !n.body.done; });
    var done = all.filter(function (n) { return n.body.done; });
    return '<div class="card" style="padding:12px"><div class="row">' +
      '<input class="field" id="newNote" placeholder="Naya note ya kaam likho...">' +
      '<button class="btn sm" id="addNote">Add</button></div></div>' +
      (all.length ? '<div class="h2">Baki (' + open.length + ')</div>' +
        (open.length ? open.map(function (n) { return noteRow(n, c); }).join('') : '<div class="muted" style="padding:0 4px 12px">Sab ho gaya ✅</div>') +
        (done.length ? '<div class="h2">Ho gaya (' + done.length + ')</div>' + done.map(function (n) { return noteRow(n, c); }).join('') : '')
        : '<div class="empty"><div class="big">📝</div>Pehla note likho</div>');
  },
  bind: function (tab, el, c) {
    var inp = el.querySelector('#newNote');
    function add() {
      var t = inp.value.trim(); if (!t) return;
      inp.value = '';
      c.add('notes', { text: t, done: false }).then(function () { c.toast('Add ho gaya'); c.rerender(); });
    }
    el.querySelector('#addNote').onclick = add;
    inp.onkeydown = function (e) { if (e.key === 'Enter') add(); };
    el.querySelectorAll('[data-toggle]').forEach(function (b) {
      b.onclick = function () {
        var id = b.getAttribute('data-toggle');
        var n = (c.cache.notes || []).find(function (x) { return x.id === id; });
        if (!n) return;
        c.patch('notes', id, { done: !n.body.done }).then(function () { c.rerender(); });
      };
    });
    el.querySelectorAll('[data-del]').forEach(function (b) {
      b.onclick = function () {
        if (!confirm('Delete karna hai?')) return;
        c.del('notes', b.getAttribute('data-del')).then(function () { c.toast('Delete'); c.rerender(); });
      };
    });
  }
};
function noteRow(n, c) {
  var d = !!n.body.done;
  return '<div class="card" style="padding:12px"><div class="row">' +
    '<button class="icon-btn" data-toggle="' + n.id + '" style="' + (d ? 'background:var(--accent);color:#fff' : '') + '">' + (d ? c.ico('check') : '') + '</button>' +
    '<div class="grow" style="' + (d ? 'opacity:.55;text-decoration:line-through' : '') + '">' + c.esc(n.body.text) +
    '<div class="muted">' + c.timeAgo(n.body.at) + '</div></div>' +
    '<button class="like" data-del="' + n.id + '">' + c.ico('trash') + '</button></div></div>';
}

/* ---------------- VIDEO ---------------- */
window.TPL.video = {
  sub: 'Video list aur player',
  needs: ['videos'],
  tabs: [['videos', 'Videos', 'play']],
  render: function (tab, c) {
    if (c._vid) return videoPlayer(c);
    var vs = (c.cache.videos || []).slice().reverse();
    return '<div class="row" style="margin-bottom:12px"><div class="grow"><div class="h2" style="margin:0">Videos</div></div>' +
      '<button class="btn sm" id="addVid">+ Video</button></div>' +
      (vs.length ? vs.map(function (v) {
        var thumb = ytId(v.body.url);
        return '<div class="card" data-play="' + v.id + '" style="cursor:pointer;padding:0;overflow:hidden">' +
          (thumb ? '<img src="https://i.ytimg.com/vi/' + thumb + '/hqdefault.jpg" style="width:100%;aspect-ratio:16/9;object-fit:cover;display:block" alt="">'
            : '<div style="width:100%;aspect-ratio:16/9;background:linear-gradient(135deg,' + c.esc(c.app.accent) + ',#111827);display:grid;place-items:center;font-size:34px">▶️</div>') +
          '<div style="padding:12px"><div style="font-weight:700">' + c.esc(v.body.title || 'Video') + '</div>' +
          '<div class="muted">' + c.esc(v.body.note || '') + '</div></div></div>';
      }).join('') : '<div class="empty"><div class="big">🎬</div>Video add karo - YouTube link ya mp4</div>');
  },
  bind: function (tab, el, c) {
    if (c._vid) {
      el.querySelector('#back').onclick = function () { c._vid = null; c.rerender(); };
      return;
    }
    var av = el.querySelector('#addVid');
    if (av) av.onclick = function () {
      c.sheet('Video add karo', '<input class="field" data-f="title" placeholder="Video ka title"><div style="height:10px"></div>' +
        '<input class="field" data-f="url" placeholder="YouTube link ya .mp4 link"><div style="height:10px"></div>' +
        '<input class="field" data-f="note" placeholder="Chhota note (optional)">', function (d) {
        if (!d.title) { c.toast('Title do'); return false; }
        c.add('videos', { title: d.title, url: d.url || '', note: d.note || '' })
          .then(function () { c.toast('Video add'); c.rerender(); });
      });
    };
    el.querySelectorAll('[data-play]').forEach(function (n) {
      n.onclick = function () { c._vid = n.getAttribute('data-play'); c.rerender(); };
    });
  }
};
function ytId(u) {
  var m = String(u || '').match(/(?:youtu\.be\/|v=|embed\/|shorts\/)([A-Za-z0-9_-]{6,})/);
  return m ? m[1] : '';
}
function videoPlayer(c) {
  var v = (c.cache.videos || []).find(function (x) { return x.id === c._vid; });
  if (!v) { c._vid = null; return '<div class="empty">Video nahi mila</div>'; }
  var yt = ytId(v.body.url);
  var media = yt
    ? '<iframe style="width:100%;aspect-ratio:16/9;border:0;border-radius:12px" src="https://www.youtube.com/embed/' + yt + '?autoplay=1" allow="autoplay; encrypted-media; fullscreen" allowfullscreen></iframe>'
    : (v.body.url ? '<video controls autoplay playsinline style="width:100%;border-radius:12px;background:#000" src="' + c.esc(v.body.url) + '"></video>'
      : '<div class="empty"><div class="big">🎬</div>Is video me link nahi hai</div>');
  return '<div class="row" style="margin-bottom:12px"><button class="icon-btn" id="back">' + c.ico('back') + '</button>' +
    '<div class="grow" style="font-weight:700">' + c.esc(v.body.title) + '</div></div>' + media +
    (v.body.note ? '<div class="card" style="margin-top:12px">' + c.esc(v.body.note) + '</div>' : '');
}

/* ---------------- QUIZ ---------------- */
window.TPL.quiz = {
  sub: 'Quiz aur score',
  needs: ['quiz', 'scores'],
  tabs: [['quiz', 'Quiz', 'target'], ['score', 'Score', 'trophy']],
  render: function (tab, c) {
    if (tab === 'score') {
      var sc = (c.cache.scores || []).slice().sort(function (a, b) { return (b.body.score || 0) - (a.body.score || 0); });
      return '<div class="h2">Leaderboard</div>' + (sc.length ? sc.slice(0, 20).map(function (s, i) {
        return '<div class="card"><div class="row"><div class="avatar">' + (i + 1) + '</div><div class="grow">' +
          '<div style="font-weight:700">' + c.esc(s.body.name) + '</div><div class="muted">' + c.timeAgo(s.body.at) + '</div></div>' +
          '<div style="font-weight:800">' + Number(s.body.score) + '/' + Number(s.body.total) + '</div></div></div>';
      }).join('') : '<div class="empty"><div class="big">🏆</div>Abhi koi score nahi</div>');
    }
    var qs = (c.cache.quiz || []);
    if (!qs.length) return '<div class="empty"><div class="big">🎯</div>Question add karo</div>';
    var i = c._qi || 0;
    if (i >= qs.length) return '<div class="card" style="text-align:center"><div style="font-size:44px">🎉</div>' +
      '<h2 style="margin:8px 0">Score: ' + (c._sc || 0) + '/' + qs.length + '</h2>' +
      '<div class="muted">Apna naam leaderboard me daalo</div><div style="height:14px"></div>' +
      '<button class="btn" id="saveScore">Score save karo</button><div style="height:8px"></div>' +
      '<button class="btn ghost" id="again">Dobara khelo</button></div>';
    var q = qs[i];
    var opts = q.body.a || [];
    return '<div class="row" style="margin-bottom:10px"><div class="chip">Question ' + (i + 1) + '/' + qs.length + '</div>' +
      '<div class="grow"></div><div class="chip">Score ' + (c._sc || 0) + '</div></div>' +
      '<div class="card"><div style="font-weight:700;font-size:17px;margin-bottom:14px">' + c.esc(q.body.q) + '</div>' +
      opts.map(function (o, k) {
        return '<button class="btn ghost" data-ans="' + k + '" style="margin-bottom:8px;justify-content:flex-start;text-align:left">' + c.esc(o) + '</button>';
      }).join('') + '</div>';
  },
  bind: function (tab, el, c) {
    if (tab === 'score') return;
    var qs = c.cache.quiz || [];
    var i = c._qi || 0;
    if (i >= qs.length) {
      var ss = el.querySelector('#saveScore');
      if (ss) ss.onclick = function () {
        c.sheet('Naam daalo', '<input class="field" data-f="name" placeholder="Tumhara naam">', function (d) {
          if (!d.name) { c.toast('Naam do'); return false; }
          c.add('scores', { name: d.name, score: c._sc || 0, total: qs.length }).then(function () {
            c._qi = 0; c._sc = 0; c.toast('Score save'); c.go('score');
          });
        });
      };
      var ag = el.querySelector('#again');
      if (ag) ag.onclick = function () { c._qi = 0; c._sc = 0; c.rerender(); };
      return;
    }
    var q = qs[i];
    el.querySelectorAll('[data-ans]').forEach(function (b) {
      b.onclick = function () {
        var k = Number(b.getAttribute('data-ans'));
        var right = Number(q.body.correct || 0);
        b.style.background = k === right ? 'var(--ok)' : 'var(--danger)';
        b.style.color = '#fff';
        if (k === right) c._sc = (c._sc || 0) + 1;
        setTimeout(function () { c._qi = i + 1; c.rerender(); }, 550);
      };
    });
  }
};
