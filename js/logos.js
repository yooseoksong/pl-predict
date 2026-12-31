// 실제 로고 파일 연결: logos/ 폴더에 넣고 아래에 한 줄씩 적으면
// 시트지, 보드, 유니폼에 자동으로 나옵니다. 예) ARS: 'logos/ARS.png',
// 사용 허락을 받은 파일만 넣으세요. 없는 팀은 팀 색 동그라미로 표시됩니다.
const LOGOS = {
  BOU: 'logos/BOU.png',
  ARS: 'logos/ARS.png',
  AVL: 'logos/AVL.png',
  BRE: 'logos/BRE.png',
  BHA: 'logos/BHA.png',
  CHE: 'logos/CHE.png',
  COV: 'logos/COV.png',
  CRY: 'logos/CRY.png',
  EVE: 'logos/EVE.png',
  FUL: 'logos/FUL.png',
  HUL: 'logos/HUL.png',
  IPS: 'logos/IPS.png',
  LEE: 'logos/LEE.png',
  LIV: 'logos/LIV.png',
  MCI: 'logos/MCI.png',
  MUN: 'logos/MUN.png',
  NEW: 'logos/NEW.png',
  NFO: 'logos/NFO.png',
  SUN: 'logos/SUN.png',
  TOT: 'logos/TOT.png',
};
const COLORS = { ARS:['#d6121f','#fff'], AVL:['#7a003c','#95bfe5'], BOU:['#d71920','#111'], BRE:['#d20000','#fff'],
  BHA:['#0057b8','#fff'], CHE:['#1746a2','#1746a2'], COV:['#7cc0ea','#fff'], CRY:['#1b458f','#c4122e'], EVE:['#003399','#fff'],
  FUL:['#fff','#111'], HUL:['#f5a12d','#111'], IPS:['#3a64a3','#fff'], LEE:['#fff','#ffcd00'], LIV:['#c20e27','#c20e27'],
  MCI:['#7cc0ea','#fff'], MUN:['#d81920','#111'], NEW:['#111','#fff'], NFO:['#d20000','#d20000'], SUN:['#eb172b','#fff'], TOT:['#fff','#14214a'] };
const logo = code => LOGOS[code] ? `<img class="logo" src="${LOGOS[code]}" alt="">`
  : `<span class="logo dot" style="background:linear-gradient(90deg,${COLORS[code][0]} 50%,${COLORS[code][1]} 50%)" aria-hidden="true"></span>`;
