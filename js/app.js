const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const won = n => (n > 0 ? '+' : '') + n.toLocaleString('ko-KR') + '원';
const fmt = t => new Date(t).toLocaleString('ko-KR', { timeZone:'Asia/Seoul', month:'numeric', day:'numeric', weekday:'short', hour:'2-digit', minute:'2-digit', hour12:false });
let state = Store.load(), rounds = [], tab = 'board', viewNo = { board:null, sheet:null }, drafts = {}, notice = '', statCat = 'prize', closet = false;
const me = () => state.players.find(p => p.id === state.me);
const player = id => state.players.find(p => p.id === id);
const entriesOf = no => state.entries[no] || {};
const label = p => `${esc(p.nick)} <small class="real">${esc(p.name)}</small>`;
const byName = (a, b) => a.name.localeCompare(b.name, 'ko') || a.nick.localeCompare(b.nick, 'ko');

async function refresh() {
  if (SERVER) {                       // 라운드 구성과 마감은 서버가 정함
    rounds = buildRounds(await Server.pull(state), state.frozen || []);
    Store.save(state); return;
  }
  const fixtures = await loadFixtures();
  // 마감이 지난 라운드는 경기 구성을 고정. 단, 연기되거나 일주일 넘게 옮겨진 경기는 빼서 새 날짜의 라운드로 보냄
  const byId = new Map(fixtures.map(m => [m.id, m]));
  state.frozen = (state.frozen || []).map(r => {
    const times = r.ids.map(id => Date.parse(byId.get(id)?.kickoff)).filter(t => !isNaN(t)).sort((a, b) => a - b);
    const middle = times[Math.floor(times.length / 2)];
    return { no: r.no, ids: r.ids.filter(id => Math.abs(Date.parse(byId.get(id)?.kickoff) - middle) <= 7 * 86400e3) };
  }).filter(r => r.ids.length);
  rounds = buildRounds(fixtures, state.frozen);
  // 저장해 둔 옛 일정으로는 라운드를 확정하지 않음
  if (fixtureInfo.live) for (const r of rounds) if (Date.now() >= r.deadline && !state.frozen.some(f => f.no === r.no))
    state.frozen.push({ no: r.no, ids: r.matches.map(m => m.id) });
  Store.save(state);
}
const boardDefault = () => (rounds.filter(r => Date.now() >= r.deadline).pop() || rounds[0]).no;
const sheetDefault = () => {
  const cur = rounds.filter(r => Date.now() >= r.deadline).pop();
  if (cur && !entriesOf(cur.no)[state.me] && cur.matches.some(m => Date.parse(m.kickoff) > Date.now())) return cur.no;
  return (rounds.find(r => Date.now() < r.deadline) || rounds[rounds.length - 1]).no;
};
const roundNav = (key, r) => `<div class="nav"><button data-move="-1" data-key="${key}" aria-label="이전 라운드" ${r === rounds[0] ? 'disabled' : ''}>‹</button>
  <div class="pick-round"><select id="round-${key}" data-round="${key}" aria-label="라운드 고르기">${rounds.map(x =>
    `<option value="${x.no}" ${x.no === r.no ? 'selected' : ''}>${x.no}라운드${key === 'sheet' && entriesOf(x.no)[state.me] ? ' ✓' : ''}</option>`).join('')}</select><small>${r.matches.length}경기</small></div>
  <button data-move="1" data-key="${key}" aria-label="다음 라운드" ${r === rounds[rounds.length - 1] ? 'disabled' : ''}>›</button></div>`;

// 팀의 최근 5경기 승무패 (왼쪽이 오래된 경기, 오른쪽이 가장 최근)
let formTeam = null;
function recentForm(team) {
  return rounds.flatMap(r => r.matches).filter(m => m.status === 'finished' && m.score && (m.home === team || m.away === team))
    .sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff)).slice(-5)
    .map(m => { const d = (m.score[0] - m.score[1]) * (m.home === team ? 1 : -1); return d > 0 ? ['w', '승'] : d < 0 ? ['l', '패'] : ['d', '무']; });
}
function formPop() {
  if (!formTeam) return '';
  const list = recentForm(formTeam);
  return `<div class="pop"><div class="info" role="dialog" aria-modal="true" aria-label="${TEAMS[formTeam]} 최근 전적"><button class="x" data-formclose aria-label="닫기">✕</button>
    <div class="vs">${logo(formTeam)}<b>${TEAMS[formTeam]}</b></div>
    ${list.length ? `<ol class="form">${list.map(([k, t]) => `<li class="${k}">${t}</li>`).join('')}</ol><span>최근 ${list.length}경기 · 오른쪽이 가장 최근</span>` : '<span>아직 끝난 경기가 없어요.</span>'}</div></div>`;
}
const teamButton = (code, inner, cls = '') => `<button class="${cls}" data-form="${code}" aria-label="${TEAMS[code]} 최근 5경기 보기">${inner}</button>`;

