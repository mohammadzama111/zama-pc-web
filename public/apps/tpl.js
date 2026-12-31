/* Zama Builder templates - part 1: social, chat, shop */
window.TPL = window.TPL || {};

/* ---------------- SOCIAL (Instagram jaisa) ---------------- */
window.TPL.social = {
  sub: 'Feed aur profile',
  needs: ['posts', 'comments'],
  tabs: [['feed', 'Feed', 'feed'], ['post', 'Post', 'plus'], ['profile', 'Profile', 'user']],
  render: function (tab, c) {
    if (tab === 'post') return '<div class="h2">Naya post</div>' +
      '<div class="card"><input class="field" id="pName" placeholder="Tumhara naam" value="' + c.esc(localStorage.getItem('zb:name') || '') + '">' +
      '<div style="height:10px"></div><textarea class="field" id="pText" placeholder="Kya likhna hai?"></textarea>' +
      '<div style="height:10px"></div><input class="field" id="pImg" placeholder="Photo ka link (optional)">' +
      '<div style="height:10px"></div><input class="field" id="pColor" placeholder="Ya rang (optional) jaise #ff6b6b">' +
      '<div style="height:14px"></div><button class="btn" id="pSend">Post karo</button></div>';
    if (tab === 'profile') {
      var me = localStorage.getItem('zb:name') || 'You';
      var mine = (c.cache.posts || []).filter(function (p) { return p.body.author === me; });
      return '<div class="card" style="text-align:center"><div class="avatar" style="width:74px;height:74px;font-size:26px;margin:6px auto 12px">' + c.esc(me.slice(0, 1).toUpperCase()) + '</div>' +
        '<div style="font-weight:700;font-size:17px">' + c.esc(me) + '</div>' +
        '<div class="muted" style="margin-top:4px">' + mine.length + ' posts · ' + (c.cache.posts || []).length + ' feed me</div>' +
        '<div style="height:14px"></div><button class="btn ghost sm" id="editName">Naam badlo</button></div>' +
        '<div class="h2">Mere posts</div>' +
        (mine.length ? mine.slice().reverse().map(function (p) { return card(p, c, false); }).join('') : '<div class="empty"><div class="big">📷</div>Abhi koi post nahi</div>');
    }
    var posts = (c.cache.posts || []).slice().reverse();
    return (posts.length ? posts.map(function (p) { return card(p, c, true); }).join('')
      : '<div class="empty"><div class="big">📸</div>Feed khaali hai - ➕ se pehla post karo</div>');
  },
  bind: function (tab, el, c) {
    if (tab === 'post') {
      el.querySelector('#pSend').onclick = function () {
        var name = el.querySelector('#pName').value.trim() || 'Guest';
        var text = el.querySelector('#pText').value.trim();
        var img = el.querySelector('#pImg').value.trim();
        var color = el.querySelector('#pColor').value.trim();
        if (!text && !img) return c.toast('Kuch likho ya photo link do');
        localStorage.setItem('zb:name', name);
        c.add('posts', { author: name, text: text, img: img, color: color, likes: 0 }).then(function () {
          c.toast('Post ho gaya'); c.go('feed');
        });
      };
      return;
    }
    if (tab === 'profile') {
      var en = el.querySelector('#editName'); if (en) en.onclick = function () {
        var n = prompt('Tumhara naam?', localStorage.getItem('zb:name') || '');
        if (n && n.trim()) { localStorage.setItem('zb:name', n.trim()); c.toast('Naam save'); c.rerender(); }
      };
      return;
    }
    el.querySelectorAll('[data-like]').forEach(function (b) {
      b.onclick = function () {
        var id = b.getAttribute('data-like');
        var p = (c.cache.posts || []).find(function (x) { return x.id === id; });
        if (!p) return;
        var on = !b.classList.contains('on');
        var likes = Math.max(0, Number(p.body.likes || 0) + (on ? 1 : -1));
        b.classList.toggle('on', on); b.querySelector('span').textContent = likes;
        c.patch('posts', id, { likes: likes });
      };
    });
    el.querySelectorAll('[data-comment]').forEach(function (b) {
      b.onclick = function () {
        var id = b.getAttribute('data-comment');
        var v = prompt('Comment likho:'); if (!v || !v.trim()) return;
        var name = localStorage.getItem('zb:name') || 'You';
        c.add('comments', { post: id, author: name, text: v.trim() }).then(function () { c.toast('Comment add'); c.rerender(); });
      };
    });
    el.querySelectorAll('[data-share]').forEach(function (b) {
      b.onclick = function () {
        var p = (c.cache.posts || []).find(function (x) { return x.id === b.getAttribute('data-share'); });
        var txt = p ? (p.body.author + ': ' + (p.body.text || '')) : '';
        if (navigator.share) navigator.share({ title: c.app.name, text: txt }).catch(function () {});
        else { navigator.clipboard.writeText(txt); c.toast('Copy ho gaya'); }
      };
    });
  }
};
function card(p, c, withActions) {
  var b = p.body;
  var coms = (c.cache.comments || []).filter(function (x) { return x.body.post === p.id; });
  var media = b.img
    ? '<img class="post-img" src="' + c.esc(b.img) + '" alt="" loading="lazy" onerror="this.outerHTML=\'<div class=&quot;post-ph&quot;>' + c.ico('image') + '<span>Photo load nahi hui</span></div>\'">'
    : '<div class="post-ph">' + c.ico('image') + '<span>Photo nahi hai</span></div>';
  return '<div class="card">' +
    '<div class="row" style="margin-bottom:10px"><div class="avatar">' + c.esc(String(b.author || 'G').slice(0, 1).toUpperCase()) + '</div>' +
    '<div class="grow"><div style="font-weight:700;font-size:14px">' + c.esc(b.author) + '</div><div class="muted">' + c.timeAgo(b.at) + '</div></div></div>' +
    media +
    (b.text ? '<div style="margin-top:10px;font-size:14px">' + c.esc(b.text) + '</div>' : '') +
    (withActions ? '<div class="row" style="margin-top:12px;gap:8px">' +
      '<button class="like" data-like="' + p.id + '">' + c.ico('heart') + '<span>' + Number(b.likes || 0) + '</span></button>' +
      '<button class="like" data-comment="' + p.id + '">' + c.ico('comment') + '<span>' + coms.length + '</span></button>' +
      '<button class="like" data-share="' + p.id + '">' + c.ico('share') + 'Share</button></div>' : '') +
    (coms.length ? '<div style="margin-top:10px;border-top:1px solid var(--line);padding-top:8px">' +
      coms.slice(-3).map(function (x) {
        return '<div style="font-size:13px;margin:4px 0"><b>' + c.esc(x.body.author) + '</b> ' + c.esc(x.body.text) + '</div>';
      }).join('') + '</div>' : '') +
    '</div>';
}

