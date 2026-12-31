// 넓은 화면(컴퓨터·태블릿)에서는 휴대폰 크기(390x844) 틀 안에서 앱을 보여줍니다. 휴대폰에서는 아무것도 안 합니다.
if (window.name !== 'phone' && innerWidth > 560) {
  window.PHONE_FRAME = true;   // 바깥 화면에서는 앱을 실행하지 않음
  const style = document.createElement('style');
  style.textContent = `html,body{height:100%;margin:0;overflow:hidden;background:#cfd3d8!important}
    body>header,body>main,body>nav{display:none!important}
    #phone{position:fixed;left:50%;top:50%;width:390px;height:844px;border:10px solid #111;border-radius:48px;box-sizing:content-box;background:#fff;box-shadow:0 20px 50px #0005}`;
  document.head.append(style);
  const frame = document.createElement('iframe');
  frame.id = 'phone'; frame.name = 'phone'; frame.title = '휴대폰 화면 미리보기'; frame.src = 'index.html';
  const fit = () => frame.style.transform = `translate(-50%,-50%) scale(${Math.min(1, (innerHeight - 24) / 864, (innerWidth - 24) / 410)})`;
  addEventListener('resize', fit); fit();
  document.body.append(frame);
}
