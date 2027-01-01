self.addEventListener('push', (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch {}
  const isCall = payload.data?.screen === 'ChatCall';
  const title = payload.title || 'Vildash Network Jangi';
  event.waitUntil(self.registration.showNotification(title, {
    body: payload.body || 'There is a new Jangi update.',
    tag: isCall ? `jangi-call-${payload.data?.roomName || 'active'}` : undefined,
    requireInteraction: isCall,
    vibrate: isCall ? [700, 300, 700, 300, 1000] : [200, 100, 200],
    actions: isCall ? [
      { action: 'answer', title: 'Answer' },
      { action: 'decline', title: 'Decline' },
    ] : [],
    data: payload.data || {},
    icon: '/favicon.ico',
    badge: '/favicon.ico',
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const data = event.notification.data || {};
    const target = new URL('/', self.location.origin);
    if (data.screen === 'ChatCall' && data.roomName) {
      target.searchParams.set('incomingCallAction', event.action || 'open');
      target.searchParams.set('roomName', data.roomName);
    }
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if (new URL(client.url).origin !== self.location.origin) continue;
      if (typeof client.navigate === 'function') await client.navigate(target.href);
      if ('focus' in client) return client.focus();
    }
    return self.clients.openWindow(target.href);
  })());
});