const badge = n => `<i class="pt p${n}">${n}점</i>`;
function board() {
  const r = rounds.find(x => x.no === (viewNo.board || boardDefault()));
  const open = Date.now() < r.deadline, res = roundResult(r, open ? {} : entriesOf(r.no));
  const paid = !!RULES.prizes[res.rows.length];
  const missing = state.players.filter(p => !entriesOf(r.no)[p.id]);
  // 마감 전에는 참가자만 보여주고 예측은 가림
  const begun = r.matches.some(m => m.status === 'finished') || res.live;   // 끝났거나 경기 중인 경기가 있음
  const ranked = !open && begun && new Set(res.rows.map(x => x.total)).size > 1;
  const rows = open ? state.players.map(p => ({ id:p.id, preds:{}, points:{} })) : [...res.rows];
  rows.sort((a, b) => (ranked || res.done ? a.rank - b.rank : 0) || byName(player(a.id), player(b.id)));
  const head = r.matches.map(m => {
    const live = m.status === 'live' && m.score, done = m.status === 'finished' || live;   // 경기 중에는 현재 스코어를 빨간 글씨로
    return `<th scope="col"><button class="match ${live ? 'wait live' : done ? 'done' : open ? '' : 'wait'}" data-match="${m.id}" aria-pressed="${matchOpen === m.id}" aria-label="${TEAMS[m.home]} 대 ${TEAMS[m.away]} 경기 정보">
      ${logo(m.home)}<b>${done ? m.score[0] : m.status === 'postponed' ? '연' : '-'}</b>
      <b>${done ? m.score[1] : m.status === 'postponed' ? '기' : '-'}</b>${logo(m.away)}</button></th>`; }).join('');
  const picked = r.matches.find(m => m.id === matchOpen);
  const info = !picked || formTeam ? '' : `<div class="pop"><div class="info" role="dialog" aria-modal="true" aria-label="경기 정보"><button class="x" data-match="${picked.id}" aria-label="닫기">✕</button><div class="vs">${teamButton(picked.home, logo(picked.home), 'crest')}<b>${TEAMS[picked.home]} vs ${TEAMS[picked.away]}</b>${teamButton(picked.away, logo(picked.away), 'crest')}</div><span>${fmt(picked.kickoff)} (한국시간)</span><span>${STADIUMS[picked.home]}</span></div></div>`;
  const body = rows.map(row => { const p = player(row.id); const shown = !open && (res.done || begun);
    return `<tr class="${row.id === state.me ? 'mine' : ''}">
    <th scope="row"><button class="who" data-who="${p.id}" aria-label="${esc(p.nick)} 프로필 보기"><span class="badge ${shown && row.rank <= 3 ? 'medal' + row.rank : ''}">${shown ? row.rank : '-'}</span>${avatarSVG(p.look, 17)}<span class="nm">${esc(p.nick)}<small class="real">${esc(p.name)}</small>${row.late ? '<em>지각 -2.5</em>' : ''}</span></button></th>
    ${r.matches.map(m => { const v = row.preds[m.id], pt = row.points[m.id];
      return `<td><div class="pick ${pt === undefined ? '' : 'p' + pt} ${!open && m.status !== 'finished' ? 'wait' : ''} ${m.status === 'live' && pt !== undefined ? 'live' : ''}">${open ? '<b class="hide">?</b><b class="hide">?</b>' : `<b>${v ? v[0] : '-'}</b><b>${v ? v[1] : '-'}</b>`}<small>${pt === undefined ? '&nbsp;' : pt + '점'}</small></div></td>`; }).join('')}
    <td class="total">${open ? '-' : row.total}</td></tr>`; }).join('');
  const prizes = res.rows.map(row => `<li class="${row.rank === 1 ? 'first' : ''}"><span class="no">${row.rank}</span><button class="name nm" data-who="${row.id}">${label(player(row.id))}</button>
    <span class="score">${row.total}점</span><b class="money ${row.prize < 0 ? 'neg' : ''}">${won(row.prize)}</b></li>`).join('');
  return roundNav('board', r)
    + (open ? deadlineBox(r) + '<p class="status">마감 후에 모두의 예측이 공개돼요.</p>'
            : `<p class="status">${res.done ? '라운드 종료' : `진행 중 · ${r.matches.filter(m => m.status === 'finished').length}경기 종료${res.live ? ' · <span class="livenote">빨간 점수는 지금 스코어로 끝날 때의 예상</span>' : ''}`} </p>`)
    + info + `<div class="board"><table><thead><tr><th class="label"><span>홈</span><span>원정</span></th>${head}<th class="total">총점</th></tr></thead><tbody>${body}</tbody></table></div>`
    + (open ? '' : `${missing.length ? `<p class="status">미제출: ${missing.map(label).join(', ')}</p>` : ''}
      ${!res.done ? '' : `<h3>상금 배분</h3>
      ${!res.rows.length ? '<p class="empty">이 라운드에 제출한 사람이 없어요.</p>' : paid ? `<ul class="standings">${prizes}</ul>` : '<p class="status">3명 이상 참가해야 상금이 계산돼요.</p>'}`}`) + comments(r.no);
}

// 밀어서 라운드 이동
const roundIndex = () => { const cur = viewNo[tab] || (tab === 'board' ? boardDefault() : sheetDefault()); return rounds.findIndex(r => r.no === cur); };
const inSub = () => tab === 'profile' && !!closet;          // 프로필 하위 화면은 오른쪽으로 밀면 뒤로
const canSwipe = () => !!me() && (tab === 'board' || tab === 'sheet' || inSub());
const canMove = step => inSub() ? step === -1 : !!rounds[roundIndex() + step];
function moveRound(step) { if (!canMove(step)) return; if (inSub()) { closet = false; renamed = false; alertError = ''; delete texts.nick; delete texts.name; scrollTo(0, 0); return render(); } viewNo[tab] = rounds[roundIndex() + step].no; notice = ''; matchOpen = null; render(); }
// 미는 동안 양옆에 붙여 둘 이전·다음 라운드 화면
function peek(step) {
  if (inSub()) {
    const saved = closet, el = document.createElement('div'); el.className = 'peek'; el.inert = true;
    closet = false; el.innerHTML = `${SUBTITLE}<div class="flow">${profile()}</div>`; closet = saved; return el;
  }
  const saved = viewNo[tab], savedNotice = notice; viewNo[tab] = rounds[roundIndex() + step].no; notice = '';
  const el = document.createElement('div'); el.className = 'peek'; el.inert = true; el.innerHTML = tab === 'board' ? board() : sheet();
  viewNo[tab] = saved; notice = savedNotice;
  el.querySelectorAll('[id]').forEach(x => x.removeAttribute('id'));
  el.querySelectorAll('.submit').forEach(x => { el.classList.add('has-submit'); x.remove(); });   // 밀리는 화면에는 버튼을 넣지 않고 자리만 맞춤
  return el;
}
// 양옆 라운드는 손대기 전에 미리, 한 번에 하나씩 만들어 숨겨 둠 (밀기 시작할 때 멈칫하지 않게)
let warmTimers = [];
function addPeek(step) {
  const view = document.querySelector('#view');
  if (!canMove(step) || view.querySelector(`:scope > .peek[data-step="${step}"]`)) return;
  const el = peek(step); el.dataset.step = step; view.append(el);
}
function warm() {
  warmTimers.forEach(clearTimeout);
  warmTimers = canSwipe() ? [-1, 1].map((step, i) => setTimeout(() => { if (!window.dragging) addPeek(step); }, 200 + i * 120)) : [];
}
let lockY = null;
function lockPage(on) {
  const st = document.body.style;
  if (on && lockY === null) { lockY = scrollY; Object.assign(st, { position:'fixed', top:`-${lockY}px`, left:'0', right:'0' }); }
  else if (!on && lockY !== null) { const y = lockY; lockY = null; Object.assign(st, { position:'', top:'', left:'', right:'' }); scrollTo(0, y); }
  document.documentElement.classList.toggle('locked', on);
}
function placePill() {
  const b = document.querySelector('#tabs button[aria-current="page"]'), pill = document.querySelector('#tabs .pill');
  if (b && pill) { pill.style.left = b.offsetLeft + 'px'; pill.style.width = b.offsetWidth + 'px'; }
}

