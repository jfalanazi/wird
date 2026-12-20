/* يُحمَّل داخل عامل الخدمة: يعرض التذكير ويفتح التطبيق عند النقر */

/* سجل آخر إشعار استلمه هذا الجهاز، ليعرف التطبيق هل وصل وهل عُرض */
function logReceipt(entry) {
  return caches
    .open('wird-push-log')
    .then((c) => c.put('last', new Response(JSON.stringify(entry), { headers: { 'content-type': 'application/json' } })))
    .catch(() => undefined);
}

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (_) {
    /* إشعار بلا محتوى */
  }
  const at = Date.now();
  event.waitUntil(
    self.registration
      .showNotification(data.title || 'ورد التدبر', {
        body: data.body || 'وردك اليوم ينتظرك.',
        icon: 'icon-192.png',
        badge: 'icon-192.png',
        tag: 'wird-reminder',
        lang: 'ar',
        dir: 'rtl',
        data: { url: self.registration.scope },
      })
      .then(
        () => logReceipt({ at, shown: true }),
        (e) => logReceipt({ at, shown: false, error: String((e && e.message) || e).slice(0, 200) }),
      ),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || self.registration.scope;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) if ('focus' in c) return c.focus();
      return self.clients.openWindow(url);
    }),
  );
});
