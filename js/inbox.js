// 알림함(보드 탭의 종 버튼)과, 알림을 눌렀을 때 해당 화면으로 이동
let inbox = [], inboxOpen = false, inboxError = '', inboxTexts = {};
const NOTICE_CACHE = 'pl-notice';
const seenId = () => { try { return Number(localStorage.getItem('pl-seen')) || 0; } catch (e) { return 0; } };
const unread = () => inbox.some(n => n.id > seenId());

async function loadInbox() {
  if (!SERVER || !Server.token) { inbox = []; return; }
  const res = await Server.rpc('pl_inbox', { p_token: Server.token });
  if (!Array.isArray(res)) { inboxError = '알림 목록을 불러오지 못했어요.'; return; }
  inbox = res; inboxError = '';
  try {                                   // 휴대폰에 실제로 온 문구가 있으면 그대로 보여줌
    const cache = await caches.open(NOTICE_CACHE);
    for (const n of inbox) { const hit = await cache.match('./n/' + n.id); if (hit) inboxTexts[n.id] = await hit.json(); }
  } catch (e) {}
}
function noticeText(n) {
  if (inboxTexts[n.id]) return [inboxTexts[n.id].title, inboxTexts[n.id].body];
  if (n.kind === 'hello') return ['알림이 켜졌어요 ⚽', `${n.ctx.name}님, 이제 마감 전에 알려드릴게요.`];
  const kind = n.kind === 'deadline' ? (n.ctx.minutes >= 360 ? 'halfDay' : 'lastCall') : n.kind;
  return buildNotice(kind, n.ctx, () => (n.id % 97) / 97);   // 열 때마다 문구가 바뀌지 않게
}
// 답글·댓글·반응 알림이 가리키는 댓글
function noticeComment(n) {
  const all = Object.values(state.comments || {}).flat();
  const id = n.ctx.c || (n.kind === 'reaction' && n.ctx.key ? n.ctx.key.split(':')[0] : null);
  if (id) return all.find(c => c.id === id);
  if (n.kind !== 'reply' && n.kind !== 'comment') return null;
  return all.find(c => player(c.by)?.name === n.ctx.from && Math.abs(c.at - n.at) < 5);   // 댓글 번호가 없는 예전 알림은 시각으로 찾음
}
// 알림함에는 누가 무슨 말을 했는지 그대로 보여줌
function inboxItem(n) {
  const c = noticeComment(n);
  if (!c) { const [title, body] = noticeText(n); return `<b>${esc(title)}</b><span>${esc(body)}</span>`; }
  const all = Object.values(state.comments).flat();
  const quote = (label, x) => x ? `<small>${label}: ${esc(x.text)}</small>` : '';
  if (n.kind === 'reaction') return `<b>${esc(n.ctx.emoji)} ${esc(n.ctx.from)}님의 반응</b>${quote('내 댓글', c)}`;
  return `<b>${n.kind === 'reply' ? '💬' : '📣'} ${esc(n.ctx.from)}님의 ${n.kind === 'reply' ? '답글' : '한마디'}</b><span>${esc(c.text)}</span>`
    + (n.kind === 'reply' ? quote('내 댓글', all.find(x => x.id === c.parent)) : '');
}
function inboxPop() {
  if (!inboxOpen) return '';
  const items = inbox.map(n => `<li><button data-notice="${n.id}">${inboxItem(n)}<time>${ago(n.at)}</time></button></li>`).join('');
  return `<div class="pop"><div class="info person inbox" role="dialog" aria-modal="true" aria-label="알림"><button class="x" data-inboxclose aria-label="닫기">✕</button><div class="scroll">
    <h2>알림</h2>${inboxError ? `<p class="status warn">${inboxError}</p>` : items ? `<ul>${items}</ul>` : '<p class="empty">아직 온 알림이 없어요.</p>'}</div></div></div>`;
}
async function openInbox() {
  inboxOpen = true; matchOpen = viewing = null; render();
  await refresh(); await loadInbox();
  if (inbox.length) try { localStorage.setItem('pl-seen', inbox[0].id); } catch (e) {}
  if (inboxOpen) render();
}

// 알림이 가리키는 화면으로 이동
function goNotice(n) {
  inboxOpen = false; matchOpen = viewing = null; closet = false; replyTo = pickFor = null; notice = '';
  if (lockY !== null) lockY = 0;
  const all = Object.entries(state.comments || {});
  const commentId = noticeComment(n)?.id;
  const found = all.find(([, list]) => list.some(c => c.id === commentId));
  const no = Number(found ? found[0] : n.ctx.round);
  const round = rounds.some(r => r.no === no) ? no : null;
  if (n.kind === 'deadline' || n.kind === 'result') { tab = 'sheet'; viewNo.sheet = round; }
  else if (n.kind !== 'hello') { tab = 'board'; viewNo.board = round; }
  scrollTo(0, 0); render();
  if (tab !== 'board' || n.kind === 'hello') return;
  const target = commentId && document.querySelector(`#view > .talk li[data-c="${CSS.escape(commentId)}"]`);
  (target || document.querySelector('#view > .talk'))?.scrollIntoView({ block: 'center' });
  target?.querySelector('.bubble').classList.add('flash');
}

// 휴대폰 알림을 눌러서 들어온 경우 (sw.js 가 어떤 알림인지 적어 둠)
let going = false;
async function followNotice() {
  if (going || !SERVER || !me() || !rounds.length || !('caches' in window)) return;
  going = true;
  try {
    const cache = await caches.open(NOTICE_CACHE), hit = await cache.match('./go');
    if (hit) {
      const id = Number((await hit.text()).slice(1));
      await cache.delete('./go');
      await refresh(); await loadInbox();
      const n = inbox.find(x => x.id === id);
      if (n) goNotice(n); else render();
    }
  } catch (e) {} finally { going = false; }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') followNotice(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', () => followNotice());