const EMOJIS = ['👍','❤️','😂','🔥','😮','😢'];
let renamed = false, matchOpen = null, replyTo = null, pickFor = null, texts = {};
// 입력한 글자에서 첫 이모티콘 하나만 꺼냄 (가족, 국기, 피부색 조합 포함)
const firstEmoji = text => [...new Intl.Segmenter().segment(text)].map(x => x.segment)
  .find(x => /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20E3/u.test(x));
const ago = t => { const m = Math.floor((Date.now() - t) / 60000); return m < 1 ? '방금' : m < 60 ? m + '분 전' : m < 1440 ? Math.floor(m / 60) + '시간 전' : Math.floor(m / 1440) + '일 전'; };
const commentForm = (no, parent, hint) => { const k = no + ':' + (parent || ''); return `<form class="say" data-no="${no}" data-parent="${parent || ''}">
  <input id="say-${k}" name="search-say" data-text="${k}" maxlength="200" autocomplete="off" aria-label="${hint}" placeholder="${hint}" value="${esc(texts[k] || '')}"><button>등록</button></form>`; };
function comments(no) {
  const all = (state.comments || {})[no] || [];
  const tree = (parent, depth) => all.filter(c => (c.parent || null) === parent).map(c => {
    const p = player(c.by);
    const used = Object.entries(c.reactions).filter(([, who]) => who.length).map(([e, who]) =>
      `<button data-react="${esc(e)}" data-id="${c.id}" data-no="${no}" aria-pressed="${who.includes(state.me)}">${e} ${who.length}</button>`).join('');
    return `<li data-c="${c.id}"><div class="bubble"><button class="face" data-who="${p.id}" aria-label="${esc(p.nick)} 프로필 보기">${avatarSVG(p.look, 22)}</button><div><p class="by"><button class="name" data-who="${p.id}">${label(p)}</button> <time>${ago(c.at)}</time></p><p>${esc(c.text)}</p>
      <div class="acts">${used}<button data-pick="${c.id}" aria-label="이모티콘 반응">＋🙂</button><button data-reply="${c.id}">답글</button></div>
      ${pickFor === c.id ? `<div class="acts picker">${EMOJIS.map(e => `<button data-react="${e}" data-id="${c.id}" data-no="${no}">${e}</button>`).join('')}<input id="emo-${c.id}" class="emo" data-emo="${c.id}" data-no="${no}" autocomplete="off" aria-label="다른 이모티콘 입력" placeholder="다른 이모티콘"></div>` : ''}
      ${replyTo === c.id ? commentForm(no, c.id, p.nick + '님에게 답글') : ''}</div></div>
      ${all.some(x => x.parent === c.id) ? `<ul class="${depth < 2 ? 'sub' : 'flat'}">${tree(c.id, depth + 1)}</ul>` : ''}</li>`; }).join('');
  return `<section class="talk"><h3>서로 응원의 한마디 <small>${all.length}</small></h3>${commentForm(no, null, '응원 한마디 남기기')}
    ${all.length ? `<ul>${tree(null, 0)}</ul>` : '<p class="empty">아직 댓글이 없어요. 첫 한마디를 남겨보세요.</p>'}</section>`;
}

function left(deadline) {
  const s = Math.max(0, Math.floor((deadline - Date.now()) / 1000));
  return `${Math.floor(s / 86400)}일 ${Math.floor(s / 3600) % 24}시간 ${Math.floor(s / 60) % 60}분 ${s % 60}초`;
}
// 마감 1시간 이내이고 아직 안 냈으면 상자가 천천히 깜빡임
const urgent = (deadline, mine) => !mine && deadline - Date.now() > 0 && deadline - Date.now() <= 3600e3;
const deadlineBox = r => `<div class="deadline ${urgent(r.deadline, entriesOf(r.no)[state.me]) ? 'urgent' : ''}" data-mine="${entriesOf(r.no)[state.me] ? 1 : ''}"><span>예측 마감</span><strong>${fmt(r.deadline)}</strong>
  <div class="count"><b class="timer" data-deadline="${r.deadline}">${left(r.deadline)}</b><span>남음</span></div></div>`;