/* ---------------- CHAT ---------------- */
window.TPL.chat = {
  sub: 'Chat aur group',
  needs: ['convs', 'msgs'],
  tabs: [['chats', 'Chats', 'chat']],
  render: function (tab, c) {
    if (c._conv) return thread(c);
    var convs = (c.cache.convs || []).slice().reverse();
    return '<div class="row" style="margin-bottom:12px"><div class="grow"><div class="h2" style="margin:0">Chats</div></div>' +
      '<button class="btn sm" id="newConv">+ Naya</button></div>' +
      (convs.length ? convs.map(function (v) {
        var msgs = (c.cache.msgs || []).filter(function (m) { return m.body.conv === v.id; });
        var last = msgs[msgs.length - 1];
        return '<div class="card" data-open="' + v.id + '" style="cursor:pointer"><div class="row">' +
          '<div class="avatar">' + c.esc(String(v.body.name || 'C').slice(0, 1).toUpperCase()) + '</div>' +
          '<div class="grow"><div style="font-weight:700;font-size:14px">' + c.esc(v.body.name) + '</div>' +
          '<div class="muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' +
          (last ? c.esc((last.body.from || '') + ': ' + (last.body.text || '')) : 'Koi message nahi') + '</div></div>' +
          '<div class="muted">' + (last ? c.timeAgo(last.body.at) : '') + '</div></div></div>';
      }).join('') : '<div class="empty"><div class="big">💬</div>Koi chat nahi - + Naya dabao</div>');
  },
  bind: function (tab, el, c) {
    if (c._conv) {
      var send = el.querySelector('#sendMsg');
      var inp = el.querySelector('#msgText');
      function doSend() {
        var t = inp.value.trim(); if (!t) return;
        var me = localStorage.getItem('zb:name') || 'You';
        inp.value = '';
        c.add('msgs', { conv: c._conv, from: me, text: t }).then(function () { c.rerender(); });
      }
      send.onclick = doSend;
      inp.onkeydown = function (e) { if (e.key === 'Enter') doSend(); };
      el.querySelector('#back').onclick = function () { c._conv = null; c.rerender(); };
      var box = el.querySelector('#msgs'); if (box) box.scrollTop = box.scrollHeight;
      return;
    }
    var nc = el.querySelector('#newConv');
    if (nc) nc.onclick = function () {
      c.sheet('Naya chat ya group', '<input class="field" data-f="name" placeholder="Naam (group ka ya dost ka)"><div style="height:10px"></div>' +
        '<input class="field" data-f="members" placeholder="Members (comma se) jaise Ali, Sana">', function (d) {
        if (!d.name) { c.toast('Naam do'); return false; }
        c.add('convs', { name: d.name, members: (d.members || 'You').split(',').map(function (s) { return s.trim(); }) })
          .then(function () { c.toast('Chat ban gayi'); c.rerender(); });
      });
    };
    el.querySelectorAll('[data-open]').forEach(function (n) {
      n.onclick = function () { c._conv = n.getAttribute('data-open'); c.rerender(); };
    });
  }
};
function thread(c) {
  var conv = (c.cache.convs || []).find(function (v) { return v.id === c._conv; });
  var me = localStorage.getItem('zb:name') || 'You';
  var msgs = (c.cache.msgs || []).filter(function (m) { return m.body.conv === c._conv; });
  return '<div class="row" style="margin-bottom:12px"><button class="icon-btn" id="back">' + c.ico('back') + '</button>' +
    '<div class="grow"><div style="font-weight:700">' + c.esc(conv ? conv.body.name : 'Chat') + '</div>' +
    '<div class="muted">' + (conv && conv.body.members ? c.esc(conv.body.members.join(', ')) : '') + '</div></div></div>' +
    '<div id="msgs" style="display:flex;flex-direction:column;gap:8px;padding-bottom:12px">' +
    (msgs.length ? msgs.map(function (m) {
      var mine = m.body.from === me;
      return '<div style="align-self:' + (mine ? 'flex-end' : 'flex-start') + ';max-width:82%;background:' +
        (mine ? 'var(--accent)' : 'var(--card)') + ';color:' + (mine ? '#fff' : 'var(--text)') +
        ';padding:9px 13px;border-radius:' + (mine ? '14px 14px 4px 14px' : '14px 14px 14px 4px') + ';border:1px solid var(--line)">' +
        (mine ? '' : '<div style="font-size:11px;opacity:.75;font-weight:700">' + c.esc(m.body.from) + '</div>') +
        '<div style="font-size:14px">' + c.esc(m.body.text) + '</div>' +
        '<div style="font-size:10px;opacity:.65;text-align:right;margin-top:2px">' + c.timeAgo(m.body.at) + '</div></div>';
    }).join('') : '<div class="empty">Pehla message bhejo</div>') + '</div>' +
    '<div class="row" style="position:sticky;bottom:0;background:var(--bg);padding:8px 0;gap:8px">' +
    '<input class="field" id="msgText" placeholder="Message likho..."><button class="btn sm" id="sendMsg">' + c.ico('send') + '</button></div>';
}

