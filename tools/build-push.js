// 사용법: node tools/build-push.js <공개키> <비밀키> <만들 파일>   (만든 파일은 커밋하지 말 것)
const fs = require('fs'), path = require('path'), at = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const [pub, priv, out] = process.argv.slice(2);
fs.writeFileSync(out, at('supabase/push-function.head.js').replace('__VAPID_PUBLIC__', pub).replace('__VAPID_PRIVATE__', priv)
  + '\n' + at('js/notices.js') + at('supabase/push-function.tail.js'));