const short = t => { const d = new Date(Date.parse(t) + 9 * 3600e3), two = n => String(n).padStart(2, '0');
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}<br>${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`; };

// 마감된 라운드의 시트지 위쪽: 끝났으면 최종 순위와 상금, 진행 중이면 현재 순위
function rankBox(r) {
  const res = roundResult(r, entriesOf(r.no)), played = r.matches.filter(m => m.status === 'finished').length;
  const paid = res.done && !!RULES.prizes[res.rows.length];
  const rows = [...res.rows].sort((a, b) => a.rank - b.rank || byName(player(a.id), player(b.id)));
  const title = res.done ? '최종 순위' : res.live ? `예상 순위 · 경기 중 스코어 반영` : played ? `현재 순위 · ${played}경기 종료` : '마감됨 · 아직 끝난 경기가 없어요';
  const items = !res.done && !played && !res.live ? '' : rows.map(row => { const p = player(row.id);
    return `<li class="${row.id === state.me ? 'mine' : ''}"><span class="badge ${row.rank <= 3 ? 'medal' + row.rank : ''}">${row.rank}</span>
      <button class="name" data-who="${p.id}">${label(p)}</button><span class="pts">${row.total}점${paid ? `<b class="${row.prize < 0 ? 'neg' : ''}">${won(row.prize)}</b>` : ''}</span></li>`; }).join('');
  return `<div class="ranking"><p><b>${title}</b><span>마감 ${fmt(r.deadline)}</span></p>
    ${items ? `<ol style="grid-template-rows:repeat(${Math.ceil(rows.length / 2)},auto)">${items}</ol>` : ''}</div>`;
}

function sheet() {
  const r = rounds.find(x => x.no === (viewNo.sheet || sheetDefault()));
  const mine = entriesOf(r.no)[state.me], now = Date.now(), closed = now >= r.deadline;
  const canEdit = m => m.status === 'scheduled' && Date.parse(m.kickoff) > now && (!closed || !mine);
  const d = drafts[r.no] || (drafts[r.no] = JSON.parse(JSON.stringify(mine ? mine.preds : {})));
  const any = r.matches.some(canEdit);
  const msg = !closed ? (mine ? '제출 완료. 마감 전까지 수정할 수 있어요.' : '아직 제출하지 않았어요.')
    : mine ? '제출한 예측이 확정됐어요.' : any ? '마감이 지났어요. 지금 내면 남은 경기만 입력할 수 있고 -2.5점에서 시작해요.' : '마감된 라운드예요.';
  const step = (m, i) => `<span class="step">${[-1, 1].map(n => `<button data-step-score="${n}" data-m="${m.id}" data-i="${i}" aria-label="${TEAMS[i ? m.away : m.home]} 득점 ${n > 0 ? '올리기' : '내리기'}" ${canEdit(m) ? '' : 'disabled'}>${n > 0 ? '+' : '−'}</button>`).join('')}</span>`;
  const input = (m, i) => `<input id="s-${m.id}-${i}" data-m="${m.id}" data-i="${i}" name="search-score" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="2" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="done" aria-label="${TEAMS[i ? m.away : m.home]} 득점" value="${d[m.id]?.[i] ?? ''}" ${canEdit(m) ? '' : 'disabled'}>`;
  return roundNav('sheet', r) + (closed ? rankBox(r) : deadlineBox(r)) + `<p class="status ${closed && !mine && any ? 'warn' : ''}">${msg}</p>
    ${any ? `<button class="dice" data-dice="${r.no}"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5" fill="none" stroke="currentColor" stroke-width="2"/><g fill="currentColor"><circle cx="8.500" cy="8.500" r="1.700"/><circle cx="12" cy="12" r="1.700"/><circle cx="15.500" cy="15.500" r="1.700"/></g></svg>랜덤 채우기</button>` : ''}
    <div class="line sides"><span></span><span class="home">홈</span><span></span><span></span><span></span><span>원정</span><span></span></div>
    <ul class="matches">${r.matches.map(m => `<li><span class="when">${short(m.kickoff)}</span>
      <div class="line">${step(m, 0)}${teamButton(m.home, TEAMS[m.home] + logo(m.home), 'home side')}${input(m, 0)}<span>:</span>${input(m, 1)}${teamButton(m.away, logo(m.away) + TEAMS[m.away], 'side')}${step(m, 1)}</div></li>`).join('')}</ul>
    <p class="status ${notice === '저장했어요.' ? '' : 'warn'}" role="alert">${notice}</p>${any ? submitButton(r, mine, d) : ''}`;
}
// 낸 그대로면 '제출 완료'(색 없음), 하나라도 바꾸면 '수정 저장'
const changed = (r, mine, d) => r.matches.some(m => m.status === 'scheduled' && Date.parse(m.kickoff) > Date.now()
  && [0, 1].some(i => String(d[m.id]?.[i] ?? '') !== String(mine.preds[m.id]?.[i] ?? '')));
function submitButton(r, mine, d) {
  const same = !!mine && !changed(r, mine, d);
  const undo = mine && !same ? `<button class="undo" data-undo="${r.no}" >제출한 픽으로 되돌리기</button>` : '';
  return `<div class="submit">${undo}<button class="primary ${same ? 'done' : ''}" data-submit="${r.no}" ${same ? 'disabled' : ''}>${!mine ? '제출하기' : same ? '제출 완료' : '수정 저장'}</button></div>`;
}
function markSubmit() {                 // 점수를 바꾸는 즉시 버튼 글자를 맞춤
  const b = $('#dock [data-submit]'); if (!b) return;
  const r = rounds.find(x => x.no === Number(b.dataset.submit)), mine = entriesOf(r.no)[state.me]; if (!mine) return;
  b.parentElement.outerHTML = submitButton(r, mine, drafts[r.no]);
  if (notice === '저장했어요.') { notice = ''; const p = $('#view > [role=alert]'); if (p) p.textContent = ''; }
}

// 입력 가능한 경기를 무작위 스코어로 채움 (제출은 따로)
function randomFill(no) {
  const goals = () => { const x = Math.random(); return String(x < .28 ? 0 : x < .62 ? 1 : x < .85 ? 2 : x < .96 ? 3 : 4); };
  const r = rounds.find(x => x.no === no), closed = Date.now() >= r.deadline;
  if (closed && entriesOf(no)[state.me]) return;
  for (const m of r.matches) if (m.status === 'scheduled' && Date.parse(m.kickoff) > Date.now()) (drafts[no] = drafts[no] || {})[m.id] = [goals(), goals()];
  notice = '';
}

let submitting = false;
async function submit(no) {
  const r = rounds.find(x => x.no === no), mine = entriesOf(no)[state.me], now = Date.now(), closed = now >= r.deadline;
  if (closed && mine) { notice = '마감이 지나 수정할 수 없어요.'; return render(); }
  const preds = {}, targets = r.matches.filter(m => m.status === 'scheduled' && Date.parse(m.kickoff) > now);
  for (const m of targets) {
    const v = drafts[no]?.[m.id];
    if (!v || v.some(x => x === '' || x == null) || v.length < 2) { notice = `${TEAMS[m.home]} : ${TEAMS[m.away]} 스코어를 채워주세요.`; return render(); }
    preds[m.id] = [Number(v[0]), Number(v[1])];
  }
  if (SERVER) {
    if (submitting) return;
    submitting = true; notice = '저장하는 중…'; render();
    const res = await Server.send('pl_submit', { p_no: no, p_preds: preds });
    submitting = false;
    if (res.error) { notice = res.error; await refresh(); return render(); }
  }
  (state.entries[no] = state.entries[no] || {})[state.me] = { preds, late: closed };
  viewNo.sheet = no; notice = '저장했어요.'; Store.save(state); render();
}

// 끝난 라운드 전체의 개인 성적
function records() {
  const all = rounds.map(r => ({ r, res: roundResult(r, entriesOf(r.no)) })).filter(x => x.res.done && x.res.rows.length);
  const list = state.players.map(p => {
    const s = { p, wins: 0, prize: 0, total: 0, played: 0, exact: 0, hit: 0, games: 0, late: 0, best: null, history: [] };
    for (const { r, res } of all) {
      const row = res.rows.find(x => x.id === p.id); if (!row) continue;
      const paid = !!RULES.prizes[res.rows.length];
      s.played++; s.total += row.total; s.prize += row.prize; if (paid && row.rank === 1) s.wins++; if (row.late) s.late++;
      s.best = s.best === null ? row.total : Math.max(s.best, row.total);
      for (const m of r.matches) if (m.status === 'finished') {
        s.games++; if (row.points[m.id] > 0) s.hit++;
        if (String(row.preds[m.id]) === String(m.score)) s.exact++;
      }
      s.history.push({ no: r.no, total: row.total, rank: row.rank, of: res.rows.length, prize: row.prize, paid });
    }
    s.avg = s.played ? s.total / s.played : null;
    s.rate = s.games ? s.hit / s.games * 100 : null;
    return s;
  });
  return { count: all.length, list };
}
const num = (v, unit, d = 0) => v === null ? '-' : v.toFixed(d) + unit;
const CATS = {
  prize: { name:'누적 상금', val:s => s.played ? s.prize : null, show:s => s.played ? won(s.prize) : '-' },
  wins:  { name:'우승 횟수', val:s => s.wins, show:s => s.wins + '회' },
  avg:   { name:'평균 승점', val:s => s.avg, show:s => num(s.avg, '점', 1) },
  total: { name:'누적 승점', val:s => s.played ? s.total : null, show:s => s.played ? s.total + '점' : '-' },
  exact: { name:'스코어 적중', val:s => s.exact, show:s => s.exact + '회' },
  rate:  { name:'승무패 적중률', val:s => s.rate, show:s => num(s.rate, '%') },
  best:  { name:'최고 라운드', val:s => s.best, show:s => s.best === null ? '-' : s.best + '점' },
  late:  { name:'지각 횟수', val:s => s.late, show:s => s.late + '회' } };

function stats() {
  const { count, list } = records(), c = CATS[statCat], v = s => c.val(s) ?? -Infinity;
  const rows = [...list].sort((a, b) => v(b) - v(a) || byName(a.p, b.p)).map(s => { const rank = list.filter(o => v(o) > v(s)).length + 1;
    return `<li class="${rank === 1 && count ? 'first' : ''}"><span class="no">${count ? rank : '-'}</span><button class="face" data-who="${s.p.id}" aria-label="${esc(s.p.nick)} 프로필 보기">${avatarSVG(s.p.look, 26)}</button>
      <button class="name nm" data-who="${s.p.id}">${label(s.p)}</button><b class="money ${v(s) < 0 && v(s) > -Infinity ? 'neg' : ''}">${c.show(s)}</b></li>`; }).join('');
  return `<div class="chips cats">${Object.entries(CATS).map(([k, x]) => `<button data-cat="${k}" aria-pressed="${k === statCat}">${x.name}</button>`).join('')}</div>
    <h3>${c.name} 순위</h3><p class="status">끝난 라운드 ${count}개 · 참가자 ${list.length}명</p><ul class="standings">${rows}</ul>`;
}

// 알림 설정 (실제 발송은 서버 연결 후)
// 마감(00:00) 몇 분 전인지로 저장
const span = min => [[Math.floor(min / 1440), '일'], [Math.floor(min / 60) % 24, '시간'], [min % 60, '분']].filter(x => x[0]).map(x => x.join('')).join(' ');
const clock = min => { const day = Math.ceil(min / 1440), t = day * 1440 - min, two = n => String(n).padStart(2, '0');
  return `${day === 1 ? '전날' : day === 2 ? '이틀 전' : day + '일 전'} ${two(Math.floor(t / 60))}:${two(t % 60)}`; };
const MAX_ALERTS = 6, MAX_MINUTES = 7 * 1440;
let alertError = '';
const saveMe = () => { Store.save(state); if (SERVER) Server.profile(me()); };

function addAlert(min) {
  const a = alertsOf(me());
  if (!(Number.isInteger(min) && min > 0 && min <= MAX_MINUTES)) alertError = '1분 전부터 7일 전까지 정할 수 있어요.';
  else if (a.times.includes(min)) alertError = '이미 있는 시간이에요.';
  else if (a.times.length >= MAX_ALERTS) alertError = `마감 알림은 ${MAX_ALERTS}개까지예요.`;
  else { a.times = [...a.times, min].sort((x, y) => y - x); me().alerts = a; alertError = ''; saveMe(); }
}
const TOGGLES = [['reply', '내 댓글에 답글', ''], ['reaction', '내 댓글에 이모티콘 반응', ''], ['comment', '새 응원 댓글', '누가 댓글을 남길 때마다'],
  ['result', '라운드 결과 발표', '순위가 확정됐을 때'], ['witty', '지난 결과를 반영한 문구', '끄면 기본 문구로만 보내요']];
const alertsOf = p => { const a = { on:true, reply:true, reaction:true, comment:false, result:true, witty:true, ...p.alerts };
  a.times = a.times || (a.hours ? a.hours.map(h => h * 60) : [720, 180]); delete a.hours; return a; };
const toggle = (key, name, sub, checked, off) => `<button class="set" role="switch" aria-checked="${checked}" data-alert="${key}" ${off ? 'disabled' : ''}><span>${name}${sub ? `<small>${sub}</small>` : ''}</span><i></i></button>`;

// 스탯 칸과 라운드별 성적 (내 프로필과 친구 프로필이 같이 씀)
function record(p) {
  const s = records().list.find(x => x.p.id === p.id);
  const tile = k => `<button data-stat="${k}" aria-label="${CATS[k].name} 순위 보기"><span>${CATS[k].name} ›</span><b class="${k === 'prize' && s.prize < 0 ? 'neg' : ''}">${CATS[k].show(s)}</b></button>`;
  const rows = [...s.history].reverse().map(h => `<li class="go"><button class="nm" data-goto="${h.no}" aria-label="${h.no}라운드 보드 보기">${h.no}라운드 ›</button><span>${h.paid ? `${h.rank}위 / ${h.of}명` : '-'}</span>
    <span class="score">${h.total}점</span><b class="money ${h.prize < 0 ? 'neg' : ''}">${h.paid ? won(h.prize) : '-'}</b></li>`).join('');
  return { tiles: `<div class="tiles">${Object.keys(CATS).map(tile).join('')}</div>`, history: rows ? `<ul class="standings">${rows}</ul>` : '<p class="empty">아직 끝난 라운드가 없어요.</p>' };
}
let viewing = null;
function personPop() {
  const p = viewing && player(viewing); if (!p) return '';
  const { tiles, history } = record(p);
  return `<div class="pop"><div class="info person" role="dialog" aria-modal="true" aria-label="${esc(p.nick)} 프로필"><button class="x" data-unview aria-label="닫기">✕</button><div class="scroll">
    ${p.id === state.me ? `<button class="gome" data-gome aria-label="내 프로필 탭으로 이동">${avatarSVG(p.look, 96)}<h2>${label(p)} ›</h2></button>` : `${avatarSVG(p.look, 96)}<h2>${label(p)}</h2>`}<h3>스탯</h3>${tiles}<h3>라운드별 성적</h3>${history}</div></div></div>`;
}

const SUBTITLE = '<h1 class="subtitle">프로필</h1>';
const BACK = '<button class="back" data-closet="0" aria-label="뒤로"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button>';
const fixtureStatus = () => fixtureInfo.live ? `경기 일정: 실시간 연결됨 (${fmt(new Date(fixtureInfo.time).toISOString())} 갱신)`
  : `경기 일정: 연결 안 됨 · ${fixtureInfo.time ? '마지막으로 받은 일정' : '앱에 저장된 일정 (12/31 기준)'}을 보여줘요`;

function profile() {
  const p = me();
  const theme = THEMES[p.color] ? p.color : 'green';
  if (closet === 'theme') return `${BACK}<h3>앱 색상</h3><div class="themes">${Object.entries(THEMES).map(([k, [name, c]]) =>
    `<button data-color-pick="${k}" aria-pressed="${k === theme}"><i style="background:${c}"></i>${name}</button>`).join('')}</div>`;
  if (closet === 'alerts') {
    const a = alertsOf(p);
    return `${BACK}<h3>알림 설정</h3>${Push.box()}${toggle('on', '푸시 알림 받기', '끄면 아무 알림도 오지 않아요', a.on)}
      <h3>마감 알림 (미제출일 때만)</h3>
      <ul class="times">${a.times.map(t => `<li><span>마감 ${span(t)} 전<small>${clock(t)}</small></span><button data-untime="${t}" aria-label="${span(t)} 전 알림 삭제">✕</button></li>`).join('') || '<li><span>마감 알림이 없어요.</span></li>'}</ul>
      <form id="before" class="addtime"><fieldset ${a.on ? '' : 'disabled'}><legend>마감 얼마 전</legend>
        <input id="bh" type="number" inputmode="numeric" min="0" max="168" placeholder="0" aria-label="시간"><span>시간</span>
        <input id="bm" type="number" inputmode="numeric" min="0" max="59" placeholder="0" aria-label="분"><span>분 전</span><button>추가</button></fieldset></form>
      <form id="at" class="addtime"><fieldset ${a.on ? '' : 'disabled'}><legend>날짜와 시각</legend>
        <select id="ad" aria-label="날짜"><option value="1">전날</option><option value="2">이틀 전</option><option value="3">3일 전</option></select>
        <input id="at-time" type="time" value="21:00" required aria-label="시각"><button>추가</button></fieldset></form>
      <p class="status warn" role="alert">${alertError}</p>
      <h3>그 밖의 알림</h3>${TOGGLES.map(([k, name, sub]) => toggle(k, name, sub, a[k], !a.on)).join('')}`;
  }
  if (closet) {
    const pick = (kind, set) => `<div class="chips">${Object.entries(set).map(([k, v]) => `<button data-wear="${kind}" data-val="${k}" aria-pressed="${p.look[kind] === k}"><span class="sw" style="background:${v.body || v.color}"></span>${v.name}</button>`).join('')}</div>`;
    return `${BACK}<div class="stage sticky">${avatarSVG(p.look, 76)}</div>
      <h3>내 이름</h3><form id="rename"><label>별명<input id="nick" name="search-nick" data-text="nick" required maxlength="8" autocomplete="off" value="${esc(texts.nick ?? p.nick)}">
      </label><label>본명<input id="name" name="search-realname" readonly value="${esc(p.name)}"></label><button class="primary">저장</button></form>
      <p class="status" role="status">${renamed ? '저장했어요.' : ''}</p>
      <h3>일상복</h3>${pick('top', Object.fromEntries(Object.entries(TOPS).slice(0, 5)))}
      <h3>유니폼</h3>${pick('top', Object.fromEntries(Object.entries(TOPS).slice(5)))}
      <h3>바지</h3>${pick('pants', PANTS)}`;
  }
  const { tiles, history } = record(p);
  return `<div class="me">${avatarSVG(p.look, 82)}<div><h2>${label(p)}</h2>
      <button class="primary" data-closet="1">미니미 꾸미기</button>
      <button class="theme-btn" data-closet="theme"><i style="background:${THEMES[theme][1]}"></i>테마 변경 ›</button>
      <button class="theme-btn" data-closet="alerts">알림 설정 ›</button></div></div>
    <h3>내 스탯</h3>${tiles}
    <h3>라운드별 성적</h3>${history}
    <p class="status source">${fixtureStatus()}</p>`;
}

// 띄어쓰기가 달라도 같은 이름으로 봄
const nameKey = n => n.replace(/\s/g, '').normalize('NFC');
const findByName = name => state.players.find(p => nameKey(p.name) === nameKey(name));

// 비밀번호는 원문 대신 해시만 저장. (4자리는 금방 풀리므로 진짜 확인은 서버에서 해야 함)
const pinHash = async (id, pin) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(id + ':' + pin)))].map(x => x.toString(16).padStart(2, '0')).join('');
let joinError = '';
async function enter(nick, name, pin) {
  const fail = text => { joinError = text; $('#join [role=alert]').textContent = text; };
  if (!name) return fail('본명을 입력해 주세요.');
  if (!/^\d{4}$/.test(pin)) return fail('비밀번호는 숫자 4자리예요.');
  name = nameKey(name);
  if (SERVER) {
    fail('확인하는 중…');
    const res = await Server.rpc('pl_login', { p_name: name, p_pin: pin, p_nick: nick });
    if (res.error) return fail(res.error);
    Server.setToken(res.token); joinError = ''; tab = res.first ? 'profile' : 'board'; await refresh(); return render();
  }
  const old = findByName(name);      // 같은 본명이 있으면 새로 만들지 않고 그 계정으로 들어감
  if (old) {
    const hash = await pinHash(old.id, pin);
    if (old.pinHash && old.pinHash !== hash) return fail('비밀번호가 달라요.');
    old.pinHash = hash; state.me = old.id; tab = 'board';
  } else {
    if (!nick) return fail('처음 참가할 때는 별명도 입력해 주세요.');
    if (state.players.length >= RULES.maxPlayers) return fail('정원이 다 찼어요.');
    const id = 'u' + Date.now(), hash = await pinHash(id, pin);
    if (findByName(name)) return;   // 버튼을 두 번 누른 경우
    state.players.push({ id, nick, name, pinHash: hash, look:{ top:'white', pants:'jeans' } }); state.me = id; tab = 'profile';
  }
  joinError = ''; Store.save(state); render();
}

function join() {
  return `<section class="join">${avatarSVG({ top:'liv', pants:'shortW' }, 90)}<h2>라운드 예측 내기</h2>
    <p>본명 세 글자가 아이디예요.<br>비밀번호는 처음 들어올 때 직접 정해요.</p>
    <form id="join"><label for="name">본명 (아이디)</label><input id="name" name="search-realname" required maxlength="10" autocomplete="off">
    <label for="pin">비밀번호 (숫자 4자리)</label><input id="pin" name="search-code" class="pin" type="text" inputmode="numeric" pattern="[0-9]*" required maxlength="4" autocomplete="off">
    <label for="nick">별명</label><input id="nick" name="search-nick" maxlength="8" autocomplete="off" placeholder="처음 들어올 때만">
    <p class="status warn" role="alert">${joinError}</p>
    <button class="primary">들어가기</button></form></section>`;
}


const THEMES = { green:['그린','#12734a'], blue:['블루','#1f5fd6'], red:['레드','#c8102e'], night:['미드나이트','#14171c'] };
const joined_tab = () => me() && rounds.length ? tab : 'join';
// 팝업은 열릴 때와 닫힐 때만 부드럽게 (화면을 다시 그릴 때는 그대로)
const FADE = 200;
let popOpened = 0, popSwapped = false;
function animatePop(old, scroll) {
  const now = $('#view > .pop'), label = el => el?.querySelector('.info').getAttribute('aria-label');
  if (now) {
    if (label(now) !== label(old)) { popOpened = performance.now(); popSwapped = !!old; }
    const past = performance.now() - popOpened;
    if (past < FADE) { now.classList.add(popSwapped ? 'swap' : 'enter'); now.style.setProperty('--past', -past + 'ms'); }
  } else if (old) {                       // 닫힌 팝업의 모습을 잠깐 남겨 서서히 지움
    old.classList.remove('enter', 'swap'); old.classList.add('leave'); old.inert = true;
    document.body.append(old);
    const box = old.querySelector('.scroll'); if (box) box.scrollTop = scroll;
    setTimeout(() => old.remove(), FADE);
  }
}
function render() {
  const oldPop = $('#view > .pop'), oldScroll = oldPop?.querySelector('.scroll')?.scrollTop || 0;
  const color = THEMES[me()?.color] ? me().color : 'green';   // 참가자별 앱 색상
  document.body.dataset.color = color;
  document.body.dataset.tab = joined_tab();
  const joined = !!me() && rounds.length > 0;
  $('#tabs').hidden = !joined;
  $('#title').hidden = !joined || (tab === 'profile' && !!closet);
  $('#bell').hidden = !SERVER || !joined || tab !== 'board';
  $('#bell').classList.toggle('new', unread());
  $('#title').textContent = { board:'보드', sheet:'시트지', stats:'통계', profile:'프로필' }[tab];
  const old = $('.board'), keep = old && [old.dataset.no, old.scrollLeft];
  const scrolled = $('.person .scroll')?.scrollTop;
  const body = me() && !rounds.length ? '<p class="status">경기 일정을 아직 받지 못했어요. 잠시 뒤에 다시 열어주세요.</p>' : !joined ? join() : ({ board, sheet, stats, profile })[tab]();
  $('#view').innerHTML = joined ? (inSub() ? `<div class="page">${SUBTITLE}<div class="flow">${body}</div></div>` : body) + personPop() + inboxPop() + formPop() : body;
  // 제출 버튼은 밀리는 화면 밖에 두어 라운드를 넘길 때도 제자리에 있게 함
  const submitEl = joined && tab === 'sheet' && $('#view > .submit');
  $('#dock').replaceChildren(...(submitEl ? [submitEl] : []));
  if (scrolled && $('.person .scroll')) $('.person .scroll').scrollTop = scrolled;
  lockPage(!!$('#view > .pop'));
  animatePop(oldPop, oldScroll);
  const now = $('.board');
  if (now) { now.dataset.no = viewNo.board || boardDefault(); if (keep && keep[0] === now.dataset.no) now.scrollLeft = keep[1]; }
  document.querySelectorAll('#tabs button').forEach(b => b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false'));
  document.body.classList.toggle('swipeable', canSwipe());
  document.documentElement.classList.toggle('fixed-page', document.body.dataset.tab === 'sheet');
  if (document.body.dataset.tab === 'sheet') scrollTo(0, 0);
  placePill();
  warm();
}

document.addEventListener('click', async e => {
  if (e.target.classList.contains('pop')) { if (formTeam) { formTeam = null; return render(); } matchOpen = viewing = null; inboxOpen = false; return render(); }
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  const d = b.dataset;
  if (b.id === 'bell') return openInbox();
  if (d.notice) return goNotice(inbox.find(n => n.id === Number(d.notice)));
  if (d.push !== undefined) { await Push.enable(); }
  else if (d.inboxclose !== undefined) inboxOpen = false;
  else if (d.form) formTeam = d.form;
  else if (d.formclose !== undefined) formTeam = null;
  else if (d.colorPick) { me().color = d.colorPick; saveMe(); }
  else if (d.tab) { matchOpen = viewing = null; inboxOpen = false; formTeam = null; alertError = ''; tab = d.tab; closet = false; scrollTo(0, 0); notice = ''; viewNo = { board:null, sheet:null }; }
  else if (d.move) { const cur = viewNo[d.key] || (d.key === 'board' ? boardDefault() : sheetDefault()); viewNo[d.key] = rounds[rounds.findIndex(r => r.no === cur) + Number(d.move)].no; notice = ''; }
  else if (d.cat) statCat = d.cat;
  else if (d.closet) { closet = d.closet === '0' ? false : d.closet; renamed = false; delete texts.nick; delete texts.name; scrollTo(0, 0); }
  else if (d.stepScore) {
    const no = viewNo.sheet || sheetDefault(), v = drafts[no][d.m] || (drafts[no][d.m] = ['', '']), i = Number(d.i);
    v[i] = String(v[i] === '' || v[i] == null ? 0 : Math.max(0, Math.min(99, Number(v[i]) + Number(d.stepScore))));
    document.getElementById(`s-${d.m}-${i}`).value = v[i]; return markSubmit();
  }
  else if (d.alert) { const a = alertsOf(me()); a[d.alert] = !a[d.alert]; me().alerts = a; saveMe(); }
  else if (d.untime) { const a = alertsOf(me()); a.times = a.times.filter(x => x !== Number(d.untime)); me().alerts = a; alertError = ''; saveMe(); }
  else if (d.stat || d.goto) {
    if (d.stat) { statCat = d.stat; tab = 'stats'; } else { tab = 'board'; viewNo.board = Number(d.goto); }
    viewing = matchOpen = null; closet = false; if (lockY !== null) lockY = 0; scrollTo(0, 0);
  }
  else if (d.gome !== undefined) { tab = 'profile'; viewing = null; closet = false; if (lockY !== null) lockY = 0; scrollTo(0, 0); }
  else if (d.who) { viewing = d.who; matchOpen = null; }
  else if (d.unview !== undefined) viewing = null;
  else if (d.match) matchOpen = matchOpen === d.match ? null : d.match;
  else if (d.reply) { replyTo = replyTo === d.reply ? null : d.reply; pickFor = null; }
  else if (d.pick) pickFor = pickFor === d.pick ? null : d.pick;
  else if (d.react) {
    const c = state.comments[d.no].find(x => x.id === d.id), who = c.reactions[d.react] || [];
    const on = !who.includes(state.me);
    c.reactions[d.react] = on ? [...who, state.me] : who.filter(x => x !== state.me);
    pickFor = null; Store.save(state); if (SERVER) Server.save('pl_react', { p_id: c.id, p_emoji: d.react, p_on: on });
  }
  else if (d.wear) { me().look[d.wear] = d.val; saveMe(); }
  else if (d.dice) randomFill(Number(d.dice));
  else if (d.undo) { const no = Number(d.undo); drafts[no] = JSON.parse(JSON.stringify(entriesOf(no)[state.me].preds)); notice = ''; }
  else if (d.submit) return submit(Number(d.submit));
  else return;
  render();
});
document.addEventListener('change', e => {
  const key = e.target.dataset.round; if (!key) return;
  viewNo[key] = Number(e.target.value); notice = ''; render();
});
document.addEventListener('input', e => {
  const t = e.target;
  if (t.dataset.emo) {
    const emoji = firstEmoji(t.value); if (!emoji) return;
    const c = state.comments[t.dataset.no].find(x => x.id === t.dataset.emo), who = c.reactions[emoji] || [];
    if (!who.includes(state.me)) { c.reactions[emoji] = [...who, state.me]; if (SERVER) Server.save('pl_react', { p_id: c.id, p_emoji: emoji, p_on: true }); }
    pickFor = null; Store.save(state); return render();
  }
  if (t.dataset.text) texts[t.dataset.text] = t.value;
  if (!t.dataset.m) return;
  t.value = t.value.replace(/\D/g, '');
  const no = viewNo.sheet || sheetDefault(), v = drafts[no][t.dataset.m] || (drafts[no][t.dataset.m] = ['', '']);
  v[Number(t.dataset.i)] = t.value;
  markSubmit();
});
document.addEventListener('submit', async e => {
  e.preventDefault();
  if (e.target.classList.contains('say')) {
    const { no, parent } = e.target.dataset, k = no + ':' + parent, text = (texts[k] || '').trim(); if (!text) return;
    state.comments = state.comments || {};
    const id = 'c' + Date.now() + Math.random().toString(36).slice(2, 7);
    (state.comments[no] = state.comments[no] || []).push({ id, by: state.me, text, parent: parent || null, at: Date.now(), reactions: {} });
    if (SERVER) Server.save('pl_comment', { p_id: id, p_no: Number(no), p_text: text, p_parent: parent || null });
    delete texts[k]; replyTo = null; Store.save(state); return render();
  }
  if (e.target.id === 'rename') {
    const nick = $('#nick').value.trim(); if (!nick) return;
    me().nick = nick; delete texts.nick; delete texts.name; renamed = true; saveMe(); return render();
  }
  if (e.target.id === 'before') { addAlert(Number($('#bh').value) * 60 + Number($('#bm').value)); return render(); }
  if (e.target.id === 'at') { const [h, m] = $('#at-time').value.split(':').map(Number); addAlert(Number($('#ad').value) * 1440 - (h * 60 + m)); return render(); }
  if (e.target.id !== 'join') return;
  const nick = $('#nick').value.trim(), name = $('#name').value.trim(), pin = $('#pin').value.trim();
  // 들어가기 전에 알림 허용을 물어봄. 아이폰은 버튼을 누른 직후에만 창이 뜨므로 로그인보다 먼저
  const ask = SERVER && name && /^\d{4}$/.test(pin) && Push.supported() && (!Push.ios() || Push.standalone()) && Notification.permission === 'default';
  if (ask) { try { await Notification.requestPermission(); } catch (err) {} }
  await enter(nick, name, pin);
  if (SERVER && Server.token && Push.supported() && Notification.permission === 'granted') { await Push.enable(); Push.message = ''; }
});
(async () => { if (window.PHONE_FRAME) return; await refresh(); render(); Push.check();
  await followNotice(); await loadInbox(); render();
  setInterval(async () => { await refresh(); await loadInbox(); await followNotice(); if (!window.dragging && me() && (tab === 'board' || tab === 'stats' || $('#view > .ranking')) && !/^(INPUT|SELECT)$/.test(document.activeElement.tagName)) render(); }, 30000);
  setInterval(async () => {              // 마감 타이머
    const el = $('.timer'); if (!el) return;
    const box = el.closest('.deadline');
    box.classList.toggle('urgent', urgent(Number(el.dataset.deadline), box.dataset.mine));
    if (Date.now() < Number(el.dataset.deadline)) el.textContent = left(Number(el.dataset.deadline));
    else { await refresh(); render(); }
  }, 1000);
})();
