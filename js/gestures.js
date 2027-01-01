// 손가락(또는 마우스) 밀기: 보드·시트지는 라운드 이동, 아래 탭 바는 탭 이동
if (!window.PHONE_FRAME) (() => {
  const view = document.querySelector('#view'), nav = document.querySelector('#tabs');
  let swallow = false;                       // 밀고 난 직후의 클릭은 무시
  const quiet = () => { swallow = true; setTimeout(() => swallow = false, 60); };
  addEventListener('click', e => { if (swallow) { e.stopPropagation(); e.preventDefault(); } }, true);
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

  let s = null;
  document.addEventListener('pointerdown', e => {          // 내용 아래 빈 곳에서 밀어도 되도록 화면 전체에서 받음
    if (!e.isPrimary || window.dragging || !canSwipe() || e.target.closest('.pop, select, #tabs')) return;
    s = { x: e.clientX, y: e.clientY, dx: 0, on: false, t: Date.now(), back: inSub(), v: 0, px: e.clientX, pt: e.timeStamp };
  });
  addEventListener('pointermove', e => {
    if (!s) return;
    const dx = e.clientX - s.x, dy = e.clientY - s.y;
    if (!s.on) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) return void (s = null);   // 세로 스크롤
      if (Math.abs(dx) < 10) return;
      s.on = true; window.dragging = true; document.body.classList.add('dragging', 'sliding');
      s.gap = view.offsetWidth;                            // 옆 화면까지의 거리 (한 화면 폭: 겹치지 않음)
      for (const step of [-1, 1]) addPeek(step);          // 아직 준비 전이면 지금 만듦
      if (s.back) { s.page = view.querySelector(':scope > .page'); s.under = view.querySelector(':scope > .peek'); s.under.style.top = `calc(${scrollY}px - env(safe-area-inset-top))`; }
      else
      view.querySelectorAll(':scope > .peek').forEach(el => { el.style.left = el.dataset.step * s.gap + 'px'; el.style.top = document.body.dataset.tab === 'profile' ? scrollY + 'px' : ''; });
    }
    if (e.timeStamp > s.pt) { s.v = (e.clientX - s.px) / (e.timeStamp - s.pt); s.px = e.clientX; s.pt = e.timeStamp; }   // 손가락 속도 (px/ms)
    if (s.back) { s.dx = Math.max(0, dx); return place(s, s.dx); }
    s.dx = canMove(Math.sign(-dx)) ? dx : dx / 4;                                      // 끝에서는 덜 따라옴
    view.style.transform = `translateX(${s.dx}px)`;
  });
  // 뒤로가기: 지금 화면은 손가락을 따라가고, 이전 화면은 아래에서 30%만큼 천천히 따라 나옴
  const place = ({ page, under }, x) => {
    const w = view.offsetWidth, rest = 1 - x / w;
    page.style.transform = `translateX(${x}px)`;
    under.style.transform = `translateX(${-.3 * w * rest}px)`; under.style.setProperty('--dim', .14 * rest);
  };
  function finishBack(e, st) {
    const { dx, page, under, pt } = st, w = view.offsetWidth, v = e.timeStamp - pt > 100 ? 0 : st.v;   // 멈췄다 놓으면 속도 0
    const go = e.type === 'pointerup' && (v > .4 ? dx > 20 : v > -.1 && dx > w / 2);                    // 빠르게 튕기거나, 절반 넘게 끌었을 때만
    const done = () => { page.style.transform = under.style.transform = under.style.top = ''; document.body.classList.remove('sliding'); window.dragging = false; if (go) moveRound(-1); };
    if (calm) return done();
    const to = go ? w : 0, timing = { duration: Math.max(160, 340 * Math.abs(to - dx) / w), easing: 'cubic-bezier(.22,.8,.3,1)', fill: 'forwards' };
    const at = x => [`translateX(${x}px)`, `translateX(${-.3 * w * (1 - x / w)}px)`];
    const a = page.animate([{ transform: at(dx)[0] }, { transform: at(to)[0] }], timing);
    const b = under.animate([{ transform: at(dx)[1] }, { transform: at(to)[1] }], timing);
    a.onfinish = () => { done(); a.cancel(); b.cancel(); };
  }
  const end = e => {
    if (!s) return;
    const st = s, { dx, on, t, gap } = s; s = null;
    if (!on) return;
    quiet(); document.body.classList.remove('dragging');
    if (st.back) return finishBack(e, st);
    const step = Math.sign(-dx), flick = Math.abs(dx) > 30 && Date.now() - t < 250;
    const go = e.type === 'pointerup' && (Math.abs(dx) > innerWidth * .22 || flick) && canMove(step);
    const done = () => { view.style.transform = ''; document.body.classList.remove('sliding'); view.querySelectorAll(':scope > .peek').forEach(el => el.style.left = el.style.top = ''); window.dragging = false; };
    if (calm) { if (go) moveRound(step); return done(); }
    const slide = (from, to) => view.animate([{ transform: `translateX(${from}px)` }, { transform: `translateX(${to}px)` }], { duration: 160, easing: 'ease-out', fill: 'forwards' });
    const a = slide(dx, go ? -step * gap : 0);
    a.onfinish = () => { view.style.transform = ''; a.cancel(); if (go) moveRound(step); done(); };
  };
  addEventListener('pointerup', end); addEventListener('pointercancel', end);

  // 아래 탭 바: 잡고 끌면 알약 모양 표시가 따라오고, 놓은 곳의 탭으로 이동
  const pill = nav.querySelector('.pill'), buttons = [...nav.querySelectorAll('button')];
  const under = x => buttons.reduce((best, b) => { const c = r => Math.abs(r.left + r.width / 2 - x); return c(b.getBoundingClientRect()) < c(best.getBoundingClientRect()) ? b : best; });
  let d = null;
  nav.addEventListener('pointerdown', e => { if (e.isPrimary) d = { x: e.clientX, on: false }; });
  nav.addEventListener('pointermove', e => {
    if (!d) return;
    if (!d.on) { if (Math.abs(e.clientX - d.x) < 8) return; d.on = true; nav.setPointerCapture(e.pointerId); nav.classList.add('drag'); }
    const box = nav.getBoundingClientRect(), w = pill.offsetWidth, scale = box.width / nav.offsetWidth;
    pill.style.left = Math.max(4, Math.min(nav.offsetWidth - w - 4, (e.clientX - box.left) / scale - w / 2)) + 'px';
    const over = under(e.clientX); buttons.forEach(b => b.classList.toggle('over', b === over));
  });
  const drop = e => {
    if (!d) return;
    const on = d.on; d = null;
    if (!on) return;
    nav.classList.remove('drag'); buttons.forEach(b => b.classList.remove('over'));
    if (e.type === 'pointerup') under(e.clientX).click();
    quiet(); placePill();
  };
  nav.addEventListener('pointerup', drop); nav.addEventListener('pointercancel', drop);
})();

