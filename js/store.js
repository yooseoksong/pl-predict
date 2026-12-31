// ▼▼ 저장소: 지금은 이 기기에만 저장합니다 ▼▼
// 친구끼리 공유하려면 아래 load/save 를 서버(DB) 호출로 바꿔야 합니다.
// 서버에서 꼭 지킬 것: 마감 시각 검사, 마감 전 남의 예측 숨기기, 정원 6명.
const KEY = 'pl-predict-v6';
let memory = null;
const Store = {
  load() {
    try { const s = JSON.parse(localStorage.getItem(KEY)); if (s) return s; } catch (e) {}
    return memory || { anchor: Date.now(), me: null, players: [], entries: {} };
  },
  save(state) { memory = state; try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} }
};
