// 푸시 알림을 받아 보여주는 부분. 화면 파일은 저장(캐시)하지 않아 항상 최신 앱이 열립니다.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(clients.claim()));
self.addEventListener('push', e => {
  const d = e.data ? e.data.json() : {};
  const title = d.title || '픽마감', body = d.body || '';
  e.waitUntil(Promise.all([
    self.registration.showNotification(title, { body, icon: 'icon-192.png', tag: d.tag }),
    // 종 버튼의 알림함에서 같은 문구를 보여주기 위해 적어 둠
    d.tag && caches.open('pl-notice').then(c => c.put('./n/' + d.tag.slice(1), new Response(JSON.stringify({ title, body })))),
  ]));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil((async () => {
    await (await caches.open('pl-notice')).put('./go', new Response(e.notification.tag));   // 앱이 읽고 해당 화면으로 이동
    const [open] = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (!open) return clients.openWindow('./');
    open.postMessage('notice');
    return open.focus();
  })());
});
