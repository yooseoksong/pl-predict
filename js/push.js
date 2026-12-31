// 이 휴대폰의 알림 권한 받기와 서버 등록
const Push = {
  supported: () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window,
  ios: () => /iPhone|iPad/.test(navigator.userAgent),
  standalone: () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true,
  on: false, message: '',
  async check() {                       // 이미 켠 휴대폰이면 서버에 다시 등록(로그인 계정이 바뀌어도 맞게)
    if (!SERVER || !this.supported() || !Server.token || Notification.permission !== 'granted') return;
    try {
      const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
      if (sub) { await Server.send('pl_push', { p_sub: sub.toJSON() }); this.on = true; }
    } catch (e) {}
  },
  async enable() {
    try {
      // 권한 창은 누른 직후에 띄워야 함 (아이폰)
      if (await Notification.requestPermission() !== 'granted') { this.message = '알림이 차단돼 있어요. 휴대폰 설정에서 이 앱의 알림을 허용해 주세요.'; return; }
      await navigator.serviceWorker.register('sw.js');
      const reg = await navigator.serviceWorker.ready;
      const key = Uint8Array.from(atob(SERVER.vapid.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
      const sub = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      const res = await Server.send('pl_push', { p_sub: sub.toJSON() });
      this.on = !res.error; this.message = res.error ? '등록하지 못했어요. ' + res.error : '켰어요. 잠시 뒤 확인 알림이 와요.';
    } catch (e) { this.message = '알림을 켜지 못했어요. ' + e.message; }
  },
  box() {
    if (!SERVER) return '';
    if (!this.supported() || (this.ios() && !this.standalone()))
      return `<p class="status warn">${this.ios() ? '아이폰은 Safari에서 ‘홈 화면에 추가’한 뒤, 그 아이콘으로 열어야 알림을 켤 수 있어요.' : '이 브라우저는 알림을 지원하지 않아요. Chrome으로 열어주세요.'}</p>`;
    return `<button class="primary" data-push>${this.on ? '이 휴대폰 알림 켜짐 ✓' : '이 휴대폰에서 알림 허용하기'}</button><p class="status" role="status">${this.message}</p>`;
  }
};
if (SERVER && Push.supported()) navigator.serviceWorker.register('sw.js').catch(() => {});
