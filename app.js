(function () {
  const $ = id => document.getElementById(id);
  const C = window.CFG || {};
  const KEY = 'midochat_session';
  const BASE = location.origin + location.pathname.replace(/[^/]*$/, '');
  const DOMAIN = '@chat.midochat.app';
  let S = null, ME = null, tab = 'chats', timer = null, cur = null, recState = null;
  const blobCache = new Map();
  const view = $('view');
  const THEME_KEY = 'midochat_theme';
  const getTheme = () => { try { return localStorage.getItem(THEME_KEY) || 'dark'; } catch (e) { return 'dark'; } };
  const applyTheme = t => { document.documentElement.setAttribute('data-theme', t); const m = document.querySelector('meta[name=theme-color]'); if (m) m.setAttribute('content', t === 'light' ? '#ffffff' : '#000000'); };
  const setTheme = t => { try { localStorage.setItem(THEME_KEY, t); } catch (e) { } applyTheme(t); };

  // ---------- keep the installed app on the latest build ----------
  const APP_V = 75;
  (function versionCheck() {
    try {
      fetch('version.json?t=' + Date.now(), { cache: 'no-store' })
        .then(r => r.json())
        .then(j => {
          if (!j || !j.v) return;
          if (String(j.v) === String(APP_V)) return;
          const u = new URL(location.href);
          if (u.searchParams.get('v') === String(j.v)) return;
          u.searchParams.set('v', String(j.v));
          u.searchParams.set('t', Date.now());
          location.replace(u.toString());
        }).catch(() => { });
    } catch (e) { }
  })();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      try { if (sessionStorage.getItem('mc_sw_reload')) return; sessionStorage.setItem('mc_sw_reload', '1'); } catch (e) { }
      location.reload();
    });
  }
  async function forceUpdate() {
    toast('بنجدد النسخة...');
    try {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map(r => r.unregister()));
      const ks = await caches.keys();
      await Promise.all(ks.map(k => caches.delete(k)));
    } catch (e) { }
    const u = new URL(location.href);
    u.searchParams.set('t', Date.now());
    location.replace(u.toString());
  }

  function h(tag, props, ...kids) {
    const e = document.createElement(tag);
    Object.entries(props || {}).forEach(([k, v]) => {
      if (k === 'on') Object.entries(v).forEach(([n, f]) => e.addEventListener(n, f));
      else if (k === 'text') e.textContent = v;
      else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? '' : v);
    });
    kids.flat(Infinity).forEach(k => k != null && e.append(k));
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
  function authView() {
    stopPoll();
    const a = $('auth'); a.hidden = false; $('shell').hidden = true; a.textContent = '';
    const msg = h('p', { class: 'msg' });
    const go = h('button', { class: 'btn g', text: 'الدخول بحساب جوجل' });
    const codeBtn = h('button', { class: 'btn sec', text: 'عندي كود دخول من المتصفح', on: { click: async () => {
      const c = prompt('اكتب الكود اللي ظهرلك في المتصفح'); if (!c) return;
      const r = await fetch(C.url + '/rest/v1/rpc/chat_login_code_claim', { method: 'POST', headers: { apikey: C.key, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_code: c }) });
      if (!r.ok) return toast('الكود غلط أو انتهت صلاحيته');
      const rt = await r.json();
      if (typeof rt !== 'string' || !rt) return toast('الكود غلط أو انتهت صلاحيته');
      save({ refresh_token: rt, expires_at: 0 }); location.reload();
    } } });
    go.onclick = () => {
      const inApp = !!window.SnapNative;
      const red = inApp ? (location.origin + location.pathname.replace(/[^/]*$/, '') + 'auth.html') : location.origin + location.pathname;
      const url = C.url + '/auth/v1/authorize?provider=google&redirect_to=' + encodeURIComponent(red);
      if (inApp && window.SnapNative.openGoogle) { window.SnapNative.openGoogle(url); return; }
      location.href = url;
    };
    a.append(...[h('img', { class: 'logo', src: 'logo.svg', alt: '' }), h('h2', { class: 'center', text: 'Mido Chat Ali' }),
      h('p', { class: 'hint center', text: 'ادخل بحساب جوجل بتاعك' }), go, window.SnapNative ? codeBtn : null, msg,
      window.SnapNative ? null : h('a', { class: 'btn sec', style: 'display:block;text-align:center;text-decoration:none', href: 'https://github.com/mido-nour-tareeq/midochat/releases/latest/download/midochat.apk', text: 'حمّل التطبيق' }),
      window.SnapNative ? null : h('div', { class: 'warn', style: 'line-height:1.9' }, h('b', { text: 'للآيفون 📱' }), h('div', { text: '١. افتح الموقع في سفاري.' }), h('div', { text: '٢. دوس على زر المشاركة (المربع اللي فيه سهم لفوق).' }), h('div', { text: '٣. اختار «إضافة إلى الشاشة الرئيسية» ثم «إضافة».' }), h('div', { text: '٤. افتح Mido Chat Ali من الأيقونة اللي على الشاشة. كده بيشتغل زي التطبيق وبتوصلك الإشعارات.' })),
      h('div', { class: 'warn', text: 'التسجيل بحساب جوجل بس، عشان نتأكد إن الإيميل بتاعك. مفيش باسورد ومفيش كود SMS. بعد الدخول هتختار اسم مستخدم تقدر صحابك يضيفوك بيه.' }),
      h('p', { class: 'hint small center' }, 'بالدخول إنت موافق على ', h('a', { href: 'privacy.html', target: '_blank', text: 'الخصوصية والقواعد' }))]);
  }
  function pickSession() {
    const hp = new URLSearchParams((location.hash || '').replace(/^#/, ''));
    const at = hp.get('access_token');
    if (at) {
      const exp = parseInt(hp.get('expires_in') || '3600', 10);
      save({ access_token: at, refresh_token: hp.get('refresh_token'), expires_at: Math.floor(Date.now() / 1000) + exp, token_type: 'bearer' });
      history.replaceState(null, '', location.pathname + location.search);
      return true;
    }
    if (hp.get('error')) { history.replaceState(null, '', location.pathname); toast('مقدرناش ندخلك بجوجل. جرّب تاني.'); }
    return false;
  }
  async function newProfile(u) {
    const a = $('auth'); a.hidden = false; $('shell').hidden = true; a.textContent = '';
    const un = h('input', { class: 'fld', placeholder: 'اسم المستخدم (حروف إنجليزي وأرقام)', dir: 'ltr', maxlength: 20, autocomplete: 'username' });
    const nm = h('input', { class: 'fld', placeholder: 'اسمك اللي هيظهر لأصحابك', maxlength: 40 });
    const msg = h('p', { class: 'msg' });
    const go = h('button', { class: 'btn', text: 'كمّل' });
    go.onclick = async () => {
      const username = un.value.trim().toLowerCase();
      const name = nm.value.trim();
      if (!/^[a-z0-9_.]{3,20}$/.test(username)) { msg.textContent = 'اسم المستخدم 3-20 حرف إنجليزي أو أرقام أو _ .'; return; }
      if (!name) { msg.textContent = 'اكتب اسمك'; return; }
      go.disabled = true;
      const r = await api('/rest/v1/chat_profiles', { method: 'POST', body: JSON.stringify({ id: u.id, username, name }) });
      if (!r.ok) { go.disabled = false; msg.textContent = r.status === 409 ? 'اسم المستخدم ده محجوز. جرّب غيره.' : 'مقدرناش نحفظ البيانات. جرّب تاني.'; return; }
      boot();
    };
    a.append(h('img', { class: 'logo', src: 'logo.svg', alt: '' }), h('h2', { class: 'center', text: 'خطوة أخيرة' }),
      h('p', { class: 'hint center', text: 'اختار اسم مستخدم، صحابك هيضيفوك بيه أو برقم الدعوة.' }),
      un, nm, go, msg);
  }

  // ---------- boot ----------
  async function boot() {
    if (!S || !(await ensure())) { hideSplash(); return authView(); }
    const r = await api('/auth/v1/user');
    if (!r.ok) { save(null); hideSplash(); return authView(); }
    const u = await r.json();
    const p = await jget('/rest/v1/chat_profiles?select=*&id=eq.' + u.id);
    if (!p[0]) { hideSplash(); return newProfile(u); }
    ME = p[0]; $('auth').hidden = true; $('shell').hidden = false; hideSplash();
    const m = (location.hash || '').match(/add=([a-z0-9]+)/i);
    const pend = sessionStorage.getItem('mc_add') || (m && m[1]);
    sessionStorage.removeItem('mc_add');
    if (m) history.replaceState(null, '', location.pathname);
    if (pend) show('add', pend); else show('chats');
    try { startCallWatch(); } catch (e) { }
    try { startMsgWatch(); } catch (e) { }
  }
  const hideSplash = () => {
    const sp = $('splash');
    if (sp) { sp.classList.add('out'); sp.style.display = 'none'; }
    try { if (window.__mcReady) window.__mcReady(); } catch (e) { }
  };

  function stopPoll() { clearInterval(timer); timer = null; if (recState) { cancelRec(); } }
  function poll(fn, ms) { stopPoll(); fn(); timer = setInterval(fn, ms); }

  // ---------- main list screens ----------
  function show(t, arg) {
    cur = null; tab = t; stopPoll(); view.textContent = '';
    if (t === 'chats' || t === 'req') return mainView();
    if (t === 'add') return addView(arg);
    if (t === 'settings') return settingsView();
    if (t === 'faith') return faithView();
    if (t === 'news') return newsView();
    if (t === 'videos') return videosView();
    if (t === 'interests') return interestsView(!!arg);
    if (t === 'chat') return chatView(arg);
    if (t === 'ai') return aiView();
    if (t === 'group') return chatView(Object.assign({ is_group: true }, arg));
    if (t === 'newgroup') return newGroupView();
    if (t === 'people') return peopleView();
    if (t === 'quran') return quranView();
    if (t === 'admin') return adminView();
    if (t === 'watch') return watchView();
    if (t === 'live') return liveView();
  }
  let reqCount = 0;
  function topBar() {
    return h('div', { class: 'top' }, h('h1', { text: 'Mido Chat Ali' }),
      h('button', { text: '＋', title: 'جديد', on: { click: () => menu([['الناس (كل المستخدمين)', () => show('people')], ['إضافة صديق بكود أو يوزر', () => show('add')], ['مجموعة جديدة', () => show('newgroup')]]) } }));
  }
  function bottomNav() {
    const ICON = {
      chats: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9 9 0 0 1-3.6-.7L3 21l1.9-5a8.2 8.2 0 0 1-.9-3.7 8.4 8.4 0 0 1 8.4-8.3A8.4 8.4 0 0 1 21 11.5z"/></svg>',
      req: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.4"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M17 8.5a3 3 0 0 1 0 6"/><path d="M18.5 20a5.5 5.5 0 0 0-3-4.9"/></svg>',
      videos: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10 9.5l5 2.5-5 2.5z"/></svg>',
      live: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="6" width="19" height="12" rx="3"/><path d="M8 21h8"/><circle cx="12" cy="12" r="1.6"/><path d="M9.2 9.6a3.6 3.6 0 0 0 0 4.8M14.8 9.6a3.6 3.6 0 0 1 0 4.8"/></svg>',
      news: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h13v14H6a2 2 0 0 1-2-2z"/><path d="M17 8h3v9a2 2 0 0 1-2 2h-1"/><path d="M7 8h7M7 12h7M7 16h4"/></svg>',
      settings: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2 2 2 0 1 1-4 0 1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3 15a2 2 0 1 1 0-4 1.7 1.7 0 0 0 1.5-2.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 10 4a2 2 0 1 1 4 0 1.7 1.7 0 0 0 2.9 1.5l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1A1.7 1.7 0 0 0 21 11a2 2 0 1 1 0 4z"/></svg>'
    };
    const btn = (id, label, extra) => { const b = h('button', { class: tab === id ? 'on' : '', on: { click: () => show(id) } }, label, extra || null); const i = h('span', { class: 'i' }); i.innerHTML = ICON[id]; b.prepend(i); return b; };
    return h('div', { class: 'bnav' }, btn('chats', 'الدردشات'), btn('live', 'بث مباشر'), btn('news', 'أخبار'), btn('videos', 'فيديوهات'), btn('req', 'الطلبات', h('span', { class: 'b', id: 'rb', hidden: true })), btn('settings', 'الإعدادات'));
  }
  function mainView() {
    const body = h('div', { class: 'body' });
    view.append(topBar(), body, bottomNav());
    if (tab === 'chats') {
      const fabBtn = h('button', { class: 'fab', title: 'محادثة جديدة', 'aria-label': 'محادثة جديدة', on: { click: () => show('people') } });
      fabBtn.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14"/><path d="M5 12h14"/></svg>';
      body.append(fabBtn);
    }
    const holder = h('div'); body.prepend(holder);
    if (tab === 'chats') { const sh = h('div'); body.prepend(sh); statusStrip(sh); }
    poll(async () => {
      if (tab === 'chats') await loadChats(holder); else await loadReqs(holder);
    }, 4000);
  }
  function setBadge() { const b = $('rb'); if (b) { b.hidden = !reqCount; b.textContent = reqCount; } }
  const getPins = () => { try { return JSON.parse(localStorage.getItem('mc_pins') || '[]'); } catch (e) { return []; } };
  const togglePin = k => { const a = getPins(); const i = a.indexOf(k); if (i >= 0) a.splice(i, 1); else a.push(k); localStorage.setItem('mc_pins', JSON.stringify(a)); toast(i >= 0 ? 'اتشالت من المثبتة' : 'اتثبتت فوق'); };
  async function loadChats(holder) {
    const r = await rpc('chat_overview'); if (!r.ok) return;
    const list = await r.json();
    const gr = await rpc('chat_group_overview'); const glist = gr.ok ? await gr.json() : [];
    const inc = await jget('/rest/v1/chat_friends?select=id&status=eq.pending&addressee=eq.' + uid());
    reqCount = inc.length; setBadge();
    const box = h('div');
    if (!list.length && !glist.length) box.append(h('div', { class: 'empty' }, h('div', { text: '💬', style: 'font-size:3rem' }), h('p', { text: 'لسه معندكش أصحاب. دوس ＋ وابعت طلب صداقة لأي حد من قائمة الناس.' })));
    box.append(h('div', { class: 'row', on: { click: () => show('ai') } }, h('div', { class: 'av aiav', text: '🤖' }),
      h('div', { class: 'sp' }, h('b', { text: 'AI Mido' }), h('div', { class: 'sub', text: 'مساعدك الذكي. اسأله في أي حاجة' }))));
    box.append(h('div', { class: 'row', on: { click: () => show('watch') } }, h('div', { class: 'av aiav', text: '🍿' }),
      h('div', { class: 'sp' }, h('b', { text: 'متابعة' }), h('div', { class: 'sub', text: 'قايمة المسلسلات المصرية اللي بتتابعها' }))));
    const pins = getPins();
    const all = list.map(c => ({ c, t: c.last_at || '' })).concat(glist.map(g => ({ g, t: g.last_at || '' })))
      .sort((x, y) => { const px = pins.indexOf(x.g ? x.g.id : (x.c.friend_id || x.c.id)) >= 0 ? 1 : 0, py = pins.indexOf(y.g ? y.g.id : (y.c.friend_id || y.c.id)) >= 0 ? 1 : 0; if (px !== py) return py - px; return (y.t > x.t ? 1 : -1); });
    all.forEach(({ c, g }) => {
      if (g) {
        const gs = g.last_at && g.last_body !== null && g.last_kind ? ((g.last_sender ? g.last_sender + ': ' : '') + (g.last_kind === 'image' ? '📷 صورة' : g.last_kind === 'voice' ? '🎤 رسالة صوتية' : g.last_kind === 'sticker' ? '😊 ملصق' : g.last_body)) : 'مجموعة جديدة';
        box.append(h('div', { class: 'row', on: { click: () => show('group', g) } }, h('div', { class: 'av aiav', text: '👥' }), h('div', { class: 'sp' }, h('b', { text: (pins.indexOf(g.id) >= 0 ? '📌 ' : '') + g.name }), h('div', { class: 'sub', text: gs })),
          h('div', { class: 'meta' }, h('div', { text: g.last_kind ? listTime(g.last_at) : '' }), g.unread ? h('span', { class: 'u', text: g.unread }) : null)));
        return;
      }
      let sub = c.last_at ? (c.last_kind === 'image' ? '📷 صورة' : c.last_kind === 'voice' ? '🎤 رسالة صوتية' : c.last_kind === 'sticker' ? '😊 ملصق' : c.last_body) : 'ابدأ المحادثة';
      const tick = c.last_at && c.last_mine ? h('span', { class: 'k', style: 'color:' + (c.last_read ? '#53bdeb' : '#8696a0'), text: c.last_read ? '✓✓ ' : '✓ ' }) : null;
      box.append(h('div', { class: 'row', on: { click: () => show('chat', c) } }, avatar(c.avatar_path),
        h('div', { class: 'sp' }, h('b', { text: (pins.indexOf(c.friend_id || c.id) >= 0 ? '📌 ' : '') + c.name }), h('div', { class: 'sub' }, tick, sub)),
        h('div', { class: 'meta' }, h('div', { text: c.last_at ? listTime(c.last_at) : '' }), c.unread ? h('span', { class: 'u', text: c.unread }) : null)));
    });
    if (box.innerHTML !== holder._sig) { holder._sig = box.innerHTML; holder.replaceChildren(...box.childNodes); }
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
    const inp = h('input', { class: 'fld', placeholder: 'اسم المستخدم أو رقم الدعوة', dir: 'ltr', autocapitalize: 'none' });
    const res = h('div');
    const btn = h('button', { class: 'btn', text: 'بحث' });
    async function find(q) {
      res.textContent = '...';
      const r = await rpc('chat_find', { q }); const l = r.ok ? await r.json() : [];
      res.textContent = '';
      if (!l[0]) { res.append(h('p', { class: 'msg', text: 'مفيش حد بالاسم أو الرقم ده. اتأكد منه أو ابعتله رابط الدعوة.' })); return; }
      const u = l[0];
      const lbl = { me: 'ده حسابك إنت', blocked: 'مش متاح', friends: 'صاحبك بالفعل', sent: 'طلبك مستني الرد', received: 'ده بعتلك طلب. روح تبويب الطلبات.', none: '' }[u.rel];
      const act = u.rel === 'none' ? h('button', { class: 'btn', text: 'إرسال طلب صداقة', on: { click: async function () {
        this.disabled = true;
        const r2 = await api('/rest/v1/chat_friends', { method: 'POST', body: JSON.stringify({ addressee: u.id }) });
        if (r2.ok) { toast('اتبعت طلب الصداقة'); show('req'); } else { toast('مقدرناش نبعت الطلب'); this.disabled = false; }
      } } }) : h('p', { class: 'hint center', text: lbl });
      res.append(h('div', { class: 'center', style: 'margin-top:18px' }, avatar(u.avatar_path, 'big'), h('h3', { text: u.name }), h('p', { class: 'hint', text: u.about }), act));
    }
    btn.onclick = () => { const q = inp.value.trim(); if (q.length < 3) { toast('اكتب اسم المستخدم أو رقم الدعوة'); return; } find(q); };
    const link = BASE + '#add=' + ME.code;
    body.append(inp, btn, res, h('hr', { style: 'border:0;border-top:1px solid #eee;margin:22px 0' }),
      h('b', { text: 'ابعت رابط الدعوة بتاعك لصحابك' }), h('p', { class: 'hint small', text: 'لما صاحبك يفتح الرابط ويسجل، هيقدر يبعتلك طلب صداقة.' }),
      h('input', { class: 'fld', value: link, readonly: true, dir: 'ltr', on: { focus: e => e.target.select() } }),
      h('button', { class: 'btn sec', text: 'مشاركة / نسخ الرابط', on: { click: async () => {
        try { if (navigator.share) { await navigator.share({ title: 'Mido Chat Ali', text: 'ضيفني على Mido Chat Ali', url: link }); return; } } catch (e) { return; }
        try { await navigator.clipboard.writeText(link); toast('اتنسخ الرابط'); } catch (e) { toast('انسخ الرابط من الخانة'); }
      } } }));
    if (code) { inp.value = ''; find(String(code).toLowerCase()); }
  }

  // ---------- chat ----------
  async function media(path, bucket) {
    const k = bucket + '/' + path; if (blobCache.has(k)) return blobCache.get(k);
    const r = await api('/storage/v1/object/authenticated/' + bucket + '/' + path, { headers: { 'Content-Type': '' } });
    if (!r.ok) return null; const u = URL.createObjectURL(await r.blob()); blobCache.set(k, u); return u;
  }
  function chatView(f) {
    const G = !!f.is_group, gid = f.group_id; cur = G ? null : (f.friend_id || f.id); const fname = f.name, fav = f.avatar_path;
    const members = {}; let myAdmin = false;
    const ghKey = 'mc_gh_' + gid; const ghGet = () => { try { return JSON.parse(localStorage.getItem(ghKey) || '[]'); } catch (e) { return []; } };
    const msgs = h('div', { class: 'msgs' });
    const wrap = h('div', { id: 'chatbg', class: 'wa', style: 'flex:1;display:flex;flex-direction:column;min-height:0' }, msgs);
    const ta = h('textarea', { rows: 1, placeholder: 'اكتب رسالة' });
    const sendBtn = h('button', { class: 'send', text: '🎤' });
    const fileIn = h('input', { type: 'file', accept: 'image/*', hidden: true });
    const STICKERS = ['smile', 'laugh', 'love', 'sad', 'angry', 'sleepy', 'wow', 'cool', 'ok'];
    const stkPanel = h('div', { class: 'stkpanel', hidden: true });
    STICKERS.forEach(id => stkPanel.append(h('button', { class: 'stkbtn', on: { click: () => sendSticker(id) } }, h('img', { src: 'stickers/' + id + '.png', alt: id, loading: 'lazy' }) )));
    const stkBtn = h('button', { class: 'ic', text: '😊', title: 'ملصقات', on: { click: () => { stkPanel.hidden = !stkPanel.hidden; } } });
    const box = h('div', { class: 'box' }, ta, stkBtn, h('button', { class: 'ic', text: '📎', on: { click: () => fileIn.click() } }));
    const comp = h('div', { class: 'comp wa-comp', style: 'flex-direction:column;align-items:stretch' }, stkPanel, h('div', { style: 'display:flex;align-items:flex-end;gap:6px' }, box, sendBtn), fileIn);
    const tsub = h('div', { class: 'hint small', style: 'height:1em;font-size:.75rem' });
    const menuBtn = h('button', { text: '⋮', on: { click: () => {
      const pk = G ? gid : cur, pinned = getPins().indexOf(pk) >= 0, items = [];
      if (G) { items.push(['أعضاء المجموعة', showMembers]); items.push(['إضافة أعضاء', addMembers]); if (myAdmin || admNow()) items.push(['اسم المجموعة', renameGroup]); }
      items.push([pinned ? 'إلغاء التثبيت' : 'تثبيت المحادثة', () => { togglePin(pk); show('chats'); }]);
      items.push(['تغيير الخلفية', () => wallPicker()]);
      if (G) items.push(['مغادرة المجموعة', () => menu2('تغادر المجموعة؟', 'مش هتقدر تشوف رسايلها تاني.', 'مغادرة', async () => { await rpc('chat_group_leave', { gid }); show('chats'); }), true]);
      else items.push(['حظر ' + fname, () => blockUser(cur, fname), true], ['إبلاغ عن ' + fname, () => reportUser(cur, fname), true], ['حذف الصداقة', () => unfriend(cur), true]);
      menu(items);
    } } });
    const callBtns = G ? null : h('div', { style: 'display:flex;gap:0' },
      h('button', { text: '📞', title: 'مكالمة صوتية', on: { click: () => startCall(cur, 'voice', fname, fav) } }));
    view.append(h('div', { class: 'top wa-top' }, h('button', { text: '→', on: { click: () => show('chats') } }), (G ? h('div', { class: 'av aiav', text: '👥' }) : avatar(fav, '')), h('div', { style: 'flex:1;min-width:0' }, h('h1', { text: fname, style: 'font-size:1.05rem' }), tsub), callBtns, menuBtn), wrap, comp);
    wallApply(wrap);
    view.querySelector('.top .av').style.cssText = 'width:38px;height:38px';
    const upd = () => { sendBtn.textContent = ta.value.trim() ? '➤' : '🎤'; ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 110) + 'px'; };
    let lastTyp = 0;
    ta.addEventListener('input', () => { upd(); if (!G && ta.value.trim() && Date.now() - lastTyp > 2500) { lastTyp = Date.now(); api('/rest/v1/chat_typing', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ to_id: cur, at: new Date().toISOString() }) }).catch(() => { }); } });
    async function typingCheck() {
      if (G) return;
      try {
        const r = await api('/rest/v1/chat_typing?select=at&user_id=eq.' + cur + '&to_id=eq.' + uid()); if (!r.ok) return;
        const l = await r.json(); const srv = Date.parse(r.headers.get('date') || '') || Date.now();
        tsub.textContent = l[0] && srv - Date.parse(l[0].at) < 5000 ? 'بيكتب...' : '';
      } catch (e) { }
    }
    async function loadMembers() {
      const r = await rpc('chat_group_members_list', { gid }); if (!r.ok) return; const l = await r.json();
      l.forEach(p => { members[p.id] = p; }); myAdmin = !!(members[uid()] && members[uid()].role === 'admin'); isAdmin(); tsub.textContent = l.length + ' عضو';
    }
    function showMembers() {
      const adm = myAdmin || admNow(), me = uid();
      const s = modal([h('h3', { text: 'أعضاء المجموعة' }),
        Object.values(members).map(p => h('div', { class: 'row', style: 'cursor:default' }, avatar(p.avatar_path),
          h('div', { class: 'sp' }, h('b', { text: p.name }), p.role === 'admin' ? h('div', { class: 'sub', text: 'مشرف' }) : null),
          adm && p.id !== me ? h('button', { class: 'mini sec', text: p.role === 'admin' ? 'شيل الإشراف' : 'خليه مشرف', on: { click: async () => {
            const r = await rpc('chat_group_set_role', { p_gid: gid, p_target: p.id, p_role: p.role === 'admin' ? 'member' : 'admin' });
            const ok = r.ok && (await r.json()) === true;
            toast(ok ? 'اتغير' : 'مقدرناش'); if (ok) { p.role = p.role === 'admin' ? 'member' : 'admin'; s.remove(); showMembers(); }
          } } }) : null,
          adm && p.id !== me ? h('button', { class: 'mini sec', text: 'شيل', on: { click: () => menu2('تشيل ' + p.name + '؟', 'هيخرج من المجموعة ومش هيشوف رسايلها.', 'شيله', async () => {
            const r = await rpc('chat_group_remove', { p_gid: gid, p_target: p.id });
            const ok = r.ok && (await r.json()) === true;
            toast(ok ? 'اتشال' : 'مقدرناش'); if (ok) { delete members[p.id]; s.remove(); showMembers(); }
          }) } }) : null)),
        adm ? h('p', { class: 'hint small', style: 'padding:12px;text-align:center', text: 'إنت مشرف المجموعة: تقدر تشيل أعضاء وتدي إشراف.' }) : null,
        h('button', { class: 'btn sec', text: 'إغلاق', on: { click: () => s.remove() } })]);
    }
    function renameGroup() {
      const inp = h('input', { class: 'fld', value: fname, maxlength: 50 });
      const go = h('button', { class: 'btn', text: 'حفظ الاسم' });
      const s = modal([h('h3', { text: 'اسم المجموعة' }), inp, go, h('button', { class: 'btn sec', text: 'إلغاء', on: { click: () => s.remove() } })], true);
      go.onclick = async () => {
        const n = inp.value.trim(); if (!n) return toast('اكتب اسم');
        go.disabled = true;
        const r = await rpc('chat_group_rename', { p_gid: gid, p_name: n });
        const ok = r.ok && (await r.json()) === true;
        s.remove(); toast(ok ? 'الاسم اتغير' : 'مقدرناش نغير الاسم');
        if (ok) show('chats');
      };
    }
    async function addMembers() {
      const fr = await (await rpc('chat_overview')).json(); const cand = fr.filter(x => !members[x.friend_id]); const pick = new Set();
      if (!cand.length) return toast('كل أصحابك موجودين في المجموعة');
      const s = modal([h('h3', { text: 'إضافة أعضاء' }), cand.map(x => h('label', { class: 'row' }, avatar(x.avatar_path), h('div', { class: 'sp' }, h('b', { text: x.name })), h('input', { type: 'checkbox', on: { change: e => e.target.checked ? pick.add(x.friend_id) : pick.delete(x.friend_id) } }))),
        h('button', { class: 'btn', text: 'إضافة', on: { click: async () => { if (!pick.size) return; await rpc('chat_group_add', { gid, ids: [...pick] }); s.remove(); await loadMembers(); toast('اتضافوا'); } } }), h('button', { class: 'btn sec', text: 'إلغاء', on: { click: () => s.remove() } })]);
    }
    if (G) loadMembers();
    let lastKey = '';
    const hid = new Set(); let hidLoaded = false;
    async function load() {
      if (!hidLoaded) { if (G) ghGet().forEach(x => hid.add(x)); else (await jget('/rest/v1/chat_hidden?select=msg_id&limit=2000')).forEach(x => hid.add(x.msg_id)); hidLoaded = true; }
      typingCheck();
      const q = '/rest/v1/chat_messages?select=*&or=(and(sender.eq.' + uid() + ',recipient.eq.' + cur + '),and(sender.eq.' + cur + ',recipient.eq.' + uid() + '))&order=id.desc&limit=100';
      const l = (await jget(G ? '/rest/v1/chat_group_messages?select=*&group_id=eq.' + gid + '&order=id.desc&limit=100' : q)).reverse().filter(m => !hid.has(m.id));
      let rl = []; if (l.length) rl = await jget('/rest/v1/chat_reactions?select=msg_id,user_id,emoji&scope=eq.' + (G ? 'group' : 'dm') + '&msg_id=in.(' + l.map(m => m.id).join(',') + ')');
      Object.keys(rx).forEach(k => delete rx[k]); rl.forEach(x => (rx[x.msg_id] = rx[x.msg_id] || []).push(x));
      const key = l.map(m => m.id + ':' + (m.read_at ? 1 : 0) + ':' + (rx[m.id] || []).map(x => x.user_id.slice(0, 4) + x.emoji).join('')).join(',');
      if (key === lastKey) return; lastKey = key;
      const atBottom = msgs.scrollHeight - msgs.scrollTop - msgs.clientHeight < 120 || !msgs.childElementCount;
      msgs.textContent = ''; let day = '';
      if (!l.length) msgs.append(h('div', { class: 'chatempty' }, h('div', { class: 'e', text: '👋' }), h('div', { text: G ? 'ابدأ الكلام مع المجموعة' : 'ابدأ الكلام، مفيش رسايل هنا لسه' })));
      let prev = null;
      for (const m of l) {
        const d = dayLabel(m.created_at); if (d !== day) { day = d; msgs.append(h('div', { class: 'day', text: d })); prev = null; }
        const b = bubble(m);
        const newGroup = !prev || prev.sender !== m.sender || (new Date(m.created_at) - new Date(prev.created_at)) > 300000;
        if (newGroup) b.classList.add('first');
        prev = m;
        msgs.append(b);
      }
      if (atBottom) msgs.scrollTop = msgs.scrollHeight;
      if (G) rpc('chat_group_mark_read', { gid }); else if (l.some(m => m.sender === cur && !m.read_at)) rpc('chat_mark_read', { fid: cur });
    }
    async function sendSticker(id) {
      stkPanel.hidden = true;
      const payload = G ? { group_id: gid, kind: 'sticker', body: id } : { recipient: cur, kind: 'sticker', body: id };
      const r = await api(G ? '/rest/v1/chat_group_messages' : '/rest/v1/chat_messages', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(payload) });
      if (!r.ok) return toast('مقدرناش نبعت الملصق');
      lastKey = ''; load();
    }
    function bubble(m) {
      const mine = m.sender === uid();
      const b = h('div', { class: 'bub ' + (mine ? 'me' : 'them') });
      if (G && !mine) b.append(h('div', { style: 'font-size:.78rem;font-weight:700;opacity:.85', text: (members[m.sender] && members[m.sender].name) || 'عضو' }));
      if (m.kind === 'sticker') {
        b.className = 'bub ' + (mine ? 'me' : 'them') + ' stkbub';
        b.append(h('img', { class: 'stk', src: 'stickers/' + m.body + '.png', alt: 'ملصق' }));
      } else if (m.kind === 'image') {
        const im = h('img', { class: 'pic', alt: '' }); b.append(im);
        media(m.path, 'chat').then(u => { if (u) { im.src = u; im.onclick = () => { const v = h('div', { class: 'viewer' }, h('img', { src: u }), h('button', { text: '✕', on: { click: () => v.remove() } })); document.body.append(v); }; } });
        if (m.body) b.append(h('div', { text: m.body }));
      } else if (m.kind === 'voice') {
        const pb = h('button', { class: 'vp', text: '▶' }), fill = h('i'), lab = h('span', { class: 'vt', text: fmtDur(m.dur || 0) });
        let rate = 1;
        const sp = h('button', { class: 'vsp', text: '1x' });
        const track = h('div', { class: 'vbar' }, fill); let au = null;
        pb.onclick = async () => {
          if (au && !au.paused) { au.pause(); pb.textContent = '▶'; return; }
          if (!au) {
            const u = await media(m.path, 'chat'); if (!u) return toast('مقدرناش نحمل الرسالة');
            au = new Audio(u);
            au.ontimeupdate = () => { const d = m.dur || au.duration || 1; fill.style.width = Math.min(100, au.currentTime / d * 100) + '%'; lab.textContent = fmtDur(au.currentTime); };
            au.onended = () => { pb.textContent = '▶'; fill.style.width = '0'; lab.textContent = fmtDur(m.dur || 0); };
          }
          try { await au.play(); pb.textContent = '⏸'; } catch (e) { toast('الجهاز ده مش قادر يشغل الرسالة الصوتية دي'); }
        };
        sp.onclick = () => { const rates = [1, 1.5, 2]; rate = rates[(rates.indexOf(rate) + 1) % 3]; sp.textContent = rate + 'x'; if (au) au.playbackRate = rate; };
        const who = !mine ? avatar(G ? (members[m.sender] && members[m.sender].avatar_path) : (cur && cur.avatar_path), 'vav') : null;
        b.append(h('div', { class: 'vrow' }, who, pb, track, lab, sp));
      } else b.append(h('div', { text: m.body }));
      const t = h('div', { class: 't' }, hm(m.created_at));
      if (mine && !G) t.append(h('span', { class: 'k' + (m.read_at ? ' r' : ''), text: m.read_at ? '✓✓' : '✓' }));
      b.append(t);
      if ((rx[m.id] || []).length) { const cnt = {}; rx[m.id].forEach(x => cnt[x.emoji] = (cnt[x.emoji] || 0) + 1); b.append(h('div', { class: 'rchips' }, Object.entries(cnt).map(([e, n]) => h('span', { text: e + (n > 1 ? ' ' + n : '') })))); }
      b.addEventListener('dblclick', () => { const me = (rx[m.id] || []).find(x => x.user_id === uid()); if (!me || me.emoji !== '❤️') react(m, '❤️'); });
      b.addEventListener('contextmenu', e => { e.preventDefault(); delMsg(m); });
      { let tm; b.addEventListener('touchstart', () => { tm = setTimeout(() => delMsg(m), 600); }); b.addEventListener('touchend', () => clearTimeout(tm)); b.addEventListener('touchmove', () => clearTimeout(tm)); }
      return b;
    }
    const rx = {};
    async function react(m, em, remove) {
      const mine = (rx[m.id] || []).find(x => x.user_id === uid());
      const sc = G ? 'group' : 'dm';
      if (remove) await api('/rest/v1/chat_reactions?scope=eq.' + sc + '&msg_id=eq.' + m.id + '&user_id=eq.' + uid(), { method: 'DELETE' });
      else await api('/rest/v1/chat_reactions', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ scope: sc, msg_id: m.id, emoji: em }) });
      lastKey = ''; load();
    }
    function delMsg(m) {
      const items = [['حذف عندي بس', async () => { if (G) { hid.add(m.id); try { localStorage.setItem(ghKey, JSON.stringify([...hid])); } catch (e) { } } else await api('/rest/v1/chat_hidden', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify({ msg_id: m.id }) }); hid.add(m.id); lastKey = ''; load(); }, true]];
      if (m.sender === uid() || (G && (myAdmin || admNow()))) items.unshift(['حذف للجميع', async () => { if (m.path && m.sender === uid()) await delObj(m.path); await api('/rest/v1/' + (G ? 'chat_group_messages' : 'chat_messages') + '?id=eq.' + m.id, { method: 'DELETE' }); lastKey = ''; load(); }, true]);
      const myR = (rx[m.id] || []).find(x => x.user_id === uid());
      if (myR) items.unshift(['إزالة تفاعلي ' + myR.emoji, () => react(m, myR.emoji, true)]);
      const row = h('div', { class: 'reacts' }, ['👍', '❤️', '😂', '😮', '😢', '🙏'].map(em => h('button', { text: em, on: { click: () => { s.remove(); react(m, em); } } })));
      const s = modal([row, items.map(([t, f, red]) => h('button', { class: 'opt' + (red ? ' red' : ''), text: t, on: { click: () => { s.remove(); f && f(); } } })), h('button', { class: 'opt', text: 'إلغاء', on: { click: () => s.remove() } })]);
    }
    async function sendRow(row) {
      const r = await api(G ? '/rest/v1/chat_group_messages' : '/rest/v1/chat_messages', { method: 'POST', body: JSON.stringify(Object.assign(G ? { group_id: gid } : { recipient: cur }, row)) });
      if (!r.ok) { toast('مقدرناش نبعت. ممكن تكون محظور أو الصداقة اتمسحت.'); return false; }
      if (!G) pushSend(cur, row.kind, row.body); lastKey = ''; await load(); msgs.scrollTop = msgs.scrollHeight; return true;
    }
    async function sendText() { const t = ta.value.trim(); if (!t) return; ta.value = ''; upd(); await sendRow({ kind: 'text', body: t.slice(0, 2000) }); }
    async function upload(blob, ext, ctype) {
      const path = uid() + '/' + Date.now() + '-' + Math.random().toString(36).slice(2, 7) + '.' + ext;
      const r = await api('/storage/v1/object/chat/' + path, { method: 'POST', body: blob, headers: { 'Content-Type': ctype, 'x-upsert': 'false' } });
      return r.ok ? path : null;
    }
    fileIn.onchange = async () => {
      const f0 = fileIn.files[0]; fileIn.value = ''; if (!f0) return;
      let blob; try { blob = await shrink(f0); } catch (e) { return toast('الصورة دي مش مدعومة'); }
      const url = URL.createObjectURL(blob);
      const cap = h('input', { class: 'fld', placeholder: 'اكتب تعليق (اختياري)', maxlength: 300 });
      const go = h('button', { class: 'btn', text: 'إرسال ➤' });
      const s = modal([h('img', { src: url, style: 'max-width:100%;max-height:50vh;display:block;margin:0 auto;border-radius:10px' }), cap, go, h('button', { class: 'btn sec', text: 'إلغاء', on: { click: () => { URL.revokeObjectURL(url); s.remove(); } } })], true);
      go.onclick = async () => {
        go.disabled = true; go.textContent = 'بيتبعت...';
        const p = await upload(blob, 'jpg', 'image/jpeg'); URL.revokeObjectURL(url);
        if (!p) { s.remove(); return toast('مقدرناش نرفع الصورة'); }
        s.remove();
        if (!(await sendRow({ kind: 'image', path: p, body: cap.value.trim().slice(0, 300) }))) await delObj(p);
      };
    };
    sendBtn.style.touchAction = 'none'; sendBtn.style.userSelect = 'none'; sendBtn.style.webkitUserSelect = 'none'; sendBtn.style.webkitTouchCallout = 'none';
    sendBtn.addEventListener('contextmenu', e => e.preventDefault());
    let held = false, sx = 0, sy = 0, away = false, tdown = 0;
    async function finishRec() {
      const r = await stopRec(); if (!r) return;
      const p = await upload(r.blob, r.ext, r.type); if (!p) return toast('مقدرناش نرفع الرسالة الصوتية');
      if (!(await sendRow({ kind: 'voice', path: p, dur: r.dur }))) await delObj(p);
    }
    const recCtl = { send: () => finishRec(), cancel: () => cancelRec() };
    sendBtn.addEventListener('click', () => { if (ta.value.trim()) sendText(); });
    sendBtn.addEventListener('pointerdown', async e => {
      if (ta.value.trim() || recState) return;
      held = true; away = false; sx = e.clientX; sy = e.clientY; tdown = Date.now();
      try { e.preventDefault(); } catch (x) { }
      await startRec(sendBtn, box, ta, comp, recCtl);
    });
    const onMove = e => {
      if (!held || !recState || recState.locked) return;
      const far = Math.hypot(e.clientX - sx, e.clientY - sy) > 90;
      if (far !== away) {
        away = far;
        const h0 = recState.hint; if (h0) { h0.textContent = far ? 'سيبه هنا للإلغاء' : 'اسحب بعيد للإلغاء'; h0.style.color = far ? '#e74c3c' : ''; }
      }
    };
    const onUp = async () => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      if (!held) return; held = false;
      if (!recState) return;
      if (recState.locked) return;
      if (away) { cancelRec(); return; }
      if (Date.now() - tdown < 700) { cancelRec(); toast('اضغط مطولاً وسيب عشان يتبعت، أو اقفل 🔒 وسيبها تسجل'); return; }
      await finishRec();
    };
    sendBtn.addEventListener('pointerdown', () => {
      document.addEventListener('pointermove', onMove);
      document.addEventListener('pointerup', onUp);
    });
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

  // ---------- wallpaper ----------
  const WALLS = [['', 'الافتراضي'], ['#0b141a', 'أسود'], ['#1f2c34', 'رمادي غامق'], ['#0d3b2e', 'أخضر غامق'], ['#1a2a4a', 'أزرق غامق'], ['#3a1f2b', 'نبيتي'], ['#efeae2', 'فاتح'], ['#d9e7f2', 'سماوي']];
  const wallGet = () => { try { return localStorage.getItem('mc_wall') || ''; } catch (e) { return ''; } };
  function wallApply(el) {
    const w = wallGet(); if (!el) return;
    el.style.backgroundImage = ''; el.style.backgroundColor = ''; el.style.backgroundSize = '';
    if (!w) return;
    if (w.startsWith('data:')) { el.style.backgroundImage = 'url(' + w + ')'; el.style.backgroundSize = 'cover'; el.style.backgroundPosition = 'center'; }
    else el.style.backgroundColor = w, el.style.backgroundImage = 'none';
  }
  function wallPicker(after) {
    const set = v => { try { localStorage.setItem('mc_wall', v); } catch (e) { toast('الصورة كبيرة قوي'); } wallApply($('chatbg')); after && after(); };
    const file = h('input', { type: 'file', accept: 'image/*', hidden: true });
    const grid = h('div', { style: 'display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:10px 0' });
    WALLS.forEach(([c, n]) => grid.append(h('button', { title: n, style: 'height:54px;border-radius:10px;border:2px solid var(--line);background:' + (c || 'repeating-linear-gradient(45deg,#888,#888 4px,#555 4px,#555 8px)'), on: { click: () => { set(c); s.remove(); } } })));
    file.onchange = async () => {
      const f0 = file.files[0]; if (!f0) return;
      try {
        const bmp = await createImageBitmap(f0); const sc = Math.min(1, 900 / Math.max(bmp.width, bmp.height)); const c = document.createElement('canvas');
        c.width = Math.round(bmp.width * sc); c.height = Math.round(bmp.height * sc); c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
        set(c.toDataURL('image/jpeg', 0.7)); s.remove();
      } catch (e) { toast('الصورة دي مش مدعومة'); }
    };
    const s = modal([h('h3', { text: 'خلفية المحادثات' }), grid, h('button', { class: 'btn', text: 'اختار صورة من الجهاز', on: { click: () => file.click() } }), file, h('button', { class: 'btn sec', text: 'إغلاق', on: { click: () => s.remove() } })], true);
  }
  const fmtDur = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');

  // ---------- voice notes ----------
  async function startRec(btn, box, ta, comp, ctl) {
    if (!navigator.mediaDevices || !window.MediaRecorder) return toast('المتصفح ده مش بيدعم تسجيل الصوت');
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (e) { return toast('اسمح للتطبيق بالميكروفون'); }
    const types = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg'];
    const type = types.find(t => MediaRecorder.isTypeSupported(t)) || '';
    const mr = new MediaRecorder(stream, type ? { mimeType: type } : {}); const chunks = [];
    mr.ondataavailable = e => e.data.size && chunks.push(e.data);
    mr.start(250);
    const t0 = Date.now();
    const lab = h('span', { class: 'rectime', text: '0:00' });
    const dot = h('span', { class: 'recdot' });
    const hint = h('span', { class: 'rechint', text: 'اسحب بعيد للإلغاء' });
    const lockBtn = h('button', { class: 'reclock', text: '🔒', title: 'قفل', on: { click: e => {
      e.stopPropagation(); if (!recState) return;
      recState.locked = true; lockBtn.textContent = '🔓'; lockBtn.classList.add('on');
      hint.textContent = 'مقفول · سجل براحتك'; hint.style.color = '';
    } } });
    const delBtn = h('button', { class: 'recx', text: '🗑', title: 'إلغاء', on: { click: e => { e.stopPropagation(); ctl.cancel(); } } });
    const sndBtn = h('button', { class: 'recsend', text: '➤', title: 'إرسال', on: { click: e => { e.stopPropagation(); ctl.send(); } } });
    const bar = h('div', { class: 'recbar' }, delBtn, dot, lab, hint, lockBtn, sndBtn);
    box.hidden = true; (btn.parentNode || comp).insertBefore(bar, btn); btn.textContent = '➤'; btn.classList.add('rec'); btn.style.display = 'none';
    const tick = setInterval(() => {
      const sec = Math.floor((Date.now() - t0) / 1000);
      lab.textContent = Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
      if (sec >= 180) { clearInterval(tick); ctl.send(); }
    }, 500);
    recState = { mr, stream, chunks, t0, bar, box, btn, tick, hint, locked: false, type: mr.mimeType || type || 'audio/webm' };
  }
  function cleanupRec() {
    if (!recState) return; const s = recState; recState = null; clearInterval(s.tick);
    s.stream.getTracks().forEach(t => t.stop()); s.bar.remove(); s.box.hidden = false; s.btn.classList.remove('rec'); s.btn.textContent = '🎤'; s.btn.style.display = '';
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

  async function newGroupView() {
    const body = h('div', { class: 'body pad' }); view.append(backBar('مجموعة جديدة'), body);
    const nm = h('input', { class: 'fld', placeholder: 'اسم المجموعة', maxlength: 50 }); const pick = new Set();
    const r = await rpc('chat_overview'); const fr = r.ok ? await r.json() : [];
    const go = h('button', { class: 'btn', text: 'إنشاء المجموعة' });
    go.onclick = async () => {
      const n = nm.value.trim(); if (!n) return toast('اكتب اسم المجموعة'); if (!pick.size) return toast('اختار صاحب على الأقل');
      go.disabled = true; const rr = await rpc('chat_group_create', { gname: n, ids: [...pick] });
      if (!rr.ok) { go.disabled = false; return toast('مقدرناش نعمل المجموعة'); }
      const id = await rr.json(); show('group', { group_id: id, name: n });
    };
    body.append(nm, h('p', { class: 'hint small', text: 'اختار الأصحاب اللي هيكونوا في المجموعة (لحد ٥٠ عضو):' }),
      fr.length ? fr.map(x => h('label', { class: 'row' }, avatar(x.avatar_path), h('div', { class: 'sp' }, h('b', { text: x.name })), h('input', { type: 'checkbox', on: { change: e => e.target.checked ? pick.add(x.friend_id) : pick.delete(x.friend_id) } }))) : h('p', { class: 'hint', text: 'ضيف أصحاب الأول.' }), go);
  }

  // ---------- AI Mido ----------
  function aiView() {
    const msgs = h('div', { class: 'msgs' });
    const ta = h('textarea', { rows: 1, placeholder: 'اسأل AI Mido' });
    const sendBtn = h('button', { class: 'send', text: '➤' });
    const comp = h('div', { class: 'comp' }, h('div', { class: 'box' }, ta), sendBtn);
    const clr = h('button', { text: '🗑', title: 'مسح المحادثة', on: { click: () => menu([['مسح كل المحادثة مع AI Mido', async () => { await api('/rest/v1/chat_ai_messages?user_id=eq.' + uid(), { method: 'DELETE' }); msgs.textContent = ''; add('ai', 'اتمسحت المحادثة. اسألني في أي حاجة 👋'); }, true]]) } });
    view.append(h('div', { class: 'top wa-top' }, h('button', { text: '→', on: { click: () => show('chats') } }), h('div', { class: 'av aiav', text: '🤖', style: 'width:38px;height:38px' }), h('h1', { text: 'AI Mido', style: 'font-size:1.05rem' }), clr),
      h('div', { id: 'chatbg', style: 'flex:1;display:flex;flex-direction:column;min-height:0' }, msgs), comp);
    function add(role, text) {
      const b = h('div', { class: 'bub ' + (role === 'user' ? 'me' : 'them') }, h('div', { text }));
      msgs.append(b); msgs.scrollTop = msgs.scrollHeight; return b;
    }
    (async () => {
      const l = (await jget('/rest/v1/chat_ai_messages?select=role,body&order=id.desc&limit=60')).reverse();
      if (!l.length) add('ai', 'أهلاً! أنا AI Mido 🤖 اسألني في المذاكرة أو أي حاجة. (فيه حد أقصى ٤٠ رسالة في اليوم)');
      l.forEach(m => add(m.role, m.body));
    })();
    let busy = false;
    async function send() {
      const t = ta.value.trim(); if (!t || busy) return; busy = true; ta.value = ''; ta.style.height = 'auto';
      add('user', t); const w = add('ai', '...');
      try {
        const r = await api('/functions/v1/ai', { method: 'POST', body: JSON.stringify({ text: t }) });
        const j = await r.json().catch(() => ({}));
        w.firstChild.textContent = r.ok ? j.reply : (j.error === 'limit' ? 'خلصت رسايلك النهاردة (٤٠). كلمني بكرة 🌙' : 'حصلت مشكلة. جرب تاني كمان شوية.');
      } catch (e) { w.firstChild.textContent = 'مفيش اتصال. جرب تاني.'; }
      msgs.scrollTop = msgs.scrollHeight; busy = false;
    }
    sendBtn.onclick = send;
    ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && window.innerWidth > 700) { e.preventDefault(); send(); } });
    ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 110) + 'px'; });
  }

  // ---------- push ----------
  function b64u(s) { const p = '='.repeat((4 - s.length % 4) % 4); const r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(r, c => c.charCodeAt(0)); }
  function pushOK() { return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && !!(window.CFG && CFG.VAPID); }
  async function pushOn() {
    if (!pushOK()) return false;
    const p = await Notification.requestPermission(); if (p !== 'granted') return false;
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(CFG.VAPID) });
    const j = sub.toJSON();
    const r = await api('/rest/v1/chat_push', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ endpoint: j.endpoint, user_id: ME.id, p256dh: j.keys.p256dh, auth: j.keys.auth }) });
    return r.ok;
  }
  async function pushOff() {
    try { const reg = await navigator.serviceWorker.ready; const sub = await reg.pushManager.getSubscription(); if (sub) { await api('/rest/v1/chat_push?endpoint=eq.' + encodeURIComponent(sub.endpoint), { method: 'DELETE' }); await sub.unsubscribe(); } } catch (e) {}
  }
  async function pushState() { try { if (!pushOK() || Notification.permission !== 'granted') return false; const reg = await navigator.serviceWorker.ready; return !!(await reg.pushManager.getSubscription()); } catch (e) { return false; } }
  function pushSend(to, kind, body) { try { api('/functions/v1/push', { method: 'POST', body: JSON.stringify({ to, kind, body: String(body || '').slice(0, 80) }) }); } catch (e) {} }
  // ---------- settings ----------

  async function peopleView() {
    const body = h('div', { class: 'body pad' });
    view.append(backBar('الناس', 'chats'), body);
    const q = h('input', { class: 'fld', placeholder: 'دوّر بالاسم أو اسم المستخدم', autocapitalize: 'none' });
    const list = h('div');
    body.append(h('p', { class: 'hint small', text: 'كل اللي عملوا حساب في Mido Chat Ali. ابعت طلب صداقة لأي حد، وأول ما يقبل تقدر تكلمه.' }), q, list);
    body.append(h('button', { class: 'btn sec', text: '👥 مجموعة جديدة', on: { click: () => show('newgroup') } }));
    let tm = null;
    async function load() {
      const term = q.value.trim();
      list.textContent = '...';
      const r = await rpc('chat_people', { q: term });
      const rows = r.ok ? await r.json() : [];
      list.textContent = '';
      if (!r.ok) { list.append(h('p', { class: 'hint center', text: 'حصلت مشكلة في التحميل. جرب تاني.' })); return; }
      if (!rows.length) { list.append(h('p', { class: 'hint center', text: term ? 'مفيش حد بالاسم ده.' : 'لسه مفيش ناس تانية على التطبيق.' })); return; }
      const lbl = { friends: 'صاحبك ✅', sent: 'طلب مستني', received: 'بعتلك طلب', blocked: 'مش متاح', me: 'إنت' };
      rows.forEach(u => {
        const act = u.rel === 'none' ? h('button', { class: 'mini', text: 'إضافة', on: { click: async function () {
            this.disabled = true;
            const r2 = await api('/rest/v1/chat_friends', { method: 'POST', body: JSON.stringify({ addressee: u.id }) });
            if (r2.ok) { this.textContent = 'اتبعت'; toast('اتبعت طلب الصداقة'); } else { this.disabled = false; toast('مقدرناش نبعت الطلب'); }
          } } }) : h('span', { class: 'hint small', text: lbl[u.rel] || '' });
        list.append(h('div', { class: 'row' }, avatar(u.avatar_path),
          h('div', { class: 'sp' }, h('b', { text: u.name }), h('div', { class: 'sub', dir: 'ltr', style: 'text-align:right', text: u.username ? '@' + u.username : 'Mido Chat Ali' })), act));
      });
    }
    q.oninput = () => { clearTimeout(tm); tm = setTimeout(load, 350); };
    await load();
  }


  // ---------- statuses (حالات) ----------
  const stNow = () => new Date().toISOString();
  async function statusStrip(host) {
    let rows = [];
    try { rows = await jget('/rest/v1/chat_status?select=id,user_id,kind,body,bg,path,created_at&expires_at=gt.' + stNow() + '&order=id.asc'); } catch (e) { rows = []; }
    const mine = rows.filter(r => r.user_id === ME.id);
    const by = {}; rows.filter(r => r.user_id !== ME.id).forEach(r => { (by[r.user_id] = by[r.user_id] || []).push(r); });
    const ids = Object.keys(by);
    let ps = {};
    if (ids.length) { try { (await jget('/rest/v1/chat_profiles?select=id,name,avatar_path&id=in.(' + ids.join(',') + ')')).forEach(p => ps[p.id] = p); } catch (e) { } }
    const strip = h('div', { class: 'ststrip' });
    const add = h('button', { class: 'stadd', text: '+', title: 'حالة جديدة', on: { click: e => { e.stopPropagation(); newStatus(); } } });
    strip.append(h('div', { class: 'stitem', on: { click: () => mine.length ? openStatus(mine, ME.name, ME.avatar_path, true) : newStatus() } },
      h('div', { class: 'stcirc' + (mine.length ? ' on' : '') }, avatar(ME.avatar_path, 'st'), add),
      h('span', { class: 'stlbl', text: 'حالتي' })));
    ids.forEach(id => {
      const p = ps[id] || { name: 'مستخدم', avatar_path: null };
      strip.append(h('div', { class: 'stitem', on: { click: () => openStatus(by[id], p.name, p.avatar_path, false) } },
        h('div', { class: 'stcirc on' }, avatar(p.avatar_path, 'st')), h('span', { class: 'stlbl', text: p.name })));
    });
    host.append(strip);
  }
  function newStatus() {
    const body = h('div', { class: 'body pad' });
    view.append(backBar('حالة جديدة', 'chats'), body);
    const ta = h('textarea', { class: 'fld stta', placeholder: 'اكتب حالتك...', maxlength: 700, rows: 4 });
    const preview = h('div', { class: 'stpreview', style: 'background:#1f2c34' }, h('div', { class: 'stptext', text: '' }));
    ta.oninput = () => { preview.querySelector('.stptext').textContent = ta.value; };
    const bgs = ['#1f2c34', '#0b3d2e', '#3b2a5a', '#5a2a2a', '#0d3b66', '#4a3f0b'];
    let bg = bgs[0];
    const sw = h('div', { class: 'stsw' });
    bgs.forEach(c => sw.append(h('button', { class: 'stbg' + (c === bg ? ' on' : ''), style: 'background:' + c, on: { click: () => { bg = c; preview.style.background = c; [...sw.children].forEach(x => x.classList.remove('on')); sw.children[bgs.indexOf(c)].classList.add('on'); } } })));
    const file = h('input', { type: 'file', accept: 'image/*', hidden: true });
    file.onchange = async () => {
      const f0 = file.files[0]; if (!f0) return;
      try {
        const b = await shrink(f0); const p = ME.id + '/status-' + Date.now() + '.jpg';
        const r = await api('/storage/v1/object/chat/' + p, { method: 'POST', body: b, headers: { 'Content-Type': 'image/jpeg' } });
        if (!r.ok) return toast('مقدرناش نرفع الصورة');
        const r2 = await api('/rest/v1/chat_status', { method: 'POST', body: JSON.stringify({ kind: 'image', path: p }) });
        if (!r2.ok) return toast('مقدرناش ننشر الحالة');
        toast('اتنشرت الحالة'); show('chats');
      } catch (e) { toast('الصورة دي مش مدعومة'); }
    };
    body.append(preview, ta, sw,
      h('button', { class: 'btn', text: 'نشر الحالة', on: { click: async () => {
          const t = ta.value.trim(); if (!t) return toast('اكتب حاجة الأول');
          const r = await api('/rest/v1/chat_status', { method: 'POST', body: JSON.stringify({ kind: 'text', body: t, bg }) });
          if (!r.ok) return toast('مقدرناش ننشر');
          toast('اتنشرت الحالة'); show('chats');
        } } }),
      h('button', { class: 'btn sec', text: '📷 صورة من الاستوديو', on: { click: () => file.click() } }), file,
      h('p', { class: 'hint small', text: 'الحالة بتتشال لوحدها بعد ٢٤ ساعة، وبيشوفها صحابك بس.' }));
  }
  async function openStatus(list, name, av, mine) {
    let i = 0;
    const ov = h('div', { class: 'stov' });
    const bar = h('div', { class: 'stbar' });
    const top = h('div', { class: 'sttop' });
    const mid = h('div', { class: 'stmid' });
    const foot = h('div', { class: 'stfoot' });
    ov.append(bar, top, mid, foot);
    document.body.append(ov);
    const close = () => { clearInterval(timer); ov.remove(); };
    const draw = async () => {
      const st = list[i]; if (!st) return close();
      bar.textContent = ''; for (let k = 0; k < list.length; k++) bar.append(h('span', { class: k <= i ? 'on' : '' }));
      top.textContent = ''; top.append(avatar(av, 'st'), h('div', { class: 'sp' }, h('b', { text: name }), h('div', { class: 'hint small', text: new Date(st.created_at).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' }) })), h('button', { class: 'x', text: '✕', on: { click: close } }));
      mid.textContent = '';
      if (st.kind === 'image') mid.append(h('img', { class: 'stimg', src: avUrl(st.path) }));
      else mid.append(h('div', { class: 'stbig', style: 'background:' + (st.bg || '#1f2c34') }, h('div', { class: 'stbtext', text: st.body })));
      if (!mine) { try { await api('/rest/v1/chat_status_views', { method: 'POST', body: JSON.stringify({ status_id: st.id }), headers: { Prefer: 'resolution=merge-duplicates' } }); } catch (e) { } }
      foot.textContent = '';
      if (mine) {
        const v = await jget('/rest/v1/chat_status_views?select=viewer&status_id=eq.' + st.id);
        const vs = v.length ? await jget('/rest/v1/chat_profiles?select=id,name&id=in.(' + v.map(x => x.viewer).join(',') + ')') : [];
        foot.append(h('div', { class: 'hint small', text: 'شافها ' + v.length + ' ' + (vs.length ? '(' + vs.map(x => x.name).join('، ') + ')' : '') }));
      } else foot.append(h('div', { class: 'hint small', text: 'اضغط على اليمين أو الشمال للتنقل' }));
    };
    let timer = null;
    const go = async (d) => { clearInterval(timer); i += d; if (i < 0) i = 0; if (i >= list.length) return close(); await draw(); start(); };
    const start = () => { clearInterval(timer); timer = setInterval(() => go(1), 5000); };
    mid.onclick = e => go(e.offsetX < mid.clientWidth / 2 ? -1 : 1);
    await draw(); start();
  }

  async function settingsView() {
    const body = h('div', { class: 'body' });
    view.append(h('div', { class: 'top' }, h('h1', { text: 'الإعدادات' })), body, bottomNav());

    const sw = (on, tap) => {
      const e = h('button', { class: 'sw' + (on ? ' on' : ''), 'aria-pressed': on ? 'true' : 'false' }, h('i'));
      e.addEventListener('click', ev => { ev.stopPropagation(); tap(); });
      return e;
    };
    const row = (title, sub, right, tap, extra) => {
      const r = h('div', { class: 'set-row' + (tap ? ' tap' : '') + (extra ? ' ' + extra : '') },
        h('div', { class: 'set-txt' }, h('div', { class: 't', text: title }), sub ? h('div', { class: 's', text: sub }) : null),
        h('div', { class: 'set-right' }, right || null));
      if (tap) r.addEventListener('click', tap);
      return r;
    };
    const card = (...rows) => h('div', { class: 'set-card' }, rows);
    const head = t => h('div', { class: 'set-head', text: t });
    const copy = async (txt, msg) => { try { await navigator.clipboard.writeText(txt); toast(msg || 'اتنسخ'); } catch (e) { toast(txt); } };

    const pic = avatar(ME.avatar_path, 'big');
    const picRefs = [pic];
    const file = h('input', { type: 'file', accept: 'image/*', hidden: true });
    file.onchange = async () => {
      const f0 = file.files[0]; if (!f0) return;
      try {
        const b = await shrink(f0); const p = ME.id + '/avatar-' + Date.now() + '.jpg';
        const r = await api('/storage/v1/object/chat-av/' + p, { method: 'POST', body: b, headers: { 'Content-Type': 'image/jpeg' } });
        if (!r.ok) { toast('مقدرناش نرفع الصورة'); return; }
        const old = ME.avatar_path;
        await api('/rest/v1/chat_profiles?id=eq.' + ME.id, { method: 'PATCH', body: JSON.stringify({ avatar_path: p }) });
        if (old) api('/storage/v1/object/chat-av/' + old, { method: 'DELETE', headers: { 'Content-Type': '' } });
        ME.avatar_path = p;
        picRefs.forEach(x => { if (x && x.isConnected) x.src = avUrl(p); });
        toast('الصورة اتغيرت');
      } catch (e) { toast('الصورة دي مش مدعومة'); }
      file.value = '';
    };

    const editProfile = () => {
      const big = avatar(ME.avatar_path, 'big');
      picRefs.push(big);
      const nm = h('input', { class: 'fld', value: ME.name, maxlength: 40 });
      const ab = h('input', { class: 'fld', value: ME.about || '', maxlength: 100 });
      const sv = h('button', { class: 'btn', text: 'حفظ' });
      const s = modal([
        h('h3', { text: 'تعديل البروفايل' }),
        h('div', { class: 'center' }, big, h('div', {}, h('button', { class: 'link', text: 'تغيير الصورة', on: { click: () => file.click() } }))),
        h('small', { class: 'hint', text: 'الاسم' }), nm,
        h('small', { class: 'hint', text: 'الحالة' }), ab,
        sv
      ], true);
      sv.addEventListener('click', async () => {
        sv.disabled = true;
        const n = nm.value.trim() || ME.name, a2 = ab.value.trim();
        const r = await api('/rest/v1/chat_profiles?id=eq.' + ME.id, { method: 'PATCH', body: JSON.stringify({ name: n, about: a2 }) });
        sv.disabled = false;
        if (!r.ok) return toast('حصلت مشكلة');
        ME.name = n; ME.about = a2;
        s.remove(); toast('اتحفظ'); show('settings');
      });
    };

    const bs = await jget('/rest/v1/chat_blocks?select=blocked&blocker=eq.' + uid());
    const blockedSheet = async () => {
      const list = h('div');
      const s = modal([h('h3', { text: 'المحظورين' }), list, h('button', { class: 'btn sec', text: 'إغلاق', on: { click: () => s.remove() } })], true);
      if (!bs.length) { list.append(h('p', { class: 'hint small', text: 'مفيش حد محظور.' })); return; }
      const ps = await jget('/rest/v1/chat_profiles?select=id,name&id=in.(' + bs.map(b => b.blocked).join(',') + ')');
      bs.forEach((b, i) => {
        const p = ps.find(x => x.id === b.blocked);
        list.append(h('div', { class: 'row', style: 'padding:8px 0' },
          h('div', { class: 'sp', text: p ? p.name : 'مستخدم محظور ' + (i + 1) }),
          h('button', { class: 'mini sec', text: 'فك الحظر', on: { click: async () => { await api('/rest/v1/chat_blocks?blocked=eq.' + b.blocked, { method: 'DELETE' }); s.remove(); show('settings'); } } })));
      });
    };

    const toggleDiscover = async () => {
      const v = ME.discover === false ? true : false;
      const r = await api('/rest/v1/chat_profiles?id=eq.' + ME.id, { method: 'PATCH', body: JSON.stringify({ discover: v }) });
      if (r.ok) { ME.discover = v; toast(v ? 'بقيت ظاهر في قائمة الناس' : 'بقيت مخفي من قائمة الناس'); show('settings'); }
      else toast('حصلت مشكلة');
    };
    const toggleTheme = () => { setTheme(getTheme() === 'light' ? 'dark' : 'light'); show('settings'); };

    let pushSw = null;
    if (pushOK()) {
      pushSw = sw(false, async () => {
        if (await pushState()) await pushOff();
        else { const ok = await pushOn(); if (!ok) toast('الإشعارات اتمنعت أو مش مدعومة'); }
        const on = await pushState();
        pushSw.classList.toggle('on', !!on); pushSw.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    }

    let adminRow = null;
    try { if (await isAdmin()) adminRow = row('لوحة الإدارة', 'المستخدمين والإبلاغات', h('span', { text: '‹' }), () => show('admin')); } catch (e) { }
    body.append(
      h('div', { class: 'set-prof' }, pic,
        h('div', { class: 'set-pinfo' }, h('div', { class: 'pn', text: ME.name }), h('div', { class: 'pa', text: ME.about || 'اكتب حالتك' })),
        h('button', { class: 'mini', text: 'تعديل', on: { click: () => editProfile() } })),
      file,
      head('الحساب'),
      card(
        row('الاسم', null, h('span', { text: ME.name }), () => editProfile()),
        row('الحالة', null, h('span', { text: ME.about || '—' }), () => editProfile()),
        row('اسم المستخدم', null, h('span', { dir: 'ltr', text: '@' + (ME.username || '—') }), () => copy('@' + (ME.username || ''), 'اتنسخ اسم المستخدم')),
        row('رقم الدعوة', 'اضغط تنسخه وتبعته لصاحبك', h('span', { text: ME.code }), () => copy(ME.code, 'اتنسخ رقم الدعوة')),
        row('إضافة صديق', 'رابط الدعوة والبحث', h('span', { text: '‹' }), () => show('add'))
      ),
      head('الخصوصية'),
      card(
        row('أظهرني في قائمة الناس', ME.discover === false ? 'مخفي، محدش هيلاقيك' : 'ظاهر لكل الناس', sw(ME.discover !== false, toggleDiscover)),
        row('المحظورين', bs.length ? bs.length + ' محظور' : 'مفيش حد محظور', h('span', { text: '‹' }), () => blockedSheet()),
        row('الخصوصية والقواعد', null, h('span', { text: '‹' }), () => window.open('privacy.html', '_blank'))
      ),
      head('الذكر والصلاة'),
      card(
        row('مواقيت الصلاة والأذكار', 'القاهرة · عدّاد الصلاة على النبي', h('span', { text: '‹' }), () => show('faith')),
        row('القرآن الكريم', '١١٤ سورة · مصحف للقراية', h('span', { text: '‹' }), () => show('quran')),
        row('اهتماماتي', (myInterests().length ? myInterests().length + ' اختيار' : 'اختار اللي يهمك'), h('span', { text: '‹' }), () => show('interests', true))
      ),
      head('الترفيه'),
      card(
        row('متابعة', 'قايمة المسلسلات المصرية اللي بتتابعها', h('span', { text: '‹' }), () => show('watch')),
        row('بث مباشر', 'قنوات مصرية بتبث رسمي على يوتيوب', h('span', { text: '‹' }), () => show('live'))
      ),
      head('الإشعارات'),
      card(pushSw
        ? row('إشعارات الرسايل', 'تنبيه لما تيجي رسالة جديدة', pushSw)
        : row('إشعارات الرسايل', 'مش مدعومة هنا. افتح الموقع من كروم وضيفه للشاشة الرئيسية', null)),
      head('الشكل'),
      card(
        row('الوضع الغامق', getTheme() === 'light' ? 'فاتح ☀️' : 'غامق 🌙', sw(getTheme() !== 'light', toggleTheme)),
        row('خلفية المحادثات', null, h('span', { text: '‹' }), () => wallPicker())
      ),
      head('التطبيق'),
      card(
        row('الإصدار', 'Mido Chat Ali · النسخة ' + APP_V, h('span', { text: '1.3' })),
        row('تحديث النسخة', 'لو التطبيق باين قديم أو مش فيه آخر حاجة، اضغط هنا', h('span', { text: '‹' }), forceUpdate),
        window.SnapNative ? row('التطبيق', 'انت شغال من تطبيق أندرويد ✅', null) : row('حمّل التطبيق', 'نسخة أندرويد (APK)', h('span', { text: '‹' }), () => { location.href = 'https://github.com/mido-nour-tareeq/midochat/releases/latest/download/midochat.apk'; })
      ),
      ...(adminRow ? [head('الإدارة'), card(adminRow)] : []),
      head('خروج وحذف'),
      card(
        row('تسجيل خروج', null, null, async () => { save(null); ME = null; location.hash = ''; location.reload(); }),
        row('حذف حسابي نهائيا', 'هيتمسح كل حاجة ومفيش رجوع', null, delAccount, 'red')
      ),
      h('p', { class: 'hint small center', style: 'padding:18px 0 26px', text: 'Mido Chat Ali · النسخة 1.3 · المكالمات الصوتية تجريبية' })
    );
    if (pushSw) pushState().then(on => { if (pushSw.isConnected) { pushSw.classList.toggle('on', !!on); pushSw.setAttribute('aria-pressed', on ? 'true' : 'false'); } });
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


  // ---------- calls (WebRTC, free STUN, polling signaling) ----------
  const CALL_ICE = { iceServers: [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302', 'stun:stun2.l.google.com:19302'] },
    { urls: ['turn:openrelay.metered.ca:80', 'turn:openrelay.metered.ca:443', 'turn:openrelay.metered.ca:443?transport=tcp'], username: 'openrelayproject', credential: 'openrelayproject' }
  ] };
  let callS = null, callWatchT = null, ringCtx = null, ringT = null;

  function ringStart() {
    try {
      ringCtx = ringCtx || new (window.AudioContext || window.webkitAudioContext)();
      const beep = () => {
        if (!ringCtx) return;
        const o = ringCtx.createOscillator(), g = ringCtx.createGain();
        o.frequency.value = 660; g.gain.value = 0.07; o.type = 'sine';
        o.connect(g); g.connect(ringCtx.destination); o.start();
        setTimeout(() => { try { o.stop(); o.disconnect(); } catch (e) { } }, 340);
      };
      beep(); ringT = setInterval(beep, 1500);
    } catch (e) { }
  }
  function ringStop() { if (ringT) { clearInterval(ringT); ringT = null; } if (ringCtx) { try { ringCtx.close(); } catch (e) { } ringCtx = null; } }

  function startCallWatch() {
    if (callWatchT) return;
    callWatchT = setInterval(async () => {
      if (callS || !ME || document.hidden) return;
      try {
        const r = await rpc('chat_call_incoming'); if (!r.ok) return;
        const l = await r.json(); if (!l.length) return;
        const c = l[0];
        openCall(c.id, c.kind, 'in', { name: c.cname || 'حد', avatar: c.cavatar });
      } catch (e) { }
    }, 4000);
  }

  async function startCall(callee, kind, name, av) {
    if (callS) return toast('في مكالمة شغالة');
    let id = null;
    try {
      const r = await rpc('chat_call_start', { p_callee: callee, p_kind: kind });
      if (!r.ok) { const t = await r.text(); return toast(/blocked/.test(t) ? 'مش ممكن تكلم الشخص ده' : 'مش قادر أبدأ المكالمة'); }
      id = await r.json();
    } catch (e) { return toast('مش قادر أبدأ المكالمة'); }
    openCall(id, kind, 'out', { name: name, avatar: av });
  }

  function openCall(id, kind, dir, who) {
    if (callS) return;
    const st = { id: id, kind: kind, dir: dir, pc: null, local: null, sigAfter: 0, queue: [], sigT: null, stateT: null, timer: null, t0: 0, ringingAt: Date.now() };
    callS = st;
    const remoteEl = h('video', { class: 'call-remote', autoplay: true, playsinline: true });
    const localEl = h('video', { class: 'call-local', autoplay: true, playsinline: true, muted: true });
    const avEl = avatar(who && who.avatar, 'call-av');
    const nameEl = h('div', { class: 'call-name', text: (who && who.name) || 'مكالمة' });
    const stEl = h('div', { class: 'call-status', text: dir === 'in' ? 'مكالمة صوتية واردة' : 'بيرن...' });
    const bMute = h('button', { class: 'call-b', text: '🎙' });
    const bEnd = h('button', { class: 'call-b end', text: '📵' });
    const bAcc = h('button', { class: 'call-b acc', text: '📞' });
    const bDec = h('button', { class: 'call-b end', text: '✕' });
    const btns = h('div', { class: 'call-btns' }, dir === 'in' ? [bDec, bAcc] : [bMute, bEnd]);
    const root = h('div', { class: 'callfull' + (kind === 'video' ? ' vid' : '') }, remoteEl, localEl, avEl, nameEl, stEl, btns);
    document.body.append(root);
    st.root = root; st.remoteEl = remoteEl; st.localEl = localEl; st.statusEl = stEl; st.avEl = avEl;

    const finish = async (msg, notify) => {
      if (!callS || callS !== st) return;
      callS = null;
      ringStop();
      if (st.sigT) clearInterval(st.sigT);
      if (st.stateT) clearInterval(st.stateT);
      if (st.timer) clearInterval(st.timer);
      if (st.pc) { try { st.pc.close(); } catch (e) { } }
      if (st.local) st.local.getTracks().forEach(t => t.stop());
      root.remove();
      if (notify) { try { await rpc('chat_call_state', { p_id: id, p_state: notify }); } catch (e) { } }
      if (msg) toast(msg);
    };
    st.finish = finish;

    bEnd.onclick = () => finish('قفلت المكالمة', 'ended');
    bDec.onclick = () => finish('رفضت المكالمة', 'declined');
    bAcc.onclick = async () => {
      bAcc.disabled = true;
      const r = await rpc('chat_call_state', { p_id: id, p_state: 'accepted' });
      if (!r.ok) return finish('المكالمة خلصت', null);
      ringStop();
      stEl.textContent = 'بيتوصل...';
      btns.textContent = ''; btns.append(bMute, bEnd);
      callSetup(st, false);
    };
    bMute.onclick = () => {
      if (!st.local) return;
      st.muted = !st.muted;
      st.local.getAudioTracks().forEach(t => t.enabled = !st.muted);
      bMute.classList.toggle('off', st.muted);
    };

    if (dir === 'in') ringStart();
    st.stateT = setInterval(async () => {
      if (!callS || callS !== st) return;
      let c = null;
      try { const r = await rpc('chat_call_get', { p_id: id }); if (!r.ok) return; const l = await r.json(); c = l[0]; } catch (e) { return; }
      if (!c) return finish('المكالمة خلصت', null);
      if (dir === 'out') {
        if (c.state === 'accepted') { stEl.textContent = 'بيتوصل...'; callSetup(st, true); clearInterval(st.stateT); st.stateT = null; }
        else if (c.state === 'declined') finish('محدش رد', null);
        else if (c.state === 'ended' || c.state === 'missed') finish('المكالمة خلصت', null);
        else if (Date.now() - st.ringingAt > 45000) finish('محدش رد', 'missed');
      } else {
        if (c.state === 'ended' || c.state === 'missed') finish('المكالمة خلصت', null);
        else if (c.state === 'declined') finish(null, null);
      }
    }, 1500);
  }

  async function callSetup(st, isCaller) {
    let stream = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: st.kind === 'video' });
    } catch (e) {
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); toast('الكاميرا مش متاحة، صوت بس'); }
      catch (e2) { return st.finish('محتاجين إذن الميكروفون (والكاميرا للفيديو)', 'failed'); }
    }
    if (!callS || callS !== st) { stream.getTracks().forEach(t => t.stop()); return; }
    st.local = stream;
    st.localEl.srcObject = stream; st.localEl.play().catch(() => { });
    const pc = new RTCPeerConnection(CALL_ICE);
    st.pc = pc;
    stream.getTracks().forEach(t => pc.addTrack(t, stream));
    pc.onicecandidate = e => { if (e.candidate) rpc('chat_call_signal', { p_id: st.id, p_kind: 'ice', p_payload: e.candidate.toJSON() }).catch(() => { }); };
    pc.ontrack = e => { st.remoteEl.srcObject = e.streams[0]; st.remoteEl.play().catch(() => { }); st.root.classList.add('live'); };
    pc.onconnectionstatechange = () => {
      const s = pc.connectionState;
      if (s === 'connected') {
        st.statusEl.textContent = 'متصل';
        if (!st.t0) {
          st.t0 = Date.now();
          st.timer = setInterval(() => {
            const d = Math.floor((Date.now() - st.t0) / 1000);
            st.statusEl.textContent = 'متصل · ' + Math.floor(d / 60) + ':' + String(d % 60).padStart(2, '0');
          }, 1000);
        }
      } else if (s === 'failed') { st.statusEl.textContent = 'الاتصال فشل (شبكة صعبة)'; }
      else if (s === 'disconnected') { st.statusEl.textContent = 'الاتصال ضعيف...'; }
    };
    st.sigT = setInterval(() => callPump(st), 900);
    if (isCaller) {
      try {
        const off = await pc.createOffer(); await pc.setLocalDescription(off);
        await rpc('chat_call_signal', { p_id: st.id, p_kind: 'offer', p_payload: off });
      } catch (e) { st.finish('مش قادر أجهز المكالمة', 'failed'); }
    }
  }

  async function callPump(st) {
    if (!st.pc) return;
    let l = [];
    try { const r = await rpc('chat_call_signals_get', { p_id: st.id, p_after: st.sigAfter }); if (!r.ok) return; l = await r.json(); } catch (e) { return; }
    for (const s of l) {
      st.sigAfter = s.id;
      try {
        if (s.kind === 'offer') {
          await st.pc.setRemoteDescription(new RTCSessionDescription(s.payload));
          for (const c of st.queue.splice(0)) { try { await st.pc.addIceCandidate(new RTCIceCandidate(c)); } catch (e) { } }
          const ans = await st.pc.createAnswer(); await st.pc.setLocalDescription(ans);
          await rpc('chat_call_signal', { p_id: st.id, p_kind: 'answer', p_payload: ans });
        } else if (s.kind === 'answer') {
          await st.pc.setRemoteDescription(new RTCSessionDescription(s.payload));
          for (const c of st.queue.splice(0)) { try { await st.pc.addIceCandidate(new RTCIceCandidate(c)); } catch (e) { } }
        } else if (s.kind === 'ice') {
          if (st.pc.remoteDescription && st.pc.remoteDescription.type) await st.pc.addIceCandidate(new RTCIceCandidate(s.payload));
          else st.queue.push(s.payload);
        }
      } catch (e) { }
    }
  }


  // ---------- faith: prayer times, salawat counter, adhkar ----------
  const SAL_KEY = 'mc_salawat';
  const ADH_PROG = 'mc_adh_prog';
  const PR_KEY = 'mc_prayer';
  const PRAYERS = [['Fajr', 'الفجر'], ['Sunrise', 'الشروق'], ['Dhuhr', 'الظهر'], ['Asr', 'العصر'], ['Maghrib', 'المغرب'], ['Isha', 'العشاء']];

  function salGet() {
    try {
      const d = JSON.parse(localStorage.getItem(SAL_KEY) || '{}');
      const today = new Date().toDateString();
      if (d.day !== today) d.today = 0;
      return { day: today, today: d.today || 0, total: d.total || 0 };
    } catch (e) { return { day: new Date().toDateString(), today: 0, total: 0 }; }
  }
  function salSet(v) { try { localStorage.setItem(SAL_KEY, JSON.stringify(v)); } catch (e) { } }

  async function prayerTimes() {
    const today = new Date().toDateString();
    try {
      const c = JSON.parse(localStorage.getItem(PR_KEY) || 'null');
      if (c && c.day === today && c.timings) return c;
    } catch (e) { }
    try {
      const r = await fetch('https://api.aladhan.com/v1/timingsByCity?city=Cairo&country=Egypt&method=5');
      const j = await r.json();
      const out = { day: today, timings: j.data.timings, hijri: j.data.date.hijri };
      try { localStorage.setItem(PR_KEY, JSON.stringify(out)); } catch (e) { }
      return out;
    } catch (e) { return null; }
  }

  function nextPrayer(timings) {
    const now = new Date(); let best = null;
    for (const [k, label] of PRAYERS) {
      if (k === 'Sunrise') continue;
      const parts = String(timings[k] || '0:0').split(':').map(Number);
      const d = new Date(now); d.setHours(parts[0], parts[1], 0, 0);
      if (d > now) { best = { label: label, at: d }; break; }
    }
    if (!best) {
      const parts = String(timings.Fajr || '0:0').split(':').map(Number);
      const d = new Date(now); d.setDate(d.getDate() + 1); d.setHours(parts[0], parts[1], 0, 0);
      best = { label: 'الفجر', at: d };
    }
    return best;
  }

  async function faithView() {
    const body = h('div', { class: 'body' });
    view.append(h('div', { class: 'top' }, h('button', { text: '→', on: { click: () => show('settings') } }), h('h1', { text: 'الذكر والصلاة' })), body, bottomNav());

    let sal = salGet();
    const salToday = h('div', { class: 'sal-num', text: sal.today });
    const salTotal = h('div', { class: 'sal-total', text: 'المجموع: ' + sal.total });
    const bigBtn = h('button', { class: 'sal-btn', text: 'صلِّ' });
    const salCard = h('div', { class: 'set-card pad16' },
      h('div', { class: 'sal-t', text: 'اللهم صل على سيدنا محمد' }),
      bigBtn, salToday, salTotal,
      h('div', { class: 'center' }, h('button', {
        class: 'mini sec', text: 'تصفير عدّاد اليوم', on: { click: () => { sal = salGet(); sal.today = 0; salSet(sal); salToday.textContent = '0'; toast('اتصفّر'); } }
      })));
    bigBtn.onclick = () => {
      sal = salGet(); sal.today++; sal.total++; salSet(sal);
      salToday.textContent = sal.today; salTotal.textContent = 'المجموع: ' + sal.total;
      bigBtn.classList.remove('pop'); void bigBtn.offsetWidth; bigBtn.classList.add('pop');
      try { if (navigator.vibrate) navigator.vibrate(12); } catch (e) { }
    };

    const prCard = h('div', { class: 'set-card pad16' }, h('div', { class: 'hint small', text: 'بنجيب المواقيت...' }));
    body.append(h('div', { class: 'set-head', text: 'مواقيت الصلاة · القاهرة' }), prCard,
      h('div', { class: 'set-head', text: 'الصلاة على النبي' }), salCard);

    prayerTimes().then(p => {
      prCard.textContent = '';
      if (!p) { prCard.append(h('div', { class: 'hint small', text: 'مقدرناش نجيب المواقيت. اتأكد من النت وجرب تاني.' })); return; }
      const t = p.timings;
      prCard.append(h('div', { class: 'pr-grid' }, PRAYERS.map(pair => h('div', { class: 'pr-cell' + (pair[0] === 'Sunrise' ? ' dim' : '') },
        h('div', { class: 'pr-l', text: pair[1] }), h('div', { class: 'pr-v', text: t[pair[0]] || '—' })))));
      const np = nextPrayer(t);
      const left = Math.max(0, np.at - new Date());
      const mins = Math.floor(left / 60000), hrs = Math.floor(mins / 60);
      const txt = hrs ? hrs + ' ساعة و' + (mins % 60) + ' دقيقة' : mins + ' دقيقة';
      prCard.append(h('div', { class: 'pr-next', text: 'الصلاة الجاية: ' + np.label + ' · فاضل ' + txt }));
      if (p.hijri) prCard.append(h('div', { class: 'hint small center', text: p.hijri.day + ' ' + p.hijri.month.ar + ' ' + p.hijri.year + ' هـ' }));
    });

    const adhCard = h('div', { class: 'set-card' });
    body.append(h('div', { class: 'set-head', text: 'الأذكار' }), adhCard);
    let data = null;
    try { const r = await fetch('adhkar.json'); data = await r.json(); } catch (e) { }
    if (!data) adhCard.append(h('div', { class: 'pad16 hint small', text: 'مقدرناش نحمّل الأذكار' }));
    else Object.keys(data).forEach(k => {
      adhCard.append(h('div', {
        class: 'set-row tap', on: {
          click: () => adhkarSheet(k, data[k])
        }
      },
        h('div', { class: 'set-txt' }, h('div', { class: 't', text: k }), h('div', { class: 's', text: data[k].length + ' ذكر' })),
        h('div', { class: 'set-right' }, h('span', { text: '‹' }))));
    });
    body.append(h('p', { class: 'hint small center', style: 'padding:14px 16px 90px', text: 'الأذكار من حصن المسلم (hisnmuslim.com) · المواقيت من Aladhan بالطريقة المصرية' }));
  }

  function adhkarSheet(title, items) {
    let prog = {};
    try { prog = JSON.parse(localStorage.getItem(ADH_PROG) || '{}'); } catch (e) { }
    const day = new Date().toDateString();
    if (prog.day !== day) prog = { day: day, done: {} };
    const list = h('div');
    const save = () => { try { localStorage.setItem(ADH_PROG, JSON.stringify(prog)); } catch (e) { } };
    items.forEach((it, i) => {
      const rep = Math.max(1, Number(it.r) || 1);
      let left = rep - (prog.done[title + ':' + i] || 0);
      const cnt = h('div', { class: 'adh-cnt', text: left > 0 ? String(left) : '✓' });
      const cardEl = h('div', { class: 'adh' + (left <= 0 ? ' done' : '') },
        h('div', { class: 'adh-t', text: it.t }),
        h('div', { class: 'adh-b' }, cnt, h('span', { class: 'hint small', text: rep > 1 ? 'يتقال ' + rep + ' مرات' : '' })));
      cardEl.onclick = () => {
        if (left <= 0) return;
        left--; prog.done[title + ':' + i] = rep - left; save();
        cnt.textContent = left > 0 ? String(left) : '✓';
        if (left === 0) cardEl.classList.add('done');
      };
      list.append(cardEl);
    });
    const s = modal([h('h3', { text: title }),
      h('p', { class: 'hint small', text: 'اضغط على الذكر كل ما تقوله، والعدّاد بينقص لوحده.' }), list,
      h('button', { class: 'btn sec', text: 'تصفير العدّادات', on: { click: () => { prog.done = {}; save(); s.remove(); adhkarSheet(title, items); } } }),
      h('button', { class: 'btn', text: 'إغلاق', on: { click: () => s.remove() } })], true);
  }


  // ---------- in-app message alerts ----------
  let msgWatchT = null, watchSeen = {}, watchInit = false, lastBeep = 0;
  function beep() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext; if (!Ctx) return;
      const ac = new Ctx(); const o = ac.createOscillator(), g = ac.createGain();
      o.frequency.value = 880; o.type = 'sine'; g.gain.value = 0.06;
      o.connect(g); g.connect(ac.destination); o.start();
      setTimeout(() => { try { o.stop(); ac.close(); } catch (e) { } }, 180);
    } catch (e) { }
  }
  function previewOf(c) {
    if (c.last_kind === 'image') return '📷 صورة';
    if (c.last_kind === 'voice') return '🎤 رسالة صوتية';
    if (c.last_kind === 'sticker') return '😊 ملصق';
    return c.last_body || 'رسالة جديدة';
  }
  function alertBanner(name, av, text, onTap) {
    const old = document.querySelector('.msgbar'); if (old) old.remove();
    const bar = h('div', { class: 'msgbar' }, avatar(av, ''), h('div', { class: 'mb-sp' }, h('b', { text: name }), h('div', { class: 'mb-t', text: text })),
      h('button', { class: 'mb-x', text: '✕' }));
    bar.onclick = e => { if (e.target.classList.contains('mb-x')) { bar.remove(); return; } bar.remove(); onTap && onTap(); };
    document.body.append(bar);
    if (Date.now() - lastBeep > 3000) { lastBeep = Date.now(); beep(); }
    try { if (navigator.vibrate) navigator.vibrate([30, 60, 30]); } catch (e) { }
    setTimeout(() => bar.remove(), 6000);
  }
  function startMsgWatch() {
    if (msgWatchT) return;
    msgWatchT = setInterval(async () => {
      if (!ME || document.hidden) return;
      try {
        const r = await rpc('chat_overview'); if (!r.ok) return;
        const list = await r.json();
        if (!watchInit) { list.forEach(c => { watchSeen[c.friend_id || c.id] = c.last_at || ''; }); watchInit = true; return; }
        for (const c of list) {
          const key = c.friend_id || c.id;
          const prev = watchSeen[key] || '';
          if (c.last_at && c.last_at !== prev && !c.last_mine) {
            watchSeen[key] = c.last_at;
            if (!(tab === 'chat' && cur === key)) alertBanner(c.name, c.avatar_path, previewOf(c), () => show('chat', c));
          } else if (c.last_at) watchSeen[key] = c.last_at;
        }
      } catch (e) { }
    }, 5000);
  }


  // ---------- interests + news ----------
  const INTERESTS = [
    ['football', 'كرة القدم', '⚽'], ['actors', 'ممثلين', '🎬'], ['singers', 'مطربين', '🎤'],
    ['religion', 'دين', '🕌'], ['tech', 'تكنولوجيا', '💻'], ['games', 'ألعاب', '🎮'],
    ['comedy', 'كوميديا', '😂'], ['news', 'أخبار عامة', '📰']
  ];
  const FEEDS = [
    { id: 'y7brk', name: 'اليوم السابع · عاجل', url: 'https://www.youm7.com/rss/SectionRss?SectionID=65', tags: ['news', 'religion'] },
    { id: 'y7eg', name: 'اليوم السابع · مصر', url: 'https://www.youm7.com/rss/SectionRss?SectionID=97', tags: ['news'] },
    { id: 'y7ar', name: 'اليوم السابع · عربي', url: 'https://www.youm7.com/rss/SectionRss?SectionID=88', tags: ['news'] },
    { id: 'y7sport', name: 'اليوم السابع · رياضة', url: 'https://www.youm7.com/rss/SectionRss?SectionID=298', tags: ['football'] },
    { id: 'dostor', name: 'الدستور', url: 'https://www.dostor.org/rss', tags: ['news', 'religion'] },
    { id: 'elbalad', name: 'صدى البلد', url: 'https://www.elbalad.news/rss.aspx', tags: ['news', 'actors', 'singers'] },
    { id: 'sky', name: 'سكاي نيوز عربية', url: 'https://www.skynewsarabia.com/rss', tags: ['news'] },
    { id: 'cnnar', name: 'CNN عربي', url: 'https://arabic.cnn.com/api/v1/rss/rss.xml', tags: ['news', 'tech'] },
    { id: 'bbc', name: 'BBC عربي', url: 'https://feeds.bbci.co.uk/arabic/rss.xml', tags: ['news', 'tech', 'actors', 'singers', 'comedy', 'games'] },
    { id: 'f24', name: 'فرانس 24 عربي', url: 'https://www.france24.com/ar/rss', tags: ['news'] },
    { id: 'dw', name: 'DW عربية', url: 'https://rss.dw.com/rdf/rss-ar-all', tags: ['news', 'tech'] },
    { id: 'rt', name: 'RT عربي', url: 'https://arabic.rt.com/rss', tags: ['news'] }
  ];
  const myInterests = () => Array.isArray(ME && ME.interests) ? ME.interests : [];

  function interestsView(onDone) {
    const picked = new Set(myInterests());
    const body = h('div', { class: 'body' });
    view.append(h('div', { class: 'top' }, onDone ? h('button', { text: '→', on: { click: () => { show('settings'); } } }) : null, h('h1', { text: onDone ? 'اهتماماتي' : 'ايه اللي بتحبه؟' })), body, onDone ? bottomNav() : null);
    const grid = h('div', { class: 'chips' });
    INTERESTS.forEach(([id, label, emo]) => {
      const chip = h('button', { class: 'chip' + (picked.has(id) ? ' on' : '') }, h('span', { class: 'ce', text: emo }), h('span', { text: label }));
      chip.onclick = () => {
        if (picked.has(id)) { picked.delete(id); chip.classList.remove('on'); }
        else { picked.add(id); chip.classList.add('on'); }
      };
      grid.append(chip);
    });
    const save2 = h('button', { class: 'btn', text: onDone ? 'حفظ' : 'كمّل' });
    save2.onclick = async () => {
      save2.disabled = true;
      const arr = [...picked];
      const r = await api('/rest/v1/chat_profiles?id=eq.' + ME.id, { method: 'PATCH', body: JSON.stringify({ interests: arr }) });
      save2.disabled = false;
      if (!r.ok) return toast('مش قادر أحفظ. جرّب تاني');
      ME.interests = arr;
      if (onDone) { toast('اتحفظ'); show('settings'); }
      else { boot(); }
    };
    body.append(h('div', { class: 'pad' },
      h('p', { class: 'hint', text: onDone ? 'اختار اللي يهمك، والأخبار هتترتب على أساسه.' : 'اختار اللي يهمك وهتلاقي أخباره في تاب الأخبار. تقدر تغيرها بعدين من الإعدادات.' }),
      grid), save2);
  }

  async function feedItems(f) {
    const key = 'mc_news_' + f.id;
    try { const c = JSON.parse(localStorage.getItem(key) || 'null'); if (c && Date.now() - c.t < 600000) return c.items; } catch (e) { }
    try {
      const r = await fetch('https://api.rss2json.com/v1/api.json?count=12&rss_url=' + encodeURIComponent(f.url));
      const j = await r.json();
      const items = (j.items || []).map(x => ({ t: x.title, l: x.link, d: x.pubDate, img: x.thumbnail || (x.enclosure && x.enclosure.link) || '' }));
      try { localStorage.setItem(key, JSON.stringify({ t: Date.now(), items: items })); } catch (e) { }
      return items;
    } catch (e) { return []; }
  }

  async function newsView() {
    const body = h('div', { class: 'body' });
    view.append(h('div', { class: 'top' }, h('h1', { text: 'أخبار' }), h('button', { text: '⚙', title: 'اهتماماتي', on: { click: () => show('interests', true) } })), body, bottomNav());
    const sel = myInterests();
    const feeds = sel.length ? FEEDS.filter(f => f.tags.some(t => sel.includes(t))) : FEEDS;
    const use = feeds.length ? feeds : FEEDS;
    const fbar = h('div', { class: 'fbar' });
    const list = h('div', { class: 'news' });
    body.append(fbar, list);
    list.append(h('div', { class: 'hint small center', style: 'padding:20px', text: 'بنجيب الأخبار...' }));
    const all = [];
    await Promise.all(use.map(async f => {
      const items = await feedItems(f);
      items.forEach(i => all.push(Object.assign({ src: f.name, fid: f.id }, i)));
    }));
    all.sort((a, b) => new Date(b.d || 0) - new Date(a.d || 0));
    let only = '';
    const draw = () => {
      list.textContent = '';
      const shown = only ? all.filter(x => x.fid === only) : all;
      if (!shown.length) { list.append(h('div', { class: 'empty' }, h('div', { text: '\ud83d\udcf0', style: 'font-size:2.6rem' }), h('p', { text: '\u0645\u0641\u064a\u0634 \u0623\u062e\u0628\u0627\u0631 \u0645\u0646 \u0627\u0644\u0645\u0635\u062f\u0631 \u062f\u0647 \u062f\u0644\u0648\u0642\u062a\u064a.' }))); return; }
      shown.slice(0, 60).forEach(it => {
        const card = h('div', { class: 'ncard' },
          it.img ? h('img', { class: 'nimg', src: it.img, alt: '', loading: 'lazy', on: { error: e => e.target.remove() } }) : null,
          h('div', { class: 'ntxt' }, h('div', { class: 'nt', text: it.t }),
            h('div', { class: 'ns' }, h('span', { text: it.src }), h('span', { text: it.d ? listTime(it.d) : '' }))));
        card.onclick = () => window.open(it.l, '_blank');
        list.append(card);
      });
      list.append(h('p', { class: 'hint small center', style: 'padding:16px 12px 90px', text: '\u0627\u0644\u0639\u0646\u0627\u0648\u064a\u0646 \u0645\u0646 \u0645\u0635\u0627\u062f\u0631\u0647\u0627\u060c \u0648\u0627\u0644\u0636\u063a\u0637 \u0628\u064a\u0641\u062a\u062d \u0627\u0644\u062e\u0628\u0631 \u0639\u0644\u0649 \u0645\u0648\u0642\u0639 \u0627\u0644\u0645\u0635\u062f\u0631.' }));
    };
    const chip = (id, label) => {
      const c = h('button', { class: 'fchip' + (only === id ? ' on' : ''), text: label });
      c.onclick = () => { only = id; fbar.querySelectorAll('.fchip').forEach(x => x.classList.remove('on')); c.classList.add('on'); draw(); };
      return c;
    };
    fbar.append(chip('', '\u0643\u0644 \u0627\u0644\u0645\u0635\u0627\u062f\u0631'));
    use.forEach(f => fbar.append(chip(f.id, f.name)));
    draw();
    if (!all.length) { list.append(h('div', { class: 'empty' }, h('div', { text: '📰', style: 'font-size:2.6rem' }), h('p', { text: 'مفيش أخبار دلوقتي. جرّب تاني بعد شوية.' }))); return; }
    all.slice(0, 60).forEach(it => {
      const card = h('div', { class: 'ncard' },
        it.img ? h('img', { class: 'nimg', src: it.img, alt: '', loading: 'lazy', on: { error: e => e.target.remove() } }) : null,
        h('div', { class: 'ntxt' }, h('div', { class: 'nt', text: it.t }),
          h('div', { class: 'ns' }, h('span', { text: it.src }), h('span', { text: it.d ? listTime(it.d) : '' }))));
      card.onclick = () => window.open(it.l, '_blank');
      list.append(card);
    });
    list.append(h('p', { class: 'hint small center', style: 'padding:16px 12px 90px', text: 'العناوين من مصادرها، والضغط بيفتح الخبر على موقع المصدر.' }));
  }


  // ---------- videos (official YouTube embeds) ----------
  const VFEEDS = [
    { id: 'ahly', name: 'النادي الأهلي', ch: 'UCA86pBGxVPZGrTeTecOtjew', tags: ['ahly'] },
    { id: 'ahlytv', name: 'Al AHLY TV', ch: 'UCmeqakSoEdmxEtTnCFSbunw', tags: ['ahly'] },
    { id: 'ahlyly', name: 'قناة الأهلي', ch: 'UC5RTF6PzcaVE62xW4fbQ6Iw', tags: ['ahly'] },
    { id: 'zamalek', name: 'الزمالك', ch: 'UC0zCM7UBPakpaVVnZVCntrQ', tags: ['zamalek'] },
    { id: 'zamalektv', name: 'قناة الزمالك', ch: 'UCeFU0ebL1MK2KlBFniRs6Iw', tags: ['zamalek'] },
    { id: 'dakika90', name: 'الدقيقة 90', ch: 'UCmcCm9dfcWu5sUM9trO0LOA', tags: ['egypt'] },
    { id: 'plus90', name: 'Plus 90', ch: 'UCvqo1ENOE9nj218D7u1EoIA', tags: ['egypt'] },
    { id: 'onsport', name: 'ON Sport', ch: 'UCo2TvjBHS1BtyIkeGGTMe6w', tags: ['egypt'] },
    { id: 'epl', name: 'Premier League', ch: 'UCG5qGWdu8nIRZqJ_GgDwQ-w', tags: ['epl'] },
    { id: 'skypl', name: 'Sky Sports Premier League', ch: 'UCNAf1k0yIjyGu3k9BwAg3lg', tags: ['epl'] },
    { id: 'realmadrid', name: 'Real Madrid', ch: 'UCWV3obpZVGgJ3j9FVhEjF2Q', tags: ['epl'] },
    { id: 'masra7', name: 'مسرح مصر', ch: 'UC1e7MOlHXjOMpodPrag5lDw', tags: ['comedy'] },
    { id: 'amrwahba', name: 'عمرو وهبه', ch: 'UCFnC3eInPc5tNkY2MDhmgAA', tags: ['comedy'] },
    { id: 'ideology', name: 'Ideology Productions', ch: 'UCzSn0TJ5JNeYXeKuW9zmX_Q', tags: ['comedy'] },
    { id: 'kmedia', name: 'Kmedia Production', ch: 'UCF88Atx-tqGKJVHRLm7ZZ3g', tags: ['comedy'] },
    { id: 'henedy', name: 'محمد هنيدي', ch: 'UCYAXgBkhnPIXvKDwpVf9-NA', tags: ['comedy'] },
    { id: 'tvplus', name: 'TV Plus Drama', ch: 'UCuDiYllwdZFcjqGD1bkm1kw', tags: ['comedy'] },
    { id: 'gdev', name: 'Google Developers', ch: 'UC_x5XG1OV2P6uZZ5FSM9Ttw', tags: ['tech'] },
    { id: 'adl', name: 'العدل جروب', ch: 'UCk554VGjGrZsLBUPW11cC7A', tags: ['drama'] },
    { id: 'synergy', name: 'Synergy - تامر مرسي', ch: 'UCmgbOjLSiYzGJ7GNSnNJLXA', tags: ['drama'] },
    { id: 'karara', name: 'أمير كرارة', ch: 'UC1NReWqScnQ4sJUsYwRp9ug', tags: ['drama'] },
    { id: 'elawady', name: 'أحمد العوضي', ch: 'UCJBxRM4FpdMF1xEPBCNX8cg', tags: ['drama'] },
    { id: 'mbcmasr', name: 'MBC مصر', ch: 'UCnFKsbAof9fRv614I4wJX_w', tags: [] },
    { id: 'ontv', name: 'ON', ch: 'UCpuCos88YFmYxjHamHhEJhA', tags: [] },
    { id: 'mina', name: 'مينا نادر', ch: 'UCfnmeEVx3CyWbUvSJLztQ7g', tags: ['comedy'] },
    { id: 'omar', name: 'عمر الجمل', ch: 'UC01JWfDipCoOOR_dO8quxqg', tags: ['comedy'] },
    { id: 'naama', name: 'محمد نعمه', ch: 'UCvUeI4o2UG_OUOB4Q8DQnmQ', tags: ['comedy'] },
    { id: 'momos', name: 'محمد علي (Momos)', ch: 'UCnNSyqBjMjVXISKNCa2cPnw', tags: ['comedy'] },
    { id: 'workshop', name: 'Workshop Production', ch: 'UCfyMrlQlwkp0pROaPdTc4Hw', tags: ['comedy'] },
    { id: 'shaltout', name: 'عمر شلتوت', ch: 'UCrLRjN5Jc1iTw2YxVbX3Esw', tags: ['egypt'] }
  ];
  const VCATS = [['', 'الكل'], ['drama', 'رمضان/مسلسلات'], ['comedy', 'كوميديا'], ['ahly', 'الأهلي'], ['zamalek', 'الزمالك'], ['egypt', 'الدوري المصري'], ['epl', 'الدوري الإنجليزي'], ['tech', 'تكنولوجيا']];
  const dec = t => String(t || '').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ');
  const ytId = l => { const m = String(l || '').match(/[?&]v=([A-Za-z0-9_-]{6,})/); return m ? m[1] : ''; };

  async function videoItems(f) {
    const key = 'mc_vid_' + f.id;
    try { const c = JSON.parse(localStorage.getItem(key) || 'null'); if (c && Date.now() - c.t < 1800000) return c.items; } catch (e) { }
    try {
      const feed = 'https://www.youtube.com/feeds/videos.xml?channel_id=' + f.ch;
      const r = await fetch('https://api.rss2json.com/v1/api.json?count=15&rss_url=' + encodeURIComponent(feed));
      const j = await r.json();
      const items = (j.items || []).map(x => { const v = ytId(x.link); return { t: x.title, l: x.link, d: x.pubDate, img: 'https://i.ytimg.com/vi/' + v + '/hqdefault.jpg', v: v }; }).filter(x => x.v);
      try { localStorage.setItem(key, JSON.stringify({ t: Date.now(), items: items })); } catch (e) { }
      return items;
    } catch (e) { return []; }
  }

  let vpOpen = null;
  window.addEventListener('popstate', () => { if (vpOpen) { vpOpen.remove(); vpOpen = null; } });

  const ICO_BACK = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>';
  const ICO_FS = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4"/></svg>';
  const ICO_FS_OFF = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>';
  function iconBtn(cls, svg, label) {
    const b = h('button', { class: cls, 'aria-label': label });
    b.innerHTML = svg;
    return b;
  }

  function playVideo(v, pool, noPush) {
    const rel = (pool || []).filter(x => x.v !== v.v);
    const same = rel.filter(x => x.src === v.src);
    const near = rel.filter(x => x.src !== v.src && (x.tags || []).some(t => (v.tags || []).indexOf(t) >= 0));
    const related = same.concat(near).slice(0, 10);

    const src = id => 'https://www.youtube.com/embed/' + id + '?autoplay=1&rel=0&playsinline=1';
    const fr = h('iframe', { class: 'vpframe', src: src(v.v), allow: 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen', allowfullscreen: 'true', frameborder: '0' });
    const wrap = h('div', { class: 'vpwrap' }, fr);
    const titleEl = h('h2', { class: 'vptitle', text: dec(v.t) });
    const when = v.d ? ' · ' + new Date(v.d).toLocaleDateString('ar-EG') : '';
    const metaEl = h('div', { class: 'vpmeta', text: v.src + when });

    const fsBtn = iconBtn('vpfs', ICO_FS, 'تكبير الشاشة');
    const backBtn = iconBtn('vpback', ICO_BACK, 'رجوع');
    const topbar = h('div', { class: 'vptop' }, backBtn, h('div', { class: 'vptt', text: 'فيديوهات' }), fsBtn);

    const relList = h('div', { class: 'vprel' });
    const relHead = h('div', { class: 'vphead', text: 'فيديوهات تانية' });
    const root = h('div', { class: 'vplayer' },
      topbar, wrap,
      h('div', { class: 'vpbody' },
        titleEl, metaEl,
        h('a', { class: 'vpopen', href: v.l, target: '_blank', rel: 'noopener', text: 'افتح على يوتيوب ↗' }),
        h('p', { class: 'vpadnote', text: 'الإعلانات اللي بتظهر جوه المشغل من يوتيوب نفسه، مش من التطبيق ومقدرناش نشيلها.' }),
        related.length ? relHead : null,
        relList));

    related.forEach(r => {
      const row = h('div', { class: 'vprelrow' },
        h('div', { class: 'vprelthumb' }, r.img ? h('img', { src: r.img, alt: '', loading: 'lazy', on: { error: e => e.target.remove() } }) : null),
        h('div', { class: 'vprelinfo' }, h('div', { class: 'vprelt', text: dec(r.t) }), h('div', { class: 'vprels', text: r.src })));
      row.onclick = () => { root.remove(); vpOpen = null; playVideo(r, pool, true); };
      relList.append(row);
    });

    const close = () => { root.remove(); vpOpen = null; if (!noPush) history.back(); };
    backBtn.onclick = close;
    fsBtn.onclick = () => {
      const el = wrap;
      if (document.fullscreenElement) { (document.exitFullscreen || document.webkitExitFullscreen).call(document); return; }
      if (el.requestFullscreen) el.requestFullscreen().catch(() => root.classList.toggle('vpfson'));
      else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
      else root.classList.toggle('vpfson');
    };
    const onFs = () => {
      const on = !!document.fullscreenElement;
      fsBtn.innerHTML = on ? ICO_FS_OFF : ICO_FS;
      if (!on) root.classList.remove('vpfson');
    };
    document.addEventListener('fullscreenchange', onFs);
    document.addEventListener('webkitfullscreenchange', onFs);

    document.body.append(root);
    vpOpen = root;
    if (!noPush) { try { history.pushState({ vp: 1 }, ''); } catch (e) { } }
    root.scrollTop = 0;
    return root;
  }

  async function videosView() {
    const body = h('div', { class: 'body' });
    view.append(h('div', { class: 'top' }, h('h1', { text: 'فيديوهات' })), body, bottomNav());
    const list = VFEEDS;
    const cbar = h('div', { class: 'fbar' });
    const grid = h('div', { class: 'vgrid' });
    body.append(cbar, grid);
    grid.append(h('div', { class: 'hint small center', style: 'padding:20px', text: 'بنجيب الفيديوهات...' }));
    const all = [];
    await Promise.all(list.map(async f => { (await videoItems(f)).forEach(v => all.push(Object.assign({ src: f.name, tags: f.tags }, v))); }));
    all.sort((a, b) => new Date(b.d || 0) - new Date(a.d || 0));
    let cat = '', shownN = 24;
    const draw = () => {
      grid.textContent = '';
      const shown = cat ? all.filter(x => (x.tags || []).indexOf(cat) >= 0) : all;
      if (!shown.length) { grid.append(h('div', { class: 'empty' }, h('div', { text: '🎬', style: 'font-size:2.6rem' }), h('p', { text: 'مفيش فيديوهات في القسم ده دلوقتي.' }))); return; }
      shown.slice(0, shownN).forEach(v => {
        const card = h('div', { class: 'vcard' },
          h('div', { class: 'vthumb' }, v.img ? h('img', { src: v.img, alt: '', loading: 'lazy', on: { error: e => e.target.remove() } }) : null, h('span', { class: 'vplay', text: '▶' })),
          h('div', { class: 'vt2', text: dec(v.t) }), h('div', { class: 'vs', text: v.src }));
        card.onclick = () => playVideo(v, shown);
        grid.append(card);
      });
      if (shown.length > shownN) {
        const more = h('button', { class: 'vmore', text: 'حمّل أكتر (' + (shown.length - shownN) + ')' });
        more.onclick = () => { shownN += 24; draw(); };
        grid.append(more);
      }
    };
    const chip = (id, label) => {
      const c = h('button', { class: 'fchip' + (cat === id ? ' on' : ''), text: label });
      c.onclick = () => { cat = id; shownN = 24; cbar.querySelectorAll('.fchip').forEach(x => x.classList.remove('on')); c.classList.add('on'); draw(); };
      return c;
    };
    const avail = VCATS.filter(pair => !pair[0] || list.some(f => f.tags.indexOf(pair[0]) >= 0));
    avail.forEach(pair => cbar.append(chip(pair[0], pair[1])));
    draw();
    body.append(h('p', { class: 'hint small center', style: 'padding:14px 12px 90px', text: 'الفيديوهات بتتفرج من مشغل يوتيوب الرسمي، ومفيش تحميل أو إعادة نشر.' }));
  }

  // ---------- quran ----------
  const QAPI = 'https://api.alquran.cloud/v1';
  let qList = null;
  async function quranIndex() {
    if (qList) return qList;
    try { const r = await fetch(QAPI + '/surah'); const j = await r.json(); qList = j.data || []; } catch (e) { qList = []; }
    return qList;
  }
  const qCacheKey = n => 'mc_q_' + n;
  async function quranSurah(n) {
    try { const c = localStorage.getItem(qCacheKey(n)); if (c) return JSON.parse(c); } catch (e) { }
    const r = await fetch(QAPI + '/surah/' + n + '/quran-uthmani'); const j = await r.json();
    const d = j.data || {}; try { localStorage.setItem(qCacheKey(n), JSON.stringify(d)); } catch (e) { }
    return d;
  }
  async function quranView() {
    const body = h('div', { class: 'body' });
    view.append(h('div', { class: 'top' }, h('button', { text: '→', on: { click: () => show('faith') } }), h('h1', { text: 'القرآن الكريم' })), body, bottomNav());
    const srch = h('input', { class: 'fld', placeholder: 'دوّر على سورة', style: 'margin:10px 12px' });
    const list = h('div', {});
    body.append(srch, list);
    const last = localStorage.getItem('mc_q_last');
    const draw = (q) => {
      list.textContent = '';
      const arr = (qList || []).filter(s => !q || s.name.includes(q) || String(s.number) === q);
      if (!arr.length) { list.append(h('p', { class: 'hint small center', style: 'padding:24px', text: 'مفيش نتايج' })); return; }
      arr.forEach(s => list.append(h('div', { class: 'row', on: { click: () => quranRead(s.number) } },
        h('div', { class: 'qnum', text: s.number }),
        h('div', { class: 'sp' }, h('b', { text: s.name.replace('سُورَةُ ', '') }), h('div', { class: 'sub', text: s.numberOfAyahs + ' آية · ' + (s.revelationType === 'Meccan' ? 'مكية' : 'مدنية') })),
        last === String(s.number) ? h('small', { class: 'hint', text: 'بتقرأها' }) : null)));
    };
    srch.oninput = () => draw(srch.value.trim());
    list.append(h('p', { class: 'hint small center', style: 'padding:24px', text: 'بنجيب السور...' }));
    await quranIndex();
    draw('');
  }
  async function quranRead(n) {
    view.replaceChildren();
    const body = h('div', { class: 'body qbody' });
    const title = h('h1', { text: 'السورة ' + n, style: 'font-size:1rem' });
    view.append(h('div', { class: 'top' }, h('button', { text: '→', on: { click: () => show('quran') } }), title), body, bottomNav());
    body.append(h('p', { class: 'hint small center', style: 'padding:24px', text: 'بنجيب الآيات...' }));
    const d = await quranSurah(n);
    body.textContent = '';
    title.textContent = (d.name || '').replace('سُورَةُ ', '') || ('السورة ' + n);
    try { localStorage.setItem('mc_q_last', String(n)); } catch (e) { }
    const wrap = h('div', { class: 'qread' });
    if (n !== 1 && n !== 9) wrap.append(h('div', { class: 'qbism', text: 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ' }));
    (d.ayahs || []).forEach(a => wrap.append(h('div', { class: 'qayah' },
      h('div', { class: 'qtxt', text: a.text }),
      h('div', { class: 'qnum2', text: '﴿' + a.numberInSurah + '﴾' }))));
    body.append(wrap);
    const nav = h('div', { class: 'qnav' },
      h('button', { class: 'btn sec', text: 'السورة اللي قبلها', on: { click: () => n > 1 && quranRead(n - 1) } }),
      h('button', { class: 'btn sec', text: 'السورة اللي بعدها', on: { click: () => n < 114 && quranRead(n + 1) } }));
    body.append(nav);
    body.scrollTop = 0;
  }

  // ---------- admin ----------
  let _adm = null;
  const admNow = () => _adm === true;
  async function isAdmin() {
    if (_adm !== null) return _adm;
    try { const r = await rpc('chat_is_admin'); _adm = r.ok && (await r.json()) === true; } catch (e) { _adm = false; }
    return _adm;
  }
  // ---------- live tv ----------
  const LIVE_ALL = [
    { name: 'قناة الحياة', ch: 'UCWuj6cpZL_T1U508Y082u3g' },
    { name: 'MBC مصر', ch: 'UCnFKsbAof9fRv614I4wJX_w' },
    { name: 'ON Live', ch: 'UCZghOmDezc6OCMzdPaL-j2Q' },
    { name: 'النهار — Al Nahar Live', ch: 'UCzKamNFKCvzLOrqfBUAsD6Q' },
    { name: 'DMC', ch: 'UCEeFa7t5I0fqpcLGF-36TEw' },
    { name: 'CBC', ch: 'UCB6sc84dcg6VQGB_d89sx2g' },
    { name: 'روتانا سينما', ch: 'UC39t9YJ_RzgKmmAkq19lhYw' },
    { name: 'روتانا كلاسيك', ch: 'UCJY3eGNWSFRi5YnQiUyIgRA' },
    { name: 'روتانا كوميدي', ch: 'UCT1OoLRBIy89y2ncU_hbPbw' }
  ];
  function liveView() {
    view.replaceChildren();
    const body = h('div', { class: 'body' });
    view.append(h('div', { class: 'top' }, h('h1', { text: 'بث مباشر' }), h('button', { text: '✕', on: { click: () => show('chats') } })), body, bottomNav());
    const EG_LIVE = [
      { n: "القاهرة والناس", vid: "RBYbt3n9Zs8", s: "ا و" },
      { n: "القاهرة الإخبارية", vid: "VZMzHkbPIwI", s: "ا ا" },
      { n: "إذاعة القرآن الكريم — ماسبيرو", vid: "SIlPKFvEFIA", s: "إ ا" },
      { n: "راديو القرآن الكريم — القاهرة", vid: "dVQTNGs4LmA", s: "ر ا" },
      { n: "قناة أسرتنا (أطفال)", vid: "P6o0nsiFcxU", s: "ق أ" },
      { n: "ماسبيرو دراما", vid: "oEUNOgvim1s", s: "م د" },
      { n: "شمس TV", vid: "VTuwUcup2Fc", s: "ش T" },
      { n: "غزال دراما 24/7", vid: "FVrOapNJCfk", s: "غ د" }
    ];
    const AR_LIVE = [
      { n: "الجزيرة الآن", vid: "bNyUyrR0PHo", s: "ا ا" },
      { n: "الجزيرة", vid: "FelGGahCbS8", s: "ال" },
      { n: "العربية", vid: "n7eQejkXbnM", s: "ال" },
      { n: "الحدث", vid: "au8t81S0tag", s: "ال" },
      { n: "العربي — أخبار", vid: "e2RgSa1Wt5o", s: "ا أ" },
      { n: "سكاي نيوز عربية", vid: "ppgTP8xQQsM", s: "س ن" },
      { n: "الشرق", vid: "f6VpkfV7m4Y", s: "ال" },
      { n: "BBC عربي", vid: "O1pGmVtj2Y8", s: "B ع" },
      { n: "الميادين", vid: "oIuWBQeglfs", s: "ال" },
      { n: "فرانس 24 عربي", vid: "93g513Uth98", s: "ف 2" },
      { n: "DW عربية", vid: "AGkp2AL8e7o", s: "D ع" },
      { n: "TRT عربي", vid: "b-fcHOnDXDc", s: "T ع" },
      { n: "رؤيا", vid: "A1cZxijueg4", s: "رؤ" },
      { n: "قناة الإخبارية", vid: "iw0YDBYgaUU", s: "ق ا" },
      { n: "العربية FM", vid: "73r09e4BxVA", s: "ا F" },
      { n: "كرتون نتورك", vid: "DCOwDr3NaeA", s: "ك ن" },
      { n: "وناسة أطفال", vid: "rnFY4LptMoA", s: "و أ" },
      { n: "بيبي بو", vid: "VeHEr1p5GMQ", s: "ب ب" },
      { n: "كارتون بوكس", vid: "8gL_NiDmV9M", s: "ك ب" },
      { n: "ترتيل — قرآن", vid: "WII_IK1vmB0", s: "ت ق" },
      { n: "نصيحة — قرآن", vid: "KRfHM4-NHqY", s: "ن ق" },
      { n: "ترياق قرآني", vid: "ljIdD6Bjaq8", s: "ت ق" },
      { n: "نور الإحسان", vid: "wneQglPB5gk", s: "ن ا" },
      { n: "الشارقة — قرآن", vid: "PGNdDQLCPy4", s: "ا ق" }
    ];
    const EG_ALL = [
      { n: "إذاعة الأغاني", c: "راديو", ch: "" },
      { n: "إذاعة القرآن الكريم", c: "ديني", ch: "UCzv6uVYjfvE8X-_F3cicWog" },
      { n: "البرنامج العام", c: "راديو", ch: "" },
      { n: "البرنامج الموسيقي", c: "راديو", ch: "" },
      { n: "الشباب والرياضة", c: "راديو", ch: "" },
      { n: "القاهرة الكبرى", c: "راديو", ch: "" },
      { n: "ماسبيرو إف إم", c: "راديو", ch: "" },
      { n: "نايل إف إم", c: "راديو", ch: "" },
      { n: "نجوم إف إم", c: "راديو", ch: "UCDMH4NSh_y-AMKivPCvPIhg" },
      { n: "الشرق الأوسط", c: "راديو", ch: "UCIMti8J7qYjICcr_a39-ocg" },
      { n: "إذاعة الشعبية", c: "راديو", ch: "" },
      { n: "الراديو 9090", c: "راديو", ch: "UCa1_W9axYhyiPAKWNpRITbQ" },
      { n: "ميجا إف إم", c: "راديو", ch: "" },
      { n: "إنرجي مصر", c: "راديو", ch: "" },
      { n: "راديو هيتس", c: "راديو", ch: "" },
      { n: "نغم إف إم", c: "راديو", ch: "" },
      { n: "إكسترا نيوز", c: "أخبار", ch: "" },
      { n: "إكسترا لايف", c: "أخبار", ch: "" },
      { n: "الشروق نيوز", c: "أخبار", ch: "" },
      { n: "نايل نيوز", c: "أخبار", ch: "" },
      { n: "الحدث اليوم", c: "أخبار", ch: "UCUgx6DGLfzubExKFaurEdCg" },
      { n: "تنوير", c: "أخبار", ch: "" },
      { n: "العاصمة", c: "أخبار", ch: "" },
      { n: "صدى البلد", c: "منوع", ch: "UCJWuV-EkLmRrGZ4afwUBenw" },
      { n: "صدى البلد 2", c: "منوع", ch: "" },
      { n: "صدى البلد دراما", c: "مسلسلات", ch: "" },
      { n: "القاهرة والناس 2", c: "منوع", ch: "UCzWdc0aUo0IDk5ysLrt04hw" },
      { n: "النهار", c: "منوع", ch: "UC_9Stre1E-UxrKqYWH4IgiQ" },
      { n: "النهار دراما", c: "مسلسلات", ch: "" },
      { n: "النهار نور", c: "ديني", ch: "" },
      { n: "النهار رياضة", c: "رياضة", ch: "" },
      { n: "النهار لايف", c: "لايف ستايل", ch: "" },
      { n: "دي إم سي", c: "منوع", ch: "" },
      { n: "دي إم سي دراما", c: "مسلسلات", ch: "" },
      { n: "دي إم سي رياضة", c: "رياضة", ch: "" },
      { n: "سي بي سي", c: "منوع", ch: "" },
      { n: "سي بي سي دراما", c: "مسلسلات", ch: "" },
      { n: "سي بي سي سينما", c: "أفلام", ch: "" },
      { n: "سي بي سي إكسترا", c: "منوع", ch: "" },
      { n: "أون", c: "منوع", ch: "UCEHvaZ336u7TIsUQ2c6SAeQ" },
      { n: "أون دراما", c: "مسلسلات", ch: "" },
      { n: "أون سبورت", c: "رياضة", ch: "" },
      { n: "أون سبورت بلس", c: "رياضة", ch: "" },
      { n: "إم بي سي مصر", c: "منوع", ch: "" },
      { n: "إم بي سي مصر 2", c: "منوع", ch: "" },
      { n: "إم بي سي مصر دراما", c: "مسلسلات", ch: "" },
      { n: "الحياة", c: "منوع", ch: "UCOaVzL1wIAVprfD-BB7v24w" },
      { n: "الحياة مسلسلات", c: "مسلسلات", ch: "" },
      { n: "الحياة والناس", c: "منوع", ch: "" },
      { n: "المحور", c: "منوع", ch: "" },
      { n: "دريم", c: "منوع", ch: "" },
      { n: "الشمس", c: "منوع", ch: "" },
      { n: "الشمس دراما", c: "مسلسلات", ch: "" },
      { n: "الغد", c: "منوع", ch: "UC1NpczZhqgkOWhSchw_Npaw" },
      { n: "الشروق", c: "منوع", ch: "" },
      { n: "المصرية", c: "ترفيه", ch: "" },
      { n: "ماسبيرو زمان", c: "عام", ch: "UColf1L4k9OVGwzuwNkzEOLg" },
      { n: "التلفزيون المصري", c: "عام", ch: "" },
      { n: "القناة الأولى", c: "عام", ch: "UCU2EMBWN2XnA4r3kha-EdJQ" },
      { n: "القناة الثانية", c: "عام", ch: "UC9Ubl62nK52VDfMRzrEv4fQ" },
      { n: "مصر الزراعية", c: "عام", ch: "UCi-QCZX2_WlrmJuH1uU3I3g" },
      { n: "نايل تي في", c: "عام", ch: "" },
      { n: "نايل دراما", c: "مسلسلات", ch: "" },
      { n: "نايل سينما", c: "أفلام", ch: "" },
      { n: "نايل فاميلي", c: "عام", ch: "" },
      { n: "نايل كالتشر", c: "ثقافي", ch: "" },
      { n: "نايل كوميدي", c: "كوميدي", ch: "UC91ReovKEu-Z_jyiJdrJrOQ" },
      { n: "نايل لايف", c: "لايف ستايل", ch: "UC6HcohvV5smCi4Epfsu_gWQ" },
      { n: "نايل سبورت", c: "رياضة", ch: "" },
      { n: "نايل سات", c: "أطفال", ch: "" },
      { n: "سينما 1", c: "أفلام", ch: "" },
      { n: "سينما 2", c: "أفلام", ch: "" },
      { n: "سينما وان", c: "أفلام", ch: "" },
      { n: "سيما", c: "منوع", ch: "UCTILIcuPrNoOZO4ht7mAbQg" },
      { n: "زي أفلام", c: "أفلام", ch: "" },
      { n: "بانوراما دراما", c: "مسلسلات", ch: "UCQvvF7ldWA4NktdJbA06Djg" },
      { n: "بانوراما دراما 2", c: "مسلسلات", ch: "" },
      { n: "بيت الدراما", c: "مسلسلات", ch: "UCLWr_6PSd8CbWQw5rHcdtCQ" },
      { n: "توب دراما", c: "مسلسلات", ch: "" },
      { n: "الأتاولة دراما", c: "مسلسلات", ch: "" },
      { n: "الأتاولة سينما", c: "أفلام", ch: "" },
      { n: "الحوانم دراما", c: "مسلسلات", ch: "" },
      { n: "الواحة دراما", c: "مسلسلات", ch: "" },
      { n: "الخلاصة سينما", c: "أفلام", ch: "UCO2TQZh0LLFpBkABdaoRV9Q" },
      { n: "غزال دراما", c: "مسلسلات", ch: "UCgHwImZU6eHxvBjKBae5gWw" },
      { n: "مزيكا", c: "منوع", ch: "UCxIoihijwX4BvHjPGjKrovg" },
      { n: "نجوم", c: "منوع", ch: "" },
      { n: "كراميش", c: "أطفال", ch: "" },
      { n: "قناة أسرتنا", c: "أطفال", ch: "UCWIdqSQekeGmUWlSFeCiEnA" },
      { n: "سبيستون", c: "أطفال", ch: "" },
      { n: "مصر قرآن كريم", c: "ديني", ch: "" },
      { n: "القرآن الكريم", c: "ديني", ch: "UCjOHZLDRqQMGADGZ6vt98qg" },
      { n: "الرحمة", c: "ديني", ch: "UCY9j0n2-prtlMHUnnLA9dTw" },
      { n: "الحكمة", c: "ديني", ch: "UCMKdO6fQs9dE3nqSbXOeafw" },
      { n: "الأزهر", c: "ديني", ch: "UC9rl8fUlMM0BxTQKKGP5YzQ" },
      { n: "الأزهري", c: "ديني", ch: "UCjDOahCNQt77Yu6W4NawBjg" },
      { n: "قناة الناس", c: "ديني", ch: "UC_7rmGviqlPKHV0hdGOpiOQ" },
      { n: "المجد", c: "ديني", ch: "UCwrOzs_R_1zmb5HZr3DDilg" },
      { n: "الزمالك", c: "رياضة", ch: "UCeFU0ebL1MK2KlBFniRs6Iw" },
      { n: "الأهلي", c: "رياضة", ch: "" },
      { n: "بيراميدز", c: "رياضة", ch: "" },
      { n: "سبورت بلس", c: "رياضة", ch: "" },
      { n: "عيون الوطن", c: "منوع", ch: "UC-vbsrBuDPvgGqaWZlUy8Sg" },
      { n: "الوطنية", c: "منوع", ch: "" },
      { n: "إي سبورت 24", c: "رياضة", ch: "" }
    ];
    const frame = h('div', { class: 'tvframe' }, h('div', { class: 'tvph' }, h('div', { style: 'font-size:2rem', text: '📺' }), h('div', { text: 'اختار قناة من تحت' })));
    const cap = h('div', { class: 'tvcap' }, h('span', { class: 'tvdot' }), h('span', { text: 'اختار قناة من تحت' }));
    const screen = h('div', { class: 'tv' }, frame, cap);
    const grid = h('div', { class: 'tvgrid' });
    const count = h('div', { class: 'hint small center', style: 'padding:2px 12px 4px', text: '' });
    const search = h('input', { class: 'tvsearch', type: 'search', placeholder: 'دور على قناة بالاسم…' });
    const play = (c) => {
      frame.textContent = '';
      frame.append(h('iframe', { src: 'https://www.youtube.com/embed/' + c.vid + '?autoplay=1&playsinline=1', allow: 'autoplay; encrypted-media; picture-in-picture', allowfullscreen: true, frameborder: '0' }));
      cap.textContent = '';
      cap.append(h('span', { class: 'tvdot on' }), h('span', { text: c.n }));
      [...grid.querySelectorAll('.tvch')].forEach(el => el.classList.toggle('on', el.dataset.k === c.vid));
    };
    const openLive = (c) => {
      const u = c.ch ? ('https://www.youtube.com/channel/' + c.ch + '/live') : ('https://www.youtube.com/results?search_query=' + encodeURIComponent(c.n + ' بث مباشر'));
      window.open(u, '_blank');
    };
    const card = (c) => {
      const btn = h('button', { class: 'tvch' }, h('span', { class: 'tvav', text: c.s }), h('span', { class: 'tvn', text: c.n }));
      btn.dataset.k = c.vid;
      btn.addEventListener('click', () => play(c));
      return btn;
    };
    const linkCard = (c) => {
      const btn = h('button', { class: 'tvch tvext' }, h('span', { class: 'tvav', text: (c.n || '').slice(0, 2) }), h('span', { class: 'tvn', text: c.n }), h('span', { class: 'tvcat', text: c.c }));
      btn.addEventListener('click', () => openLive(c));
      return btn;
    };
    const draw = (q) => {
      const k = String(q || '').trim();
      const f = (a) => a.filter(c => !k || c.n.includes(k) || (c.c && c.c.includes(k)));
      const eg1 = f(EG_LIVE), ar1 = f(AR_LIVE), eg2 = f(EG_ALL);
      grid.replaceChildren();
      const head = (t) => grid.append(h('div', { class: 'tvghead', text: t }));
      if (eg1.length) { head('مصرية — بتشتغل جوه التطبيق'); eg1.forEach(c => grid.append(card(c))); }
      if (eg2.length) { head('قنوات مصرية — افتحها على يوتيوب'); eg2.forEach(c => grid.append(linkCard(c))); }
      if (ar1.length) { head('عربية — بتشتغل جوه التطبيق'); ar1.forEach(c => grid.append(card(c))); }
      if (!eg1.length && !eg2.length && !ar1.length) grid.append(h('div', { class: 'hint small center', style: 'padding:16px', text: 'مفيش قناة بالاسم دا' }));
      count.textContent = (eg1.length + ar1.length) + ' بتشتغل جوه التطبيق · ' + eg2.length + ' قناة مصرية ببث رسمي';
    };
    search.addEventListener('input', () => draw(search.value));
    draw('');
    body.append(screen, search, count, grid);
    body.append(h('p', { class: 'hint small center', style: 'padding:14px 18px 26px;line-height:1.7', text: 'القنوات اللي فوق في الأول بتشتغل جوه التطبيق على طول. الباقي بيفتح يوتيوب على القناة الرسمية، لأنها مش بتبث ٢٤ ساعة. مفيش بث من أي مصدر غير رسمي.' }));
  }

  // ---------- watchlist ----------
  const WSTAT = { want: 'عايز أشوفه', watching: 'بشوفه', done: 'خلصته' };
  const wlink = u => { const t = String(u || '').trim(); return /^https?:\/\//i.test(t) ? t : ''; };
  async function watchView() {
    view.replaceChildren();
    const body = h('div', { class: 'body' });
    view.append(h('div', { class: 'top' }, h('button', { text: '→', on: { click: () => show('settings') } }), h('h1', { text: 'متابعة' }),
      h('button', { text: '＋', title: 'ضيف حاجة', on: { click: () => watchEdit(null, draw) } })), body, bottomNav());
    const chips = h('div', { class: 'chips', style: 'padding:8px 12px;margin:0' });
    const list = h('div', { style: 'padding:4px 12px 20px' });
    body.append(chips, list,
      h('p', { class: 'hint small center', style: 'padding:4px 18px 26px;line-height:1.7', text: 'قايمة مسلسلات مصرية بأسمائها الرسمية. التطبيق بيحفظ الأسماء واللينك اللي إنت بتحطه بنفسك، ومفيش أي حلقة بتتحفظ أو بتتشغّل من هنا.' }));
    let filter = 'all';
    const drawChips = () => {
      chips.textContent = '';
      const c = (k, t) => h('button', { class: 'chip' + (filter === k ? ' on' : ''), text: t, on: { click: () => { filter = k; draw(); } } });
      chips.append(c('all', 'الكل'), c('want', 'عايز أشوفه'), c('watching', 'بشوفه'), c('done', 'خلصته'));
    };
    async function draw() {
      drawChips();
      list.textContent = '';
      list.append(h('p', { class: 'hint small center', style: 'padding:20px', text: 'بنجيب القايمة...' }));
      const rows = await jget('/rest/v1/chat_watchlist?select=*&user_id=eq.' + uid() + '&order=id.desc');
      list.textContent = '';
      const shown = filter === 'all' ? rows : rows.filter(r => r.status === filter);
      if (!shown.length) {
        list.append(h('div', { class: 'empty' }, h('div', { text: '🍿', style: 'font-size:2.6rem' }), h('p', { text: filter === 'all' ? 'القايمة فاضية. دوس ＋ واكتب اسم مسلسل مصري.' : 'مفيش حاجة في الجزء ده.' })));
        return;
      }
      shown.forEach(r => list.append(watchCard(r, draw)));
    }
    await draw();
  }
  function watchCard(r, reload) {
    const l = wlink(r.link);
    const el = h('div', { class: 'wcard' },
      h('div', { class: 'wtop' }, h('b', { class: 'wt', text: r.title }), h('span', { class: 'wpill ' + r.status, text: WSTAT[r.status] || WSTAT.want })),
      r.note ? h('div', { class: 'wnote', text: r.note }) : null,
      l ? h('div', { class: 'wlink' }, h('span', { text: '🔗' }), h('a', { href: l, target: '_blank', rel: 'noopener noreferrer', text: l.replace(/^https?:\/\//i, '').slice(0, 42) })) : null);
    el.addEventListener('click', e => { if (e.target.tagName !== 'A') watchEdit(r, reload); });
    return el;
  }
  function watchEdit(r, reload) {
    const tIn = h('input', { class: 'fld', placeholder: 'اسم المسلسل المصري', maxlength: 120, value: r ? r.title : '' });
    let st = r ? r.status : 'want';
    const seg = h('div', { class: 'wseg' });
    const segDraw = () => { seg.textContent = ''; Object.keys(WSTAT).forEach(k => seg.append(h('button', { class: 'chip' + (st === k ? ' on' : ''), text: WSTAT[k], on: { click: () => { st = k; segDraw(); } } }))); };
    segDraw();
    const nIn = h('textarea', { class: 'fld', rows: 2, placeholder: 'ملاحظة (اختياري)', maxlength: 300, style: 'resize:none' });
    if (r && r.note) nIn.value = r.note;
    const lIn = h('input', { class: 'fld', placeholder: 'لينك (اختياري) - إنت اللي بتحطه', value: r && r.link ? r.link : '' });
    const go = h('button', { class: 'btn', text: r ? 'حفظ' : 'ضيف للقايمة' });
    const s = modal([h('h3', { text: r ? 'تعديل' : 'ضيف حاجة' }), tIn, seg, nIn, lIn, go,
      r ? h('button', { class: 'btn red', text: 'شيل من القايمة', on: { click: async () => { await api('/rest/v1/chat_watchlist?id=eq.' + r.id, { method: 'DELETE' }); s.remove(); toast('اتشالت'); reload(); } } }) : null,
      h('button', { class: 'btn sec', text: 'إلغاء', on: { click: () => s.remove() } })], true);
    go.onclick = async () => {
      const t = tIn.value.trim();
      if (!t) return toast('اكتب الاسم');
      const payload = { title: t, status: st, note: nIn.value.trim() || null, link: wlink(lIn.value) || null };
      go.disabled = true;
      const res = r
        ? await api('/rest/v1/chat_watchlist?id=eq.' + r.id, { method: 'PATCH', body: JSON.stringify(payload) })
        : await api('/rest/v1/chat_watchlist', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(payload) });
      go.disabled = false;
      if (!res.ok) return toast('مقدرناش نحفظ');
      s.remove(); toast(r ? 'اتحفظ' : 'اتضاف'); reload();
    };
  }

  async function adminView() {
    const body = h('div', { class: 'body' });
    view.append(h('div', { class: 'top' }, h('button', { text: '→', on: { click: () => show('settings') } }), h('h1', { text: 'الإدارة' })), body, bottomNav());
    body.append(h('p', { class: 'hint small center', style: 'padding:20px', text: 'بنحمّل...' }));
    const st = await (await rpc('chat_admin_stats')).json();
    const reps = await (await rpc('chat_admin_reports')).json();
    body.textContent = '';
    const stat = (n, l) => h('div', { class: 'astat' }, h('b', { text: String(n == null ? '—' : n) }), h('span', { text: l }));
    body.append(h('div', { class: 'agrid' }, stat(st.users, 'مستخدم'), stat(st.messages, 'رسالة'), stat(st.groups, 'مجموعة'), stat(st.group_messages, 'رسالة جروب'), stat(st.reports, 'إبلاغ'), stat(st.online_today, 'حساب جديد ٢٤ س')));
    const srch = h('input', { class: 'fld', placeholder: 'دوّر على مستخدم بالاسم أو اليوزر', style: 'margin:6px 12px' });
    const ulist = h('div', {});
    body.append(h('div', { class: 'set-head', text: 'المستخدمين' }), srch, ulist);
    const drawUsers = async () => {
      ulist.textContent = ''; ulist.append(h('p', { class: 'hint small', style: 'padding:12px', text: 'بندوّر...' }));
      const l = await (await rpc('chat_admin_users', { q: srch.value.trim() })).json();
      ulist.textContent = '';
      if (!l || !l.length) { ulist.append(h('p', { class: 'hint small', style: 'padding:12px', text: 'مفيش مستخدمين' })); return; }
      l.forEach(u => ulist.append(h('div', { class: 'row', style: 'cursor:default' },
        avatar(u.avatar_path),
        h('div', { class: 'sp' }, h('b', { text: u.name || 'بدون اسم' }), h('div', { class: 'sub', text: '@' + (u.username || '—') + ' · ' + (u.msgs || 0) + ' رسالة' })),
        h('button', { class: 'mini sec', text: 'حذف', on: { click: () => adminDeleteUser(u) } }))));
    };
    srch.oninput = () => { clearTimeout(srch._t); srch._t = setTimeout(drawUsers, 400); };
    await drawUsers();
    body.append(h('div', { class: 'set-head', text: 'الإبلاغات' }));
    if (!reps || !reps.length) body.append(h('p', { class: 'hint small', style: 'padding:12px', text: 'مفيش إبلاغات' }));
    else reps.forEach(r => body.append(h('div', { class: 'row', style: 'cursor:default' },
      h('div', { class: 'sp' }, h('b', { text: (r.reporter_name || 'حد') + ' بلّغ عن ' + (r.reported_name || 'حد') }), h('div', { class: 'sub', text: r.reason || 'بدون سبب' })))));
    body.append(h('p', { class: 'hint small center', style: 'padding:20px', text: 'صلاحيات الإدارة بتتنفذ على السيرفر، ومحدش يقدر ياخدها من غير ما تتضاف له.' }));
  }
  function adminDeleteUser(u) {
    const go = h('button', { class: 'btn red', text: 'أيوه، احذف الحساب' });
    const s = modal([h('h3', { text: '⚠️ حذف ' + (u.name || 'المستخدم') }),
      h('p', { text: 'هيتمسح حسابه ورسايله ومجموعاته. مفيش رجوع.' }), go,
      h('button', { class: 'btn sec', text: 'لأ، رجوع', on: { click: () => s.remove() } })], true);
    go.onclick = async () => {
      go.disabled = true; go.textContent = 'بيحذف...';
      const r = await rpc('chat_admin_delete_user', { target: u.id });
      const ok = r.ok && (await r.json()) === true;
      s.remove(); toast(ok ? 'الحساب اتمسح' : 'مقدرناش نحذف الحساب');
      if (ok) show('admin');
    };
  }

  // ---------- start ----------
  try { S = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { S = null; }
  applyTheme(getTheme());
  pickSession();
  const hm0 = (location.hash || '').match(/add=([a-z0-9]+)/i);
  if (hm0) sessionStorage.setItem('mc_add', hm0[1]);
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => { });
  window.addEventListener('hashchange', () => { if (ME && /add=/.test(location.hash)) boot(); });
  boot();
})();