// 손가락 벌리기·두 번 누르기 확대 막기 (아이폰 사파리는 화면 설정만으로는 안 막힘)
for (const type of ['gesturestart', 'gesturechange', 'dblclick']) document.addEventListener(type, e => e.preventDefault(), { passive: false });
// 팝업이 떠 있으면 손가락 움직임은 팝업 안에서만 씀 (끝에 닿아도 뒤 화면으로 넘어가지 않게)
let popY = 0, popX = 0, startY = 0;
document.addEventListener('touchstart', e => { popY = startY = e.touches[0].clientY; popX = e.touches[0].clientX; }, { passive: true });
document.addEventListener('touchmove', e => {
  if (!e.target.closest('.pop')) return;
  const box = e.target.closest('.person .scroll'), y = e.touches[0].clientY, down = y > popY; popY = y;
  const stuck = !box || (down ? box.scrollTop <= 0 : box.scrollTop + box.clientHeight >= box.scrollHeight - 1);
  if (stuck && e.cancelable) e.preventDefault();
}, { passive: false });

// 시트지는 화면이 위아래로 끌리지 않게 (경기 목록이 넘칠 때만 목록 안에서 스크롤)
document.addEventListener('touchmove', e => {
  if (document.body.dataset.tab !== 'sheet' || window.dragging || e.target.closest('.pop')) return;
  const list = e.target.closest('.matches'), dx = e.touches[0].clientX - popX, dy = e.touches[0].clientY - startY;
  if (Math.abs(dy) > Math.abs(dx) && (!list || list.scrollHeight <= list.clientHeight + 1) && e.cancelable) e.preventDefault();
}, { passive: false });

