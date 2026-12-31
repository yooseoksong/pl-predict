// 푸시 알림 문구. 앱 화면에서는 쓰지 않고, 알림을 보내는 서버가 가져다 씁니다.
// {name}=받는 사람 본명, {round}=라운드, {champ}=지난 라운드 1등 본명, {from}=답글·반응·댓글 단 사람 본명, {left}=마감까지 남은 시간(예: 3시간, 13분), {emoji}=반응
const NOTICES = {
  halfDay: [  // 마감 6시간 이상 남았을 때
    ['한 골 어때요? ⚽', '{name}님, {round}라운드 시트지가 백지예요. 감독님이 보고 계십니다.'],
    ['이적시장보다 급한 일 🚨', '{name}님, 마감까지 {left}시간. 고민은 짧게, 스코어는 과감하게!'],
    ['문어도 벌써 골랐대요 🐙', '{name}님의 신내림이 필요합니다. 마감까지 {left}시간!'],
  ],
  lastCall: [  // 마감 6시간 미만 남았을 때
    ['추가시간 돌입! ⏱️', '{name}님, {left}시간 뒤면 -2.5점에서 출발해요. 지금이 극장골 타이밍!'],
    ['VAR 판독 결과: 미제출 📺', '{name}님, {round}라운드 예측이 없어요. 마감 전에 정정해 주세요.'],
    ['감이 안 오면 주사위 🎲', '{name}님, 랜덤 채우기 한 번이면 끝. -2.5점보단 운에 맡겨봐요!'],
  ],
  // 지난 라운드 결과에 따라 (해당하면 위 문구 대신 사용)
  wasChampion: [['디펜딩 챔피언 👑', '{name}님, 왕좌를 비워두실 건가요? 방어전 마감이 다가와요.'],
                ['2연패 가즈아 🏆', '{name}님, 지난 라운드 1등의 품격을 보여주세요.']],
  stopChampion: [['챔피언을 막아주세요 🛡️', '{name}님, {champ}님의 독주를 막을 사람이 필요해요.'],
                 ['{champ}님이 웃고 있어요 😏', '{name}님, 이대로 두실 건가요? 시트지를 채워주세요.']],
  wasLast: [['이번 라운드도 꼴찌 하실 건가요? 🫣', '{name}님, 반전 드라마는 제출부터 시작돼요.'],
            ['강등권 탈출 작전 🆘', '{name}님, 잔류하려면 지금 예측해야 해요.']],
  wasLate: [['또 지각하실 건가요? 🐢', '{name}님, 지난번 -2.5점 기억하시죠?']],
  // 내 댓글에 답글·반응이 달렸을 때 (바로 보냄)
  reply: [['답글 도착 💬', '{from}님이 {name}님 댓글에 답글을 달았어요. 받아치러 갈까요?']],
  reaction: [['{emoji} 반응 도착', '{from}님이 {name}님 댓글에 {emoji}를 남겼어요.']],
  comment: [['응원 한마디 도착 📣', '{name}님, {from}님이 한마디 남겼어요.']],
  result: [['{round}라운드 결과 발표 📊', '{name}님, 순위가 확정됐어요. 확인할 용기 있으신가요?']],
};

// kind: 'halfDay' | 'lastCall' | 'reply' | 'reaction' | 'comment' | 'result'
// ctx: { left, name, round, from, emoji, champ, wasChampion, wasLast, wasLate }
function buildNotice(kind, ctx, random = Math.random) {
  let set = kind;
  if (kind === 'halfDay' || kind === 'lastCall') {
    if (ctx.wasChampion) set = 'wasChampion';
    else if (ctx.wasLate) set = 'wasLate';
    else if (ctx.wasLast) set = 'wasLast';
    else if (ctx.champ && kind === 'halfDay') set = 'stopChampion';
  }
  const list = NOTICES[set], fill = t => t.replace(/\{(\w+)\}/g, (_, k) => ctx[k] ?? '');
  return list[Math.floor(random() * list.length)].map(fill);
}
