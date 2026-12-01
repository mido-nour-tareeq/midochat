(function () {
  const $ = id => document.getElementById(id);
  const C = window.CFG || {};
  const KEY = 'midochat_session';
  const BASE = location.origin + location.pathname.replace(/[^/]*$/, '');
  const DOMAIN = '@chat.midochat.app';
  let S = null, ME = null, tab = 'chats', timer = null, cur = null, recState = null;
  const blobCache = new Map();
  const view = $('view');

  function h(tag, props, ...kids) {
    const e = document.createElement(tag);
    Object.entries(props || {}).forEach(([k, v]) => {
      if (k === 'on') Object.entries(v).forEach(([n, f]) => e.addEventListener(n, f));
      else if (k === 'text') e.textContent = v;
      else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? '' : v);
    });
    kids.flat().forEach(k => k != null && e.append(k));
    return e;
  }
  const toast = t => { const d = h('div', { class: 'toast', text: t }); document.body.append(d); setTimeout(() => d.remove(), 2800); };
  const save = s => { S = s; s ? localStorage.setItem(KEY, JSON.stringify(s)) : localStorage.removeItem(KEY); };
  const uid = () => ME.id;

  async function ensure() {
    if (!S) return false;
    if (S.expires_at && S.expires_at * 1000 > Date.now() + 60000) return true;
    const r = await fetch(C.url + '/auth/v1/token?grant_type=refresh_token', { method: 'POST', headers: { apikey: C.key, 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: S.refresh_token }) });
    if (!r.ok) { save(null); return false; }
    save(await r.json()); return true;
  }
  async function api(path, opt = {}) {
    await ensure();
    return fetch(C.url + path, Object.assign({}, opt, { headers: Object.assign({ apikey: C.key, 'Content-Type': 'application/json' }, S ? { Authorization: 'Bearer ' + S.access_token } : {}, opt.headers || {}) }));
  }
  const jget = async p => { const r = await api(p); return r.ok ? r.json() : []; };
  const rpc = (n, b) => api('/rest/v1/rpc/' + n, { method: 'POST', body: JSON.stringify(b || {}) });
  const avUrl = p => p ? C.url + '/storage/v1/object/public/chat-av/' + p : 'icon-192.png';
  const avatar = (p, cls) => h('img', { class: 'av ' + (cls || ''), src: avUrl(p), alt: '', loading: 'lazy' });

  function normPhone(raw, cc) {
    let d = String(raw || '').replace(/\D/g, '');
    cc = String(cc || '20').replace(/\D/g, '');
    if (d.startsWith('00')) d = d.slice(2);
    else if (d.startsWith('0')) d = cc + d.slice(1);
    else if (!d.startsWith(cc) && d.length <= 10) d = cc + d;
    return d;
  }
  const pretty = d => '+' + d;
  const hm = t => new Date(t).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
  function dayLabel(t) {
    const d = new Date(t), n = new Date();
    if (d.toDateString() === n.toDateString()) return 'النهاردة';
    const y = new Date(n - 864e5); if (d.toDateString() === y.toDateString()) return 'امبارح';
    return d.toLocaleDateString('ar-EG', { day: 'numeric', month: 'long', year: 'numeric' });
  }
  function listTime(t) {
    const d = new Date(t), n = new Date();
    if (d.toDateString() === n.toDateString()) return hm(t);
    const y = new Date(n - 864e5); if (d.toDateString() === y.toDateString()) return 'امبارح';
    return d.toLocaleDateString('ar-EG', { day: 'numeric', month: 'numeric' });
  }
  function modal(content, mid) {
    const s = h('div', { class: 'sheet' + (mid ? ' mid' : ''), on: { click: e => e.target === s && s.remove() } }, h('div', {}, content));
    document.body.append(s); return s;
  }
  function menu(items) {
    const s = modal([items.map(([t, f, red]) => h('button', { class: 'opt' + (red ? ' red' : ''), text: t, on: { click: () => { s.remove(); f && f(); } } })), h('button', { class: 'opt', text: 'إلغاء', on: { click: () => s.remove() } })]);
    return s;
  }

  // ---------- auth ----------
  function authView(mode) {
    stopPoll();
    const a = $('auth'); a.hidden = false; $('shell').hidden = true; a.textContent = '';
    const signup = mode === 'signup';
    const cc = h('input', { class: 'fld cc', value: '+20', inputmode: 'tel', dir: 'ltr' });
    const ph = h('input', { class: 'fld', placeholder: 'رقم الموبايل (مثال 01012345678)', inputmode: 'tel', dir: 'ltr', autocomplete: 'tel' });
    const nm = h('input', { class: 'fld', placeholder: 'اسمك', maxlength: 40, autocomplete: 'name' });
    const pw = h('input', { class: 'fld', type: 'password', placeholder: 'الباسورد (6 حروف أو أكتر)', autocomplete: signup ? 'new-password' : 'current-password' });
    const msg = h('p', { class: 'msg' });
    const go = h('button', { class: 'btn', text: signup ? 'إنشاء حساب' : 'دخول' });
    go.onclick = async () => {
      const phone = normPhone(ph.value, cc.value);
      if (!/^[0-9]{8,15}$/.test(phone)) { msg.textContent = 'اكتب رقم موبايل صح'; return; }
      if (pw.value.length < 6) { msg.textContent = 'الباسورد لازم 6 حروف على الأقل'; return; }
      if (signup && !nm.value.trim()) { msg.textContent = 'اكتب اسمك'; return; }
      go.disabled = true; msg.textContent = '';
      try {
        const email = phone + DOMAIN;
        let r;
        if (signup) {
          r = await fetch(C.url + '/auth/v1/signup', { method: 'POST', headers: { apikey: C.key, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: pw.value }) });
          const j = await r.json();
          if (!r.ok || !j.access_token) { msg.textContent = (j.msg || j.error_description || '').toLowerCase().includes('registered') || r.status === 422 ? 'الرقم ده متسجل قبل كده. جرّب تدخل.' : 'مقدرناش نعمل الحساب. جرّب تاني.'; go.disabled = false; return; }
          save(j); ME = { id: j.user.id };
          const p = await api('/rest/v1/chat_profiles', { method: 'POST', body: JSON.stringify({ id: j.user.id, phone, name: nm.value.trim() }) });
          if (!p.ok) { save(null); msg.textContent = 'الرقم ده مستخدم في حساب تاني.'; go.disabled = false; return; }
        } else {
          r = await fetch(C.url + '/auth/v1/token?grant_type=password', { method: 'POST', headers: { apikey: C.key, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: pw.value }) });
          const j = await r.json();
          if (!r.ok) { msg.textContent = 'الرقم أو الباسورد غلط'; go.disabled = false; return; }
          save(j);
        }
        boot();
      } catch (e) { msg.textContent = 'مفيش نت. جرّب تاني.'; go.disabled = false; }
    };
    a.append(h('img', { class: 'logo', src: 'icon-192.png', alt: '' }), h('h2', { class: 'center', text: 'ميدو شات' }),
      h('p', { class: 'hint center', text: signup ? 'اعمل حساب برقم موبايلك' : 'ادخل برقم موبايلك والباسورد' }),
      h('div', { class: 'sel' }, cc, ph), ...(signup ? [nm] : []), pw, go, msg,
      h('div', { class: 'center' }, h('button', { class: 'link', text: signup ? 'عندي حساب. دخول' : 'مفيش عندي حساب. إنشاء حساب', on: { click: () => authView(signup ? 'login' : 'signup') } })),
      h('div', { class: 'warn', text: 'تنبيه: التطبيق مش بيتأكد إن الرقم بتاعك (مفيش كود SMS). ومفيش طريقة لاستعادة الباسورد لو نسيته. احفظه كويس.' }),
      h('p', { class: 'hint small center' }, 'بالدخول إنت موافق على ', h('a', { href: 'privacy.html', target: '_blank', text: 'الخصوصية والقواعد' })));
  }

  // ---------- boot ----------
  async function boot() {
    if (!S || !(await ensure())) { hideSplash(); return authView('login'); }
    const r = await api('/auth/v1/user');
    if (!r.ok) { save(null); hideSplash(); return authView('login'); }
    const u = await r.json();
    const p = await jget('/rest/v1/chat_profiles?select=*&id=eq.' + u.id);
    if (!p[0]) { save(null); hideSplash(); toast('الحساب ده مش حساب ميدو شات'); return authView('login'); }
    ME = p[0]; $('auth').hidden = true; $('shell').hidden = false; hideSplash();
    const m = (location.hash || '').match(/add=([a-z0-9]+)/i);
    const pend = sessionStorage.getItem('mc_add') || (m && m[1]);
    sessionStorage.removeItem('mc_add');
    if (m) history.replaceState(null, '', location.pathname);
    if (pend) show('add', pend); else show('chats');
  }
  const hideSplash = () => $('splash').classList.add('out');

  function stopPoll() { clearInterval(timer); timer = null; if (recState) { cancelRec(); } }
  function poll(fn, ms) { stopPoll(); fn(); timer = setInterval(fn, ms); }

  // ---------- main list screens ----------
  function show(t, arg) {
    cur = null; tab = t; stopPoll(); view.textContent = '';
    if (t === 'chats' || t === 'req') return mainView();
    if (t === 'add') return addView(arg);
    if (t === 'settings') return settingsView();
    if (t === 'chat') return chatView(arg);
  }
  let reqCount = 0;
  function topBar() {
    return h('div', { class: 'top' }, h('h1', { text: 'ميدو شات' }),
      h('button', { text: '＋', title: 'إضافة صديق', on: { click: () => show('add') } }),
      h('button', { text: '⚙️', title: 'الإعدادات', on: { click: () => show('settings') } }));
  }
  function mainView() {
    const body = h('div', { class: 'body' });
    const tc = h('button', { class: tab === 'chats' ? 'on' : '', text: 'الدردشات', on: { click: () => show('chats') } });
    const tr = h('button', { class: tab === 'req' ? 'on' : '' }, 'الطلبات', h('span', { class: 'b', id: 'rb', hidden: true }));
    tr.onclick = () => show('req');
    view.append(topBar(), h('div', { class: 'tabs' }, tc, tr), body);
    if (tab === 'chats') {
      body.append(h('button', { class: 'fab', text: '＋', on: { click: () => show('add') } }));
    }
    const holder = h('div'); body.prepend(holder);
    poll(async () => {
      if (tab === 'chats') await loadChats(holder); else await loadReqs(holder);
    }, 4000);
  }
  function setBadge() { const b = $('rb'); if (b) { b.hidden = !reqCount; b.textContent = reqCount; } }
  async function loadChats(holder) {
    const r = await rpc('chat_overview'); if (!r.ok) return;
    const list = await r.json();
    const inc = await jget('/rest/v1/chat_friends?select=id&status=eq.pending&addressee=eq.' + uid());
    reqCount = inc.length; setBadge();
    holder.textContent = '';
    if (!list.length) holder.append(h('div', { class: 'empty' }, h('div', { text: '💬', style: 'font-size:3rem' }), h('p', { text: 'لسه معندكش أصحاب. دوس ＋ وضيف صاحبك برقمه، أو ابعتله رابط الدعوة.' })));
    list.forEach(c => {
      let sub = c.last_at ? (c.last_kind === 'image' ? '📷 صورة' : c.last_kind === 'voice' ? '🎤 رسالة صوتية' : c.last_body) : 'ابدأ المحادثة';
      const tick = c.last_at && c.last_mine ? h('span', { class: 'k', style: 'color:' + (c.last_read ? '#53bdeb' : '#8696a0'), text: c.last_read ? '✓✓ ' : '✓ ' }) : null;
      holder.append(h('div', { class: 'row', on: { click: () => show('chat', c) } }, avatar(c.avatar_path),
        h('div', { class: 'sp' }, h('b', { text: c.name }), h('div', { class: 'sub' }, tick, sub)),
        h('div', { class: 'meta' }, h('div', { text: c.last_at ? listTime(c.last_at) : '' }), c.unread ? h('span', { class: 'u', text: c.unread }) : null)));
    });
  }
  async function loadReqs(holder) {
    const inc = await jget('/rest/v1/chat_friends?select=id,requester,created_at&status=eq.pending&addressee=eq.' + uid() + '&order=id.desc');
    const out = await jget('/rest/v1/chat_friends?select=id,addressee&status=eq.pending&requester=eq.' + uid());
    reqCount = inc.length; setBadge();
    const ids = [...inc.map(x => x.requester), ...out.map(x => x.addressee)];
    const ps = {};
    if (ids.length) (await jget('/rest/v1/chat_profiles?select=id,name,avatar_path&id=in.(' + ids.join(',') + ')')).forEach(p => ps[p.id] = p);
    holder.textContent = '';
    if (!inc.length && !out.length) holder.append(h('div', { class: 'empty', text: 'مفيش طلبات صداقة دلوقتي.' }));
    inc.forEach(f => {
      const p = ps[f.requester] || { name: 'مستخدم' };
      holder.append(h('div', { class: 'row' }, avatar(p.avatar_path), h('div', { class: 'sp' }, h('b', { text: p.name }), h('div', { class: 'sub', text: 'عايز يضيفك' })),
        h('button', { class: 'mini', text: 'قبول', on: { click: async () => { const r = await api('/rest/v1/chat_friends?id=eq.' + f.id, { method: 'PATCH', body: JSON.stringify({ status: 'accepted' }) }); toast(r.ok ? 'اتضاف! تقدر تبعتله رسايل' : 'حصلت مشكلة'); loadReqs(holder); } } }),
        h('button', { class: 'mini sec', text: 'رفض', on: { click: async () => { await api('/rest/v1/chat_friends?id=eq.' + f.id, { method: 'DELETE' }); loadReqs(holder); } } })));
    });
    if (out.length) holder.append(h('p', { class: 'hint small pad', text: 'طلبات إنت بعتّها (مستنية الرد):' }));
    out.forEach(f => {
      const p = ps[f.addressee] || { name: 'مستخدم' };
      holder.append(h('div', { class: 'row' }, avatar(p.avatar_path), h('div', { class: 'sp' }, h('b', { text: p.name }), h('div', { class: 'sub', text: 'في انتظار القبول' })),
        h('button', { class: 'mini sec', text: 'إلغاء', on: { click: async () => { await api('/rest/v1/chat_friends?id=eq.' + f.id, { method: 'DELETE' }); loadReqs(holder); } } })));
    });
  }

  // ---------- add friend ----------
  function backBar(title, to) {
    return h('div', { class: 'top' }, h('button', { text: '→', on: { click: () => show(to || 'chats') } }), h('h1', { text: title }));
  }
  function addView(code) {
    const body = h('div', { class: 'body pad' });
    view.append(backBar('إضافة صديق'), body);
    const inp = h('input', { class: 'fld', placeholder: 'رقم موبايل صاحبك', inputmode: 'tel', dir: 'ltr' });
    const res = h('div');
    const btn = h('button', { class: 'btn', text: 'بحث' });
    async function find(q) {
      res.textContent = '...';
      const r = await rpc('chat_find', { q }); const l = r.ok ? await r.json() : [];
      res.textContent = '';
      if (!l[0]) { res.append(h('p', { class: 'msg', text: 'مفيش حد بالرقم ده. اطلب منه يسجل في التطبيق الأول.' })); return; }
      const u = l[0];
      const lbl = { me: 'ده حسابك إنت', blocked: 'مش متاح', friends: 'صاحبك بالفعل', sent: 'طلبك مستني الرد', received: 'ده بعتلك طلب. روح تبويب الطلبات.', none: '' }[u.rel];
      const act = u.rel === 'none' ? h('button', { class: 'btn', text: 'إرسال طلب صداقة', on: { click: async function () {
        this.disabled = true;
        const r2 = await api('/rest/v1/chat_friends', { method: 'POST', body: JSON.stringify({ addressee: u.id }) });
        if (r2.ok) { toast('اتبعت طلب الصداقة'); show('req'); } else { toast('مقدرناش نبعت الطلب'); this.disabled = false; }
      } } }) : h('p', { class: 'hint center', text: lbl });
      res.append(h('div', { class: 'center', style: 'margin-top:18px' }, avatar(u.avatar_path, 'big'), h('h3', { text: u.name }), h('p', { class: 'hint', text: u.about }), act));
    }
    btn.onclick = () => { const q = normPhone(inp.value, '20'); if (q.length < 8) { toast('اكتب الرقم'); return; } find(q); };
    const link = BASE + '#add=' + ME.code;
    body.append(inp, btn, res, h('hr', { style: 'border:0;border-top:1px solid #eee;margin:22px 0' }),
      h('b', { text: 'ابعت رابط الدعوة بتاعك لصحابك' }), h('p', { class: 'hint small', text: 'لما صاحبك يفتح الرابط ويسجل، هيقدر يبعتلك طلب صداقة.' }),
      h('input', { class: 'fld', value: link, readonly: true, dir: 'ltr', on: { focus: e => e.target.select() } }),
      h('button', { class: 'btn sec', text: 'مشاركة / نسخ الرابط', on: { click: async () => {
        try { if (navigator.share) { await navigator.share({ title: 'ميدو شات', text: 'ضيفني على ميدو شات', url: link }); return; } } catch (e) { return; }
        try { await navigator.clipboard.writeText(link); toast('اتنسخ الرابط'); } catch (e) { toast('انسخ الرابط من الخانة'); }
      } } }));
    if (code) { inp.value = ''; find(code.toLowerCase()); }
  }

  // ---------- chat ----------
  async function media(path, bucket) {
    const k = bucket + '/' + path; if (blobCache.has(k)) return blobCache.get(k);
    const r = await api('/storage/v1/object/authenticated/' + bucket + '/' + path, { headers: { 'Content-Type': '' } });
    if (!r.ok) return null; const u = URL.createObjectURL(await r.blob()); blobCache.set(k, u); return u;
  }
  function chatView(f) {
    cur = f.friend_id || f.id; const fname = f.name, fav = f.avatar_path;
    const msgs = h('div', { class: 'msgs' });
    const wrap = h('div', { id: 'chatbg', style: 'flex:1;display:flex;flex-direction:column;min-height:0' }, msgs);
    const ta = h('textarea', { rows: 1, placeholder: 'اكتب رسالة' });
    const sendBtn = h('button', { class: 'send', text: '🎤' });
    const fileIn = h('input', { type: 'file', accept: 'image/*', hidden: true });
    const box = h('div', { class: 'box' }, ta, h('button', { class: 'ic', text: '📎', on: { click: () => fileIn.click() } }));
    const comp = h('div', { class: 'comp' }, box, sendBtn, fileIn);
    const menuBtn = h('button', { text: '⋮', on: { click: () => menu([['حظر ' + fname, () => blockUser(cur, fname), true], ['إبلاغ عن ' + fname, () => reportUser(cur, fname), true], ['حذف الصداقة', () => unfriend(cur), true]]) } });
    view.append(h('div', { class: 'top' }, h('button', { text: '→', on: { click: () => show('chats') } }), avatar(fav, ''), h('h1', { text: fname, style: 'font-size:1.05rem' }), menuBtn), wrap, comp);
    view.querySelector('.top .av').style.cssText = 'width:38px;height:38px';
    const upd = () => { sendBtn.textContent = ta.value.trim() ? '➤' : '🎤'; ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 110) + 'px'; };
    ta.addEventListener('input', upd);
    let lastKey = '';
    async function load() {
      const q = '/rest/v1/chat_messages?select=*&or=(and(sender.eq.' + uid() + ',recipient.eq.' + cur + '),and(sender.eq.' + cur + ',recipient.eq.' + uid() + '))&order=id.desc&limit=100';
      const l = (await jget(q)).reverse();
      const key = l.map(m => m.id + ':' + (m.read_at ? 1 : 0)).join(',');
      if (key === lastKey) return; lastKey = key;
      const atBottom = msgs.scrollHeight - msgs.scrollTop - msgs.clientHeight < 120 || !msgs.childElementCount;
      msgs.textContent = ''; let day = '';
      for (const m of l) {
        const d = dayLabel(m.created_at); if (d !== day) { day = d; msgs.append(h('div', { class: 'day', text: d })); }
        msgs.append(bubble(m));
      }
      if (atBottom) msgs.scrollTop = msgs.scrollHeight;
      if (l.some(m => m.sender === cur && !m.read_at)) rpc('chat_mark_read', { fid: cur });
    }
    function bubble(m) {
      const mine = m.sender === uid();
      const b = h('div', { class: 'bub ' + (mine ? 'me' : 'them') });
      if (m.kind === 'image') {
        const im = h('img', { class: 'pic', alt: '' }); b.append(im);
        media(m.path, 'chat').then(u => { if (u) { im.src = u; im.onclick = () => { const v = h('div', { class: 'viewer' }, h('img', { src: u }), h('button', { text: '✕', on: { click: () => v.remove() } })); document.body.append(v); }; } });
        if (m.body) b.append(h('div', { text: m.body }));
      } else if (m.kind === 'voice') {
        const au = h('audio', { controls: true, preload: 'none' }); b.append(au);
        media(m.path, 'chat').then(u => { if (u) au.src = u; });
      } else b.append(h('div', { text: m.body }));
      const t = h('div', { class: 't' }, hm(m.created_at));
      if (mine) t.append(h('span', { class: 'k' + (m.read_at ? ' r' : ''), text: m.read_at ? '✓✓' : '✓' }));
      b.append(t);
      if (mine) b.addEventListener('contextmenu', e => { e.preventDefault(); delMsg(m); });
      if (mine) { let tm; b.addEventListener('touchstart', () => { tm = setTimeout(() => delMsg(m), 650); }); b.addEventListener('touchend', () => clearTimeout(tm)); b.addEventListener('touchmove', () => clearTimeout(tm)); }
      return b;
    }
    function delMsg(m) { menu([['حذف الرسالة للطرفين', async () => { if (m.path) await delObj(m.path); await api('/rest/v1/chat_messages?id=eq.' + m.id, { method: 'DELETE' }); lastKey = ''; load(); }, true]]); }
    async function sendRow(row) {
      const r = await api('/rest/v1/chat_messages', { method: 'POST', body: JSON.stringify(Object.assign({ recipient: cur }, row)) });
      if (!r.ok) { toast('مقدرناش نبعت. ممكن تكون محظور أو الصداقة اتمسحت.'); return false; }
      lastKey = ''; await load(); msgs.scrollTop = msgs.scrollHeight; return true;
    }
    async function sendText() { const t = ta.value.trim(); if (!t) return; ta.value = ''; upd(); await sendRow({ kind: 'text', body: t.slice(0, 2000) }); }
    async function upload(blob, ext, ctype) {
      const path = uid() + '/' + Date.now() + '-' + Math.random().toString(36).slice(2, 7) + '.' + ext;
      const r = await api('/storage/v1/object/chat/' + path, { method: 'POST', body: blob, headers: { 'Content-Type': ctype, 'x-upsert': 'false' } });
      return r.ok ? path : null;
    }
    fileIn.onchange = async () => {
      const f0 = fileIn.files[0]; fileIn.value = ''; if (!f0) return;
      toast('بيتبعت...');
      try {
        const blob = await shrink(f0); const p = await upload(blob, 'jpg', 'image/jpeg');
        if (!p) return toast('مقدرناش نرفع الصورة');
        if (!(await sendRow({ kind: 'image', path: p }))) await delObj(p);
      } catch (e) { toast('الصورة دي مش مدعومة'); }
    };
    sendBtn.onclick = async () => {
      if (ta.value.trim()) return sendText();
      if (!recState) return startRec(sendBtn, box, ta, comp);
      const r = await stopRec(); if (!r) return;
      const p = await upload(r.blob, r.ext, r.type); if (!p) return toast('مقدرناش نرفع الرسالة الصوتية');
      if (!(await sendRow({ kind: 'voice', path: p, dur: r.dur }))) await delObj(p);
    };
    ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && window.innerWidth > 700) { e.preventDefault(); sendText(); } });
    poll(load, 2500);
  }
  async function shrink(file) {
    const url = URL.createObjectURL(file);
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const sc = Math.min(1, 1280 / Math.max(img.width, img.height));
    const c = document.createElement('canvas'); c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
    let q = 0.82, b;
    for (let i = 0; i < 4; i++) { b = await new Promise(r => c.toBlob(r, 'image/jpeg', q)); if (b && b.size < 600000) break; q -= 0.15; }
    return b;
  }
  async function delObj(p) { try { await api('/storage/v1/object/chat/' + p, { method: 'DELETE', headers: { 'Content-Type': '' } }); } catch (e) { } }

  // ---------- voice notes ----------
  async function startRec(btn, box, ta, comp) {
    if (!navigator.mediaDevices || !window.MediaRecorder) return toast('المتصفح ده مش بيدعم تسجيل الصوت');
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (e) { return toast('اسمح للتطبيق بالميكروفون'); }
    const types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
    const type = types.find(t => MediaRecorder.isTypeSupported(t)) || '';
    const mr = new MediaRecorder(stream, type ? { mimeType: type } : {}); const chunks = [];
    mr.ondataavailable = e => e.data.size && chunks.push(e.data);
    mr.start(250);
    const t0 = Date.now(); const lab = h('span', { text: '0:00' });
    const bar = h('div', { class: 'recbar' }, h('span', { text: '● بيسجل' }), lab, h('button', { class: 'link', text: 'إلغاء', style: 'margin-inline-start:auto;color:#667781', on: { click: cancelRec } }));
    box.hidden = true; comp.insertBefore(bar, btn); btn.textContent = '➤'; btn.classList.add('rec');
    const tick = setInterval(() => { const s = Math.floor((Date.now() - t0) / 1000); lab.textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); if (s >= 180) btn.click(); }, 500);
    recState = { mr, stream, chunks, t0, bar, box, btn, tick, type: mr.mimeType || type || 'audio/webm' };
  }
  function cleanupRec() {
    if (!recState) return; const s = recState; recState = null; clearInterval(s.tick);
    s.stream.getTracks().forEach(t => t.stop()); s.bar.remove(); s.box.hidden = false; s.btn.classList.remove('rec'); s.btn.textContent = '🎤';
  }
  function cancelRec() { if (!recState) return; try { recState.mr.stop(); } catch (e) { } cleanupRec(); }
  function stopRec() {
    return new Promise(res => {
      const s = recState; if (!s) return res(null);
      s.mr.onstop = () => {
        const dur = Math.round((Date.now() - s.t0) / 1000); const blob = new Blob(s.chunks, { type: s.type }); cleanupRec();
        if (dur < 1 || !blob.size) { toast('الرسالة قصيرة قوي'); return res(null); }
        const ext = s.type.includes('mp4') ? 'm4a' : s.type.includes('ogg') ? 'ogg' : 'webm';
        res({ blob, dur, ext, type: s.type.split(';')[0] });
      };
      try { s.mr.stop(); } catch (e) { cleanupRec(); res(null); }
    });
  }

  // ---------- moderation ----------
  function blockUser(id, name) {
    menu2('تحظر ' + name + '؟', 'مش هيقدر يبعتلك ولا إنت تبعتله، ومش هيظهر في الدردشات.', 'حظر', async () => {
      const r = await api('/rest/v1/chat_blocks', { method: 'POST', body: JSON.stringify({ blocked: id }) });
      toast(r.ok ? 'اتحظر' : 'حصلت مشكلة'); show('chats');
    });
  }
  function menu2(title, text, label, fn) {
    const s = modal([h('h3', { text: title }), h('p', { text }), h('button', { class: 'btn red', text: label, on: { click: () => { s.remove(); fn(); } } }), h('button', { class: 'btn sec', text: 'إلغاء', on: { click: () => s.remove() } })], true);
  }
  function reportUser(id, name) {
    const why = h('textarea', { class: 'fld', placeholder: 'اكتب السبب (اختياري)', rows: 3, maxlength: 500 });
    const s = modal([h('h3', { text: 'إبلاغ عن ' + name }), h('p', { class: 'hint small', text: 'البلاغ بيتحفظ ويراجعه صاحب التطبيق يدويا.' }), why,
      h('button', { class: 'btn red', text: 'إرسال البلاغ', on: { click: async () => { const r = await api('/rest/v1/chat_reports', { method: 'POST', body: JSON.stringify({ reported: id, reason: why.value }) }); s.remove(); toast(r.ok ? 'اتبعت البلاغ. تقدر كمان تحظره.' : 'حصلت مشكلة'); } } }),
      h('button', { class: 'btn sec', text: 'إلغاء', on: { click: () => s.remove() } })], true);
  }
  function unfriend(id) {
    menu2('حذف الصداقة؟', 'الرسايل القديمة هتفضل، بس مش هتقدروا تتكلموا لحد ما تضيفوا بعض تاني.', 'حذف', async () => {
      await api('/rest/v1/chat_friends?or=(and(requester.eq.' + uid() + ',addressee.eq.' + id + '),and(requester.eq.' + id + ',addressee.eq.' + uid() + '))', { method: 'DELETE' });
      show('chats');
    });
  }

  // ---------- settings ----------
  async function settingsView() {
    const body = h('div', { class: 'body' });
    view.append(backBar('الإعدادات'), body);
    const pic = avatar(ME.avatar_path, 'big'); const file = h('input', { type: 'file', accept: 'image/*', hidden: true });
    file.onchange = async () => {
      const f0 = file.files[0]; if (!f0) return;
      try {
        const b = await shrink(f0); const p = ME.id + '/avatar-' + Date.now() + '.jpg';
        const r = await api('/storage/v1/object/chat-av/' + p, { method: 'POST', body: b, headers: { 'Content-Type': 'image/jpeg' } });
        if (!r.ok) return toast('مقدرناش نرفع الصورة');
        const old = ME.avatar_path;
        await api('/rest/v1/chat_profiles?id=eq.' + ME.id, { method: 'PATCH', body: JSON.stringify({ avatar_path: p }) });
        if (old) api('/storage/v1/object/chat-av/' + old, { method: 'DELETE', headers: { 'Content-Type': '' } });
        ME.avatar_path = p; pic.src = avUrl(p);
      } catch (e) { toast('الصورة دي مش مدعومة'); }
    };
    const nm = h('input', { class: 'fld', value: ME.name, maxlength: 40 });
    const ab = h('input', { class: 'fld', value: ME.about, maxlength: 100 });
    const bl = h('div');
    body.append(h('div', { class: 'pad center' }, pic, h('div', {}, h('button', { class: 'link', text: 'تغيير الصورة', on: { click: () => file.click() } })), file),
      h('div', { class: 'pad' }, h('small', { class: 'hint', text: 'الاسم' }), nm, h('small', { class: 'hint', text: 'الحالة' }), ab,
        h('button', { class: 'btn', text: 'حفظ', on: { click: async () => { const r = await api('/rest/v1/chat_profiles?id=eq.' + ME.id, { method: 'PATCH', body: JSON.stringify({ name: nm.value.trim() || ME.name, about: ab.value.trim() || ME.about }) }); if (r.ok) { ME.name = nm.value.trim() || ME.name; ME.about = ab.value.trim() || ME.about; } toast(r.ok ? 'اتحفظ' : 'حصلت مشكلة'); } } }),
        h('p', { class: 'hint small', text: 'رقمك: ' + pretty(ME.phone) + ' (مش متأكد منه التطبيق، مفيش كود SMS)' }),
        h('button', { class: 'btn sec', text: 'رابط الدعوة وإضافة صديق', on: { click: () => show('add') } }),
        h('h4', { text: 'المحظورين' }), bl,
        h('button', { class: 'btn sec', text: 'الخصوصية والقواعد', on: { click: () => window.open('privacy.html', '_blank') } }),
        h('button', { class: 'btn sec', text: 'تسجيل خروج', on: { click: async () => { save(null); ME = null; location.hash = ''; location.reload(); } } }),
        h('button', { class: 'btn red', text: 'حذف حسابي نهائيا', on: { click: delAccount } }),
        h('p', { class: 'hint small', text: 'النسخة 1.0. المكالمات مش موجودة في النسخة دي.' })));
    const bs = await jget('/rest/v1/chat_blocks?select=blocked&blocker=eq.' + uid());
    if (!bs.length) bl.append(h('p', { class: 'hint small', text: 'مفيش حد محظور.' }));
    else {
      const ps = await jget('/rest/v1/chat_profiles?select=id,name&id=in.(' + bs.map(b => b.blocked).join(',') + ')');
      // profiles of blocked users may be hidden by RLS; fall back to a generic label
      bs.forEach((b, i) => { const p = ps.find(x => x.id === b.blocked); bl.append(h('div', { class: 'row', style: 'padding:6px 0' }, h('div', { class: 'sp', text: p ? p.name : 'مستخدم محظور ' + (i + 1) }), h('button', { class: 'mini sec', text: 'فك الحظر', on: { click: async () => { await api('/rest/v1/chat_blocks?blocked=eq.' + b.blocked, { method: 'DELETE' }); show('settings'); } } }))); });
    }
  }
  function delAccount() {
    const go2 = h('button', { class: 'btn red', text: 'أيوه، امسح حسابي نهائيا' });
    const s = modal([h('h3', { text: '⚠️ تحذير قبل ما تمسح', style: 'color:#c0392b' }), h('p', { text: 'هيتمسح حسابك ورسايلك والصور والرسايل الصوتية اللي بعتّها، من عندك ومن عند صحابك. مفيش رجوع، ولازم تسجل من الأول لو رجعت.' }), go2, h('button', { class: 'btn sec', text: 'لأ، رجوع', on: { click: () => s.remove() } })], true);
    go2.onclick = async () => {
      go2.disabled = true; go2.textContent = 'بيمسح...';
      const a = await jget('/rest/v1/chat_messages?select=path&sender=eq.' + uid() + '&path=not.is.null');
      for (const x of a) await delObj(x.path);
      if (ME.avatar_path) await api('/storage/v1/object/chat-av/' + ME.avatar_path, { method: 'DELETE', headers: { 'Content-Type': '' } });
      const r = await rpc('chat_delete_account');
      if (r.ok) { save(null); location.hash = ''; location.reload(); } else { s.remove(); toast('حصلت مشكلة، جرّب تاني'); }
    };
  }

  // ---------- start ----------
  try { S = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { S = null; }
  const hm0 = (location.hash || '').match(/add=([a-z0-9]+)/i);
  if (hm0) sessionStorage.setItem('mc_add', hm0[1]);
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => { });
  window.addEventListener('hashchange', () => { if (ME && /add=/.test(location.hash)) boot(); });
  boot();
})();
