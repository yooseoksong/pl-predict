// Supabase Edge Function "push". 보낼 알림(app.outbox)을 꺼내 휴대폰으로 보냅니다.
// 이 파일은 tools/build-push.js 가 js/notices.js 를 합쳐 만듭니다.
import webpush from 'npm:web-push@3.6.7';
import postgres from 'npm:postgres@3.4.5';

const VAPID_PUBLIC = '__VAPID_PUBLIC__';
const VAPID_PRIVATE = '__VAPID_PRIVATE__';   // 비밀 값. GitHub 에 올리지 말 것