// 보드 맨 위에서 아래로 당기면 새로고침 (새 댓글·답글 받기)
if (!window.PHONE_FRAME) (() => {
  const tip = document.createElement('div'); tip.id = 'pull'; tip.setAttribute('role', 'status'); document.body.append(tip);
  tip.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v5h-5"/></svg><span></span>';
  const icon = tip.querySelector('svg'), words = tip.querySelector('span');
  const NEED = 70;                                     // 이만큼 당겨야 새로고침
  let p = null, busy = false;
  const page = document.querySelectorAll('#head, #view');
  let settle = 0;
  // 움직임 설정(transition)은 끝나면 꼭 지움. 남아 있으면 좌우로 밀 때 화면이 튐
  const shift = (y, smooth) => {
    clearTimeout(settle);
    page.forEach(el => { el.style.transition = smooth ? 'transform .28s cubic-bezier(.2,.8,.3,1)' : ''; el.style.transform = y ? `translateY(${y}px)` : ''; });
    if (smooth) settle = setTimeout(() => page.forEach(el => el.style.transition = ''), 300);
  };
  const stretch = dy => innerHeight * (1 - 1 / (dy * .6 / innerHeight + 1));   // 당길수록 조금씩 무거워지고 끝은 없음
  // state: '' 숨김, 'pull' 당기는 중, 'spin' 불러오는 중, 그 밖의 글자는 실패 안내
  const show = (state, y, turn = 0) => {
    words.textContent = state === 'pull' || state === 'spin' ? '' : state;
    tip.classList.toggle('spin', state === 'spin'); tip.classList.toggle('text', !!words.textContent); tip.classList.toggle('on', !!state);
    tip.setAttribute('aria-label', state === 'spin' ? '새로고침 중' : words.textContent);
    tip.style.transform = `translate(-50%, ${y}px)`; icon.style.transform = state === 'pull' ? `rotate(${turn}deg)` : '';
  };
  // 손가락이 화면 아래 끝에서 떨어지면 아이폰이 '뗐다'를 안 알려줄 때가 있음.
  // 그래서 움직임이 잠깐 없으면 놓은 것으로 봄
  let idle = 0;
  const wait = () => { clearTimeout(idle); idle = setTimeout(() => end({ type: 'touchend' }), 700); };
  const move = e => {
    if (!p) return;
    const dx = e.touches[0].clientX - p.x, dy = e.touches[0].clientY - p.y;
    if (window.dragging || (!p.dy && Math.abs(dx) > Math.abs(dy))) { p = null; clearTimeout(idle); shift(0); return show('', 0); }   // 좌우 밀기는 그대로
    p.dy = Math.max(0, dy);
    const y = stretch(p.dy);
    shift(y); show(p.dy < 12 ? '' : 'pull', Math.max(4, y / 2 - 18), p.dy * 3);
    if (p.dy) wait();
  };
  document.addEventListener('touchstart', e => {
    if (p && p.dy) end({ type: 'touchend' });            // 끝났다는 알림을 못 받은 이전 당김 마무리
    p = !busy && e.touches.length === 1 && document.body.dataset.tab === 'board' && scrollY <= 0 && !e.target.closest('.pop, #tabs, input, select')
      ? { x: e.touches[0].clientX, y: e.touches[0].clientY, dy: 0 } : null;
    if (!p) return;
    // 당기는 중에 화면이 다시 그려져도 신호를 받도록 누른 곳에 직접 연결
    const el = e.target, off = () => { el.removeEventListener('touchmove', move); el.removeEventListener('touchend', done); el.removeEventListener('touchcancel', done); };
    const done = ev => { off(); end(ev); };
    el.addEventListener('touchmove', move, { passive: true }); el.addEventListener('touchend', done); el.addEventListener('touchcancel', done);
  }, { passive: true });
  const end = async e => {
    clearTimeout(idle);
    if (!p) return;
    const go = p.dy >= NEED; p = null;
    if (!go) { shift(0, true); return show('', 0); }
    busy = true; shift(48, true); show('spin', 10);
    const began = Date.now();
    try {
      await refresh(); await loadInbox(); render();
      await new Promise(ok => setTimeout(ok, 600 - (Date.now() - began)));      // 너무 빨리 사라져 안 보이지 않게
      show(SERVER && !fixtureInfo.live ? '연결을 확인해 주세요' : '', 10);
    } catch (err) { show('불러오지 못했어요', 10); }
    shift(0, true);
    setTimeout(() => { show('', 0); busy = false; }, words.textContent ? 1500 : 0);
  };
})();

// 화면 끝에서 더 끌어도 아래 탭 바가 같이 딸려 움직이지 않게 (아이폰의 튕김 막기)
if (!window.PHONE_FRAME && /iPhone|iPad/.test(navigator.userAgent)) (() => {
  let x = 0, y = 0, sideways = null;
  document.addEventListener('touchstart', e => { x = e.touches[0].clientX; y = e.touches[0].clientY; sideways = null; }, { passive: true });
  document.addEventListener('touchmove', e => {
    const dx = e.touches[0].clientX - x, dy = e.touches[0].clientY - y;
    x += dx; y += dy;
    if (sideways === null && (dx || dy)) sideways = Math.abs(dx) > Math.abs(dy);
    // 팝업·시트지는 위에서 따로 처리
    if (sideways || !dy || !e.cancelable || document.body.dataset.tab === 'sheet' || e.target.closest('.pop')) return;
    const end = document.scrollingElement.scrollHeight - innerHeight;
    if (e.target.closest('#tabs') || (dy > 0 ? scrollY <= 0 : scrollY >= end - 1)) e.preventDefault();
  }, { passive: false });
})();
