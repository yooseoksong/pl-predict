const R=require('../js/rules.js'),a=require('assert');
const c=[[[3,1],[3,1],3],[[1,3],[3,1],0],[[1,1],[1,1],3],[[0,0],[0,0],3],[[1,0],[3,1],1],[[2,1],[3,1],1],[[2,0],[3,1],2],[[2,2],[1,1],1],[[1,1],[0,0],1],[[0,0],[2,1],0]];
for(const [p,r,e] of c)a.strictEqual(R.scoreMatch(p,r),e,`${p} ${r}`);
a.strictEqual(new Date(R.deadlineOf([{kickoff:'2027-01-02T12:30:00Z'}])).toISOString(),'2027-01-01T15:00:00.000Z');
const dl=k=>new Date(R.deadlineOf([{kickoff:k}])).toISOString();   // KST 1월 3일 새벽 경기들
a.strictEqual(dl('2027-01-02T16:00:00Z'),'2027-01-01T15:00:00.000Z'); // 01:00 -> 전날(2일) 00:00
a.strictEqual(dl('2027-01-02T16:30:00Z'),'2027-01-01T15:00:00.000Z'); // 01:30 -> 전날
a.strictEqual(dl('2027-01-02T16:31:00Z'),'2027-01-02T15:00:00.000Z'); // 01:31 -> 당일 00:00
const mk=(d,n)=>Array.from({length:n},(_,i)=>({id:d+i,kickoff:d+'T15:00:00Z',status:'scheduled'}));
const n=f=>R.buildRounds(f).map(r=>r.matches.length);
a.deepStrictEqual(n([...mk('2027-01-02',9),...mk('2027-01-09',10)]),[9,10]);
a.deepStrictEqual(n([...mk('2027-01-02',10),...mk('2027-01-06',1),...mk('2027-01-09',10)]),[11,10]);
const stray=[...mk('2027-01-02',10),...mk('2027-01-06',1),...mk('2027-01-09',10)];
a.strictEqual(R.buildRounds(stray)[0].deadline,R.deadlineOf(mk('2027-01-02',1)));
a.deepStrictEqual(n([...mk('2027-01-06',1),...mk('2027-01-09',10)]),[11]);          // 시즌 첫머리
a.deepStrictEqual(R.buildRounds(stray,[{no:1,ids:mk('2027-01-02',10).map(x=>x.id)}]).map(r=>r.matches.length),[10,11]); // 앞 라운드 확정 뒤
a.deepStrictEqual(n([...mk('2027-01-02',10),...mk('2027-01-06',10),...mk('2027-01-09',10)]),[10,10,10]);
const m={id:'x',status:'finished',score:[1,0]},e=(h,l)=>({preds:{x:h},late:l});
let res=R.roundResult({matches:[m]},{a:e([1,0]),b:e([1,0]),c:e([0,1],true)});
a.deepStrictEqual(res.rows.map(r=>r.prize),[3000,3000,-6000]);a.strictEqual(res.rows[2].total,-2.5);
// 경기 중: 지금 스코어로 예상 승점·순위를 매기되 라운드는 끝나지 않음
res=R.roundResult({matches:[m,{id:'y',status:'live',score:[2,2]},{id:'z',status:'scheduled'}]},{a:{preds:{x:[1,0],y:[0,0]}},b:{preds:{x:[0,1],y:[2,2]}}});
a.deepStrictEqual(res.rows.map(r=>[r.id,r.total,r.rank]),[['a',4,1],['b',3,2]]);a.strictEqual(res.done,false);a.strictEqual(res.live,true);
a.strictEqual(R.roundResult({matches:[m]},{a:e([1,0])}).live,false);
console.log('rules OK');
