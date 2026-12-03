const CACHE='rainlift-shell-v2.3.3';
const ASSETS=['./','./index.html','./style.css?v=2.3.3','./app.js?v=2.3.3','./data.js?v=2.3.3','./performance.js?v=2.3.3','./records.js?v=2.3.3','./records-ui.js?v=2.3.3','./progression.js?v=2.3.3','./health.js?v=2.3.3','./health-sync.js?v=2.3.3','./ai-report.js?v=2.3.3','./ai-client.js?v=2.3.3','./ai-context.js?v=2.3.3','./ai-brief.js?v=2.3.3','./ai-ui.js?v=2.3.3','./ai-day.js?v=2.3.3','./ai-plan.js?v=2.3.3','./training-science.js?v=2.3.3','./health-ui.js?v=2.3.3','./exercise-meta.js?v=2.3.3','./body-profile.js?v=2.3.3','./load.js?v=2.3.3','./backup.js?v=2.3.3','./body-ui.js?v=2.3.3','./manifest.webmanifest','./icon-192.png','./icon-512.png'];
const assetURL=path=>new URL(path,self.registration.scope).href;
// Revalidate the complete shell together; a new worker must not repackage old HTTP assets.
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(ASSETS.map(path=>new Request(assetURL(path),{cache:'reload'})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('rainlift-shell-')&&key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url);
 if(event.request.method!=='GET'||url.origin!==self.location.origin)return;
 if(event.request.mode==='navigate'){
  event.respondWith(caches.open(CACHE).then(cache=>cache.match(assetURL('./index.html'))).then(cached=>cached||fetch(event.request)));return;
 }
 const allowed=ASSETS.map(assetURL);
 if(allowed.includes(url.href))event.respondWith(caches.open(CACHE).then(cache=>cache.match(event.request)).then(cached=>cached||fetch(event.request)));
});
