// 경기 일정·결과: 프리미어리그 공식 판타지 게임(FPL) 데이터. 키 없음.
// 휴대폰에서 직접 읽을 수 없어(CORS) Netlify 가 대신 받아옵니다(_redirects 파일).
// 실패하면 마지막으로 받은 일정, 그것도 없으면 snapshot.js 를 씁니다.
// 경기 id 는 '홈-원정' (시즌에 한 번씩이라 고유, 일정이 바뀌어도 그대로)
const TEAMS = { ARS:'아스널', AVL:'빌라', BOU:'본머스', BRE:'브렌트퍼드', BHA:'브라이턴', CHE:'첼시',
  COV:'코번트리', CRY:'팰리스', EVE:'에버턴', FUL:'풀럼', HUL:'헐', IPS:'입스위치', LEE:'리즈',
  LIV:'리버풀', MCI:'맨시티', MUN:'맨유', NEW:'뉴캐슬', NFO:'노팅엄', SUN:'선덜랜드', TOT:'토트넘' };

// 홈구장 (2026/27 시즌)
const STADIUMS = { ARS:'에미레이츠 스타디움', AVL:'빌라 파크', BOU:'바이탤리티 스타디움', BRE:'지테크 커뮤니티 스타디움', BHA:'아멕스 스타디움',
  CHE:'스탬퍼드 브리지', COV:'코번트리 빌딩 소사이어티 아레나', CRY:'셀허스트 파크', EVE:'힐 디킨슨 스타디움', FUL:'크레이븐 코티지',
  HUL:'MKM 스타디움', IPS:'포트먼 로드', LEE:'엘런드 로드', LIV:'안필드', MCI:'에티하드 스타디움', MUN:'올드 트래퍼드',
  NEW:'세인트 제임스 파크', NFO:'시티 그라운드', SUN:'스타디움 오브 라이트', TOT:'토트넘 홋스퍼 스타디움' };

const FIXTURE_KEY = 'pl-fixtures-v1';
const fixtureInfo = { live: false, time: null };   // 화면 표시용
let fixtureCache = null, fixtureTried = 0, teamCodes = null;

async function getFPL(path) {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 8000);
  try { const r = await fetch('/api/fpl/' + path, { signal: stop.signal, cache: 'no-store' }); if (!r.ok) throw new Error(r.status); return await r.json(); }
  finally { clearTimeout(timer); }
}

function fromFPL(list, codes) {
  return list.map(f => {
    const home = codes[f.team_h], away = codes[f.team_a];
    if (!TEAMS[home] || !TEAMS[away]) throw new Error('모르는 팀');
    const done = (f.finished || f.finished_provisional) && f.team_h_score != null;
    const live = f.started && f.team_h_score != null;
    return { id: home + '-' + away, home, away, kickoff: f.kickoff_time,
      status: !f.kickoff_time ? 'postponed' : done ? 'finished' : live ? 'live' : 'scheduled', score: done || live ? [f.team_h_score, f.team_a_score] : null };
  });
}

const fromSnapshot = () => SNAPSHOT.map(([home, away, kickoff, score]) =>
  ({ id: home + '-' + away, home, away, kickoff, status: score ? 'finished' : 'scheduled', score }));

async function loadFixtures() {
  if (!fixtureCache) {
    try { const s = JSON.parse(localStorage.getItem(FIXTURE_KEY)); fixtureCache = s.list; fixtureInfo.time = s.time; } catch (e) {}
  }
  // 경기 중이면 1분, 아니면 10분마다 새로 받음
  const playing = (fixtureCache || []).some(m => m.status === 'scheduled' && Date.now() > Date.parse(m.kickoff) && Date.now() - Date.parse(m.kickoff) < 4 * 3600e3);
  if (Date.now() - fixtureTried > (playing ? 60e3 : 600e3)) {
    fixtureTried = Date.now();
    try {
      if (!teamCodes) teamCodes = Object.fromEntries((await getFPL('bootstrap-static/')).teams.map(t => [t.id, t.short_name]));
      const list = fromFPL(await getFPL('fixtures/'), teamCodes);
      if (list.length !== 380) throw new Error('경기 수가 다름');
      fixtureCache = list; fixtureInfo.live = true; fixtureInfo.time = Date.now();
      try { localStorage.setItem(FIXTURE_KEY, JSON.stringify({ list, time: fixtureInfo.time })); } catch (e) {}
    } catch (e) { fixtureInfo.live = false; }
  }
  return fixtureCache || fromSnapshot();
}
