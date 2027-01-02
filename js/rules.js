// 내기 규칙. 화면과 분리되어 있어 서버에서도 그대로 쓸 수 있습니다.
const RULES = { latePenalty: 2.5, maxPlayers: 6, minWindow: 7, maxWindow: 13,
  prizes: { 6:[6000,3000,1000,-1000,-3000,-6000], 5:[6000,3000,0,-3000,-6000],
            4:[6000,3000,-3000,-6000], 3:[6000,0,-6000] } };

// 승점: pred, real = [홈, 원정]
function scoreMatch(pred, real) {
  if (!pred || !real) return 0;
  const [ph, pa] = pred, [rh, ra] = real;
  if (Math.sign(ph - pa) !== Math.sign(rh - ra)) return 0;
  if (ph === rh && pa === ra) return 3;           // 완벽히 같으면 0:0 도 3점
  if (rh === ra) return 1;
  return (ph - pa === rh - ra) ? 2 : 1;
}

// 마감: 라운드 첫 경기 날짜(한국시간)의 00:00.
// 라인업은 경기 1시간 30분 전에 뜨므로, 라인업이 00:00 이전(같은 시각 포함)에 뜨면 전날 00:00
function deadlineOf(matches) {
  const KST = 9 * 3600e3, LINEUP = 90 * 60e3, first = Math.min(...matches.map(m => Date.parse(m.kickoff)));
  return Math.floor((first - LINEUP - 1 + KST) / 86400e3) * 86400e3 - KST;
}

// 주말(금~월) / 주중(화~목) 묶음. 영국 날짜(UTC) 기준
function windowKey(iso) {
  const day = Math.floor(Date.parse(iso) / 86400e3), dow = (day + 4) % 7; // 0=일
  const back = [2, 3, 0, 1, 2, 0, 1][dow]; // 묶음 시작일(금 또는 화)까지
  return day - back;
}

// 경기 목록 -> 내기 라운드. frozen: 마감이 지나 구성이 확정된 라운드 [{no, ids}]
function buildRounds(fixtures, frozen = []) {
  const live = fixtures.filter(m => m.kickoff && m.status !== 'postponed')
    .sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff));
  const byId = new Map(fixtures.map(m => [m.id, m]));
  const used = new Set(frozen.flatMap(r => r.ids));
  const windows = new Map();
  for (const m of live) if (!used.has(m.id)) {
    const k = m.group ?? windowKey(m.kickoff); // group: 예시 일정용
    if (!windows.has(k)) windows.set(k, []);
    windows.get(k).push(m);
  }
  const groups = []; let carry = [];
  for (const list of windows.values()) {
    carry = carry.concat(list);
    if (carry.length < RULES.minWindow) {
      // 외딴 경기는 앞 라운드 뒤에 붙임(마감이 안 당겨짐). 붙일 곳이 없으면(시즌 첫머리, 앞 라운드 확정) 다음 묶음과 합침
      const prev = groups[groups.length - 1];
      if (prev && prev.length + carry.length <= RULES.maxWindow) { prev.push(...carry); carry = []; }
      continue;
    }
    while (carry.length > RULES.maxWindow) groups.push(carry.splice(0, 10));
    groups.push(carry); carry = [];
  }
  if (carry.length) groups.push(carry);
  const rounds = frozen.map(r => ({ no: r.no, matches: r.ids.map(id => byId.get(id)).filter(Boolean) }));
  let no = Math.max(0, ...frozen.map(r => r.no));
  for (const g of groups) rounds.push({ no: ++no, matches: g });
  for (const r of rounds) {
    r.matches.sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff));
    r.deadline = deadlineOf(r.matches);
  }
  return rounds.sort((a, b) => a.no - b.no);
}

// 라운드 결과. entries: { playerId: {preds:{matchId:[h,a]}, late:bool} }
// 경기 중(live)인 경기는 지금 스코어로 끝난다고 보고 승점·순위에 넣음. live 가 true 면 예상값이 섞여 있다는 뜻
function roundResult(round, entries) {
  const played = round.matches.filter(m => m.status !== 'postponed');
  const done = played.length > 0 && played.every(m => m.status === 'finished');
  const rows = Object.entries(entries).map(([id, e]) => {
    const points = {}; let total = e.late ? -RULES.latePenalty : 0;
    for (const m of played) if (m.status === 'finished' || (m.status === 'live' && m.score)) {
      points[m.id] = scoreMatch(e.preds[m.id], m.score); total += points[m.id];
    }
    return { id, late: e.late, preds: e.preds, points, total, rank: 0, prize: 0 };
  }).sort((a, b) => b.total - a.total);
  const table = RULES.prizes[rows.length];
  for (let i = 0; i < rows.length;) {             // 동점: 해당 순위 상금을 나눠 가짐
    let j = i; while (j < rows.length && rows[j].total === rows[i].total) j++;
    const share = table ? Math.round(table.slice(i, j).reduce((s, v) => s + v, 0) / (j - i)) : 0;
    for (let k = i; k < j; k++) { rows[k].rank = i + 1; rows[k].prize = share; }
    i = j;
  }
  return { rows, done, live: played.some(m => m.status === 'live' && m.score) };
}
if (typeof module !== 'undefined') module.exports = { RULES, scoreMatch, deadlineOf, buildRounds, roundResult };
