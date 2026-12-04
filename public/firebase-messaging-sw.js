/* GharTak FCM & Web Push Background Service Worker */
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { notification: { title: 'GharTak · Official Reply', body: event.data ? event.data.text() : 'Your report was heard.' } };
  }

  const notif = payload.notification || payload.data || {};
  const title = notif.title || 'GharTak · Your report was heard';
  const body = notif.body || notif.message || 'An agency replied to a Pune Metro exit alert.';
  const targetUrl = (payload.data && payload.data.url) || notif.url || '/helpers';

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag: (payload.data && payload.data.replyId) || 'ghartak-official-reply',
      data: { url: targetUrl },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/helpers';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.navigate(targetUrl).catch(() => {});
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
