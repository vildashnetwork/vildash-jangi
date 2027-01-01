self.addEventListener('push', (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch {}
  const title = payload.title || 'Vildash Network Jangi';
  event.waitUntil(self.registration.showNotification(title, {
    body: payload.body || 'There is a new Jangi update.',
    data: payload.data || {},
    icon: '/favicon.ico',
    badge: '/favicon.ico',
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if ('focus' in client) return client.focus();
    }
    return self.clients.openWindow('/');
  })());
});
