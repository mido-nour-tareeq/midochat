const CACHE='mc-v62';
self.addEventListener('install',e=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==CACHE).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
  const r=e.request; if(r.method!=='GET')return;
  const u=new URL(r.url); if(u.origin!==location.origin)return;
  if(/version\.json$/.test(u.pathname)){e.respondWith(fetch(r,{cache:'no-store'}).catch(()=>caches.match(r)));return;}
  const nav=r.mode==='navigate';
  e.respondWith(
    fetch(r,nav?{cache:'no-store'}:{cache:'no-cache'})
      .then(res=>{const c=res.clone();caches.open(CACHE).then(x=>x.put(r,c));return res})
      .catch(()=>caches.match(r).then(x=>x||caches.match('./')))
  );
});
self.addEventListener('push',e=>{let d={};try{d=e.data.json()}catch(x){d={title:'ميدو شات',body:e.data?e.data.text():''}}
e.waitUntil(self.registration.showNotification(d.title||'ميدو شات',{body:d.body||'',icon:'icon-192.png',badge:'icon-192.png',tag:d.tag||'mc',data:{url:d.url||'./'}}))});
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(l=>{for(const w of l){if('focus' in w)return w.focus()}return self.clients.openWindow(e.notification.data&&e.notification.data.url||'./')}))});
