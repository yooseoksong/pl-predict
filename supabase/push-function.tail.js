
webpush.setVapidDetails('https://github.com/yooseoksong/pl-predict', VAPID_PUBLIC, VAPID_PRIVATE);
const sql = postgres(Deno.env.get('SUPABASE_DB_URL'), { prepare: false });

function textOf(kind, ctx) {
  if (kind === 'hello') return ['알림이 켜졌어요 ⚽', `${ctx.name}님, 이제 마감 전에 알려드릴게요.`];
  if (kind === 'deadline') return buildNotice(ctx.minutes >= 360 ? 'halfDay' : 'lastCall', ctx);
  return buildNotice(kind, ctx);
}

Deno.serve(async () => {
  // 먼저 가져간 것으로 표시해 같은 알림이 두 번 가지 않게 함
  const rows = await sql`update app.outbox set sent_at = now()
    where sent_at is null and created > now() - interval '1 hour' returning id, member_id, kind, ctx`;
  let sent = 0;
  for (const row of rows) {
    const [title, body] = textOf(row.kind, row.ctx);
    for (const s of await sql`select endpoint, sub from app.push_subs where member_id = ${row.member_id}`) {
      try { await webpush.sendNotification(s.sub, JSON.stringify({ title, body, tag: 'n' + row.id }), { TTL: 3600, urgency: 'high' }); sent++; }
      catch (e) { if (e.statusCode === 404 || e.statusCode === 410) await sql`delete from app.push_subs where endpoint = ${s.endpoint}`; else console.log(e.statusCode, e.body || e.message); }
    }
  }
  return new Response(JSON.stringify({ sent }), { headers: { 'Content-Type': 'application/json' } });
});
