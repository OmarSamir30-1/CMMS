/* عامل الخدمة: يستقبل إشعارات نظام الصيانة حتى لو البرنامج مقفول */
const CFG = 'cmms-cfg-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

async function getCfg() {
  try { const c = await caches.open(CFG); const r = await c.match('./__cfg'); return r ? await r.json() : null; } catch (e) { return null; }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { title: 'نظام الصيانة', body: e.data ? e.data.text() : '' }; }
  e.waitUntil((async () => {
    const base = { body: d.body || '', icon: 'icon-192.png', badge: 'icon-64.png', dir: 'rtl', lang: 'ar', tag: d.tag || 'cmms', data: d };
    if (d.type === 'ack') {
      const old = await self.registration.getNotifications({ tag: d.tag });
      old.forEach(n => n.close());
      await self.registration.showNotification(d.title, Object.assign(base, { silent: true, renotify: false }));
      await sleep(6000);
      (await self.registration.getNotifications({ tag: d.tag })).forEach(n => n.close());
      return;
    }
    if (d.type === 'test') return self.registration.showNotification(d.title, Object.assign(base, { vibrate: [300, 100, 300] }));
    // أخبر نوافذ البرنامج المفتوحة (لو موجودة) عشان الإنذار الداخلي يشتغل فوراً
    (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).forEach(c => c.postMessage({ cmms: 'push', wo_id: d.wo_id }));
    return self.registration.showNotification(d.title, Object.assign(base, {
      requireInteraction: true, renotify: true,
      vibrate: d.urgent ? [800, 200, 800, 200, 800, 200, 1200] : [500, 200, 500, 200, 800],
      actions: [{ action: 'ack', title: '✅ تم الاستلام' }, { action: 'open', title: 'فتح الطلب' }]
    }));
  })());
});

async function ack(d) {
  const cfg = await getCfg();
  const sub = await self.registration.pushManager.getSubscription();
  if (!cfg || !sub || !d.wo_id) throw new Error('no cfg');
  const r = await fetch(cfg.url + '/rest/v1/rpc/ack_wo_push', {
    method: 'POST', headers: { apikey: cfg.key, Authorization: 'Bearer ' + cfg.key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_endpoint: sub.endpoint, p_secret: cfg.secret, p_id: d.wo_id })
  });
  if (!r.ok) throw new Error('ack ' + r.status);
}

async function openApp(d) {
  const url = new URL('./', self.registration.scope).href + (d && d.wo_id ? '#wo=' + d.wo_id : '');
  const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const w of wins) {
    if (w.url.startsWith(self.registration.scope)) {
      try { await w.focus(); } catch (_) {}
      w.postMessage({ cmms: 'open', wo_id: d && d.wo_id });
      return;
    }
  }
  return self.clients.openWindow(url);
}

self.addEventListener('notificationclick', e => {
  const n = e.notification, d = n.data || {};
  n.close();
  e.waitUntil((async () => {
    if (e.action === 'ack') {
      try { await ack(d); }
      catch (err) { return openApp(d); }
      return;
    }
    return openApp(d);
  })());
});

self.addEventListener('pushsubscriptionchange', e => {
  e.waitUntil((async () => {
    const cfg = await getCfg(); if (!cfg || !cfg.vapid) return;
    const sub = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: cfg.vapid });
    const j = sub.toJSON();
    await fetch(cfg.url + '/rest/v1/rpc/push_resubscribe', {
      method: 'POST', headers: { apikey: cfg.key, Authorization: 'Bearer ' + cfg.key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_old: e.oldSubscription ? e.oldSubscription.endpoint : null, p_secret: cfg.secret, p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth })
    });
  })());
});
