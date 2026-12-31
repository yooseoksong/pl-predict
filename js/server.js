// Supabase 와 주고받기. 기록의 원본은 서버이고, 기기에는 화면용 사본만 둡니다.
const TOKEN_KEY = 'pl-token';
const Server = {
  token: (() => { try { return localStorage.getItem(TOKEN_KEY); } catch (e) { return null; } })(),
  fixtures: [], queue: Promise.resolve(), writes: 0,
  setToken(t) { this.token = t; try { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); } catch (e) {} },
  async rpc(fn, args) {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 12000);
    try {
      const r = await fetch(`${SERVER.url}/rest/v1/rpc/${fn}`, { method: 'POST', signal: stop.signal,
        headers: { apikey: SERVER.key, 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) return { error: data.message || '서버 오류', offline: r.status >= 500 };
      return data;
    } catch (e) { return { error: '인터넷 연결을 확인해 주세요.', offline: true }; }
    finally { clearTimeout(timer); }
  },
  // 쓰기는 순서대로 하나씩. 결과를 돌려줌
  send(fn, args) {
    this.writes++;
    const job = this.queue.then(() => this.rpc(fn, { p_token: this.token, ...args })).finally(() => this.writes--);
    this.queue = job.catch(() => {});
    return job;
  },
  // 저장에 실패하면 알리고 서버 내용으로 되돌림
  save(fn, args) { return this.send(fn, args).then(async res => { if (res.error) { alert('저장하지 못했어요. ' + res.error); await refresh(); render(); } return res; }); },
  async pull(state) {
    if (!this.token) { state.me = null; return this.fixtures; }
    await this.queue;
    const res = await this.rpc('pl_state', { p_token: this.token });
    if (res.error === 'login') { this.setToken(null); state.me = null; return this.fixtures; }
    if (res.error) { fixtureInfo.live = false; return this.fixtures; }
    if (this.writes) return this.fixtures;          // 받는 사이에 저장한 것이 있으면 다음에 반영
    Object.assign(state, { me: res.me, players: res.players, entries: res.entries, comments: res.comments, frozen: res.frozen });
    fixtureInfo.time = res.synced; fixtureInfo.live = !!res.synced && res.now - res.synced < 30 * 60e3;
    return this.fixtures = res.fixtures;
  },
  profile(p) { return this.save('pl_profile', { p_nick: p.nick, p_look: p.look, p_color: p.color || null, p_alerts: p.alerts || {} }); }
};