/* ---------------- SHOP ---------------- */
window.TPL.shop = {
  sub: 'Products, cart aur order',
  needs: ['products', 'orders'],
  tabs: [['shop', 'Shop', 'box'], ['cart', 'Cart', 'cart'], ['orders', 'Orders', 'box']],
  render: function (tab, c) {
    if (tab === 'cart') {
      var cart = JSON.parse(localStorage.getItem('zb:cart:' + c.app.slug) || '[]');
      var total = cart.reduce(function (s, x) { return s + Number(x.price || 0) * Number(x.qty || 1); }, 0);
      if (!cart.length) return '<div class="empty"><div class="big">🛒</div>Cart khaali hai</div>';
      return '<div class="h2">Cart (' + cart.length + ')</div>' + cart.map(function (x, i) {
        return '<div class="card"><div class="row"><div class="avatar">' + c.esc(x.emoji || '📦') + '</div>' +
          '<div class="grow"><div style="font-weight:700">' + c.esc(x.name) + '</div>' +
          '<div class="muted">₹' + Number(x.price) + ' × ' + Number(x.qty || 1) + '</div></div>' +
          '<button class="like" data-rm="' + i + '">' + c.ico('trash') + '</button></div></div>';
      }).join('') +
      '<div class="card"><div class="row"><div class="grow" style="font-weight:700">Total</div><div style="font-weight:800">₹' + total + '</div></div>' +
      '<div style="height:12px"></div><button class="btn" id="order">Order karo</button></div>';
    }
    if (tab === 'orders') {
      var os = (c.cache.orders || []).slice().reverse();
      return os.length ? os.map(function (o) {
        return '<div class="card"><div class="row"><div class="grow"><div style="font-weight:700">Order #' + c.esc(o.id.slice(-5)) + '</div>' +
          '<div class="muted">' + c.esc(o.body.name) + ' · ' + c.esc(o.body.phone || '') + '</div></div>' +
          '<span class="chip">₹' + Number(o.body.total || 0) + '</span></div>' +
          '<div class="muted" style="margin-top:8px">' + (o.body.items || []).map(function (i) { return c.esc(i.name) + ' ×' + (i.qty || 1); }).join(', ') + '</div></div>';
      }).join('') : '<div class="empty"><div class="big">📦</div>Koi order nahi</div>';
    }
    var ps = (c.cache.products || []).slice().reverse();
    return '<div class="row" style="margin-bottom:12px"><div class="grow"><div class="h2" style="margin:0">Products</div></div>' +
      '<button class="btn sm" id="addProd">+ Product</button></div>' +
      (ps.length ? ps.map(function (p) {
        return '<div class="card"><div class="row"><div class="avatar" style="width:48px;height:48px;font-size:22px;border-radius:12px">' + c.esc(p.body.emoji || '📦') + '</div>' +
          '<div class="grow"><div style="font-weight:700">' + c.esc(p.body.name) + '</div>' +
          '<div class="muted">' + c.esc(p.body.desc || '') + '</div></div>' +
          '<div style="text-align:right"><div style="font-weight:800">₹' + Number(p.body.price || 0) + '</div>' +
          '<button class="like" data-add="' + p.id + '" style="margin-top:6px">+ Add</button></div></div></div>';
      }).join('') : '<div class="empty"><div class="big">🛍️</div>Product add karo</div>');
  },
  bind: function (tab, el, c) {
    if (tab === 'shop') {
      var ap = el.querySelector('#addProd');
      if (ap) ap.onclick = function () {
        c.sheet('Naya product', '<input class="field" data-f="name" placeholder="Product ka naam"><div style="height:10px"></div>' +
          '<input class="field" data-f="price" type="number" placeholder="Price ₹"><div style="height:10px"></div>' +
          '<input class="field" data-f="emoji" placeholder="Emoji icon jaise 👕"><div style="height:10px"></div>' +
          '<textarea class="field" data-f="desc" placeholder="Chhota description"></textarea>', function (d) {
          if (!d.name) { c.toast('Naam do'); return false; }
          c.add('products', { name: d.name, price: Number(d.price || 0), emoji: d.emoji || '📦', desc: d.desc })
            .then(function () { c.toast('Product add'); c.rerender(); });
        });
      };
      el.querySelectorAll('[data-add]').forEach(function (b) {
        b.onclick = function () {
          var p = (c.cache.products || []).find(function (x) { return x.id === b.getAttribute('data-add'); });
          if (!p) return;
          var cart = JSON.parse(localStorage.getItem('zb:cart:' + c.app.slug) || '[]');
          var ex = cart.find(function (x) { return x.pid === p.id; });
          if (ex) ex.qty = Number(ex.qty || 1) + 1;
          else cart.push({ pid: p.id, name: p.body.name, price: p.body.price, emoji: p.body.emoji, qty: 1 });
          localStorage.setItem('zb:cart:' + c.app.slug, JSON.stringify(cart));
          c.toast('Cart me add');
        };
      });
      return;
    }
    if (tab === 'cart') {
      el.querySelectorAll('[data-rm]').forEach(function (b) {
        b.onclick = function () {
          var cart = JSON.parse(localStorage.getItem('zb:cart:' + c.app.slug) || '[]');
          cart.splice(Number(b.getAttribute('data-rm')), 1);
          localStorage.setItem('zb:cart:' + c.app.slug, JSON.stringify(cart)); c.rerender();
        };
      });
      var ob = el.querySelector('#order'); if (ob) ob.onclick = function () {
        var cart = JSON.parse(localStorage.getItem('zb:cart:' + c.app.slug) || '[]');
        var total = cart.reduce(function (s, x) { return s + Number(x.price) * Number(x.qty || 1); }, 0);
        c.sheet('Order confirm', '<input class="field" data-f="name" placeholder="Tumhara naam"><div style="height:10px"></div>' +
          '<input class="field" data-f="phone" placeholder="Phone"><div style="height:10px"></div>' +
          '<input class="field" data-f="addr" placeholder="Address"><div class="muted" style="margin-top:10px">Total ₹' + total + '</div>', function (d) {
          if (!d.name) { c.toast('Naam do'); return false; }
          c.add('orders', { name: d.name, phone: d.phone, addr: d.addr, total: total, items: cart }).then(function () {
            localStorage.removeItem('zb:cart:' + c.app.slug);
            c.toast('Order ho gaya!'); c.go('orders');
          });
        });
      };
    }
  }
};
