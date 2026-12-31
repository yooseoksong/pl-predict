// 미니미. 유니폼은 팀 색만 사용하고 로고·스폰서는 넣지 않습니다.
const TOPS = {
  white:{name:'흰 티',body:'#f4f4f0',sleeve:'#f4f4f0',trim:'#c9c9c2'},
  black:{name:'검정 티',body:'#2b2b2f',sleeve:'#2b2b2f',trim:'#4a4a50'},
  hood:{name:'회색 후드',body:'#9aa0a6',sleeve:'#9aa0a6',trim:'#73797f',hood:true},
  knit:{name:'베이지 니트',body:'#d8c3a0',sleeve:'#d8c3a0',trim:'#b49b72'},
  check:{name:'하늘 셔츠',body:'#bcd3ea',sleeve:'#bcd3ea',trim:'#ffffff',shirt:true},
  ars:{code:'ARS',name:'아스널',body:'#d6121f',sleeve:'#ffffff',trim:'#ffffff',badge:['#ffffff','#c9a227']},
  che:{code:'CHE',name:'첼시',body:'#1746a2',sleeve:'#1746a2',trim:'#ffffff',badge:['#ffffff','#1746a2']},
  liv:{code:'LIV',name:'리버풀',body:'#c20e27',sleeve:'#c20e27',trim:'#8d0a1c',badge:['#f4d35e','#0f7a5a']},
  mci:{code:'MCI',name:'맨시티',body:'#7cc0ea',sleeve:'#7cc0ea',trim:'#ffffff',badge:['#ffffff','#1c2c5b']},
  mun:{code:'MUN',name:'맨유',body:'#d81920',sleeve:'#d81920',trim:'#161616',badge:['#f6d032','#161616']},
  tot:{code:'TOT',name:'토트넘',body:'#ffffff',sleeve:'#ffffff',trim:'#14214a',badge:['#14214a','#ffffff']} };
const PANTS = {
  jeans:{name:'청바지',color:'#3f6390'}, black:{name:'검정 바지',color:'#222226'},
  beige:{name:'면바지',color:'#c2a878'}, jogger:{name:'트레이닝',color:'#7d8288'},
  shortW:{name:'흰 반바지',color:'#f1f1ec',short:true}, shortN:{name:'남색 반바지',color:'#1b2a55',short:true} };
// 평면의 단순한 미니미
function avatarSVG(look = {}, size = 40) {
  const t = TOPS[look.top] || TOPS.white, p = PANTS[look.pants] || PANTS.jeans, skin = '#ffd3ae';
  const box = (x, y, w, h, r, fill) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" ${/^#f/i.test(fill) && fill !== skin ? 'stroke="#bbb"' : ''}/>`;
  const leg = x => (p.short ? box(x, 92, 15, 29, 5, skin) + box(x, 90, 15, 17, 3, p.color) : box(x, 90, 15, 31, 4, p.color)) + box(x, 117, 15, 8, 4, '#333');
  const chest = LOGOS[t.code] ? `<circle cx="61" cy="70" r="8.500" fill="#fff"/><image href="${LOGOS[t.code]}" x="54.500" y="63.500" width="13" height="13"/>` : '';
  return `<svg width="${size}" height="${size * 1.3}" viewBox="0 0 100 130" role="img" aria-label="${t.name}, ${p.name} 미니미">
  ${leg(34)}${leg(51)}
  ${box(15, 56, 15, 35, 7.500, t.sleeve)}${box(70, 56, 15, 35, 7.500, t.sleeve)}
  ${box(27, 53, 46, 42, 11, t.body)}
  <path d="M41 53q9 10 18 0z" fill="${t.trim}"/>
  ${chest}
  ${box(29, 9, 42, 41, 18, skin)}
  <path d="M29 29V27Q29 9 47 9h6q18 0 18 18v2Q51 27 43 20q-4 8-14 9z" fill="#4a3426"/>
  <circle cx="42" cy="34" r="2.600" fill="#222"/><circle cx="58" cy="34" r="2.600" fill="#222"/></svg>`;
}
