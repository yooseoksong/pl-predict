-- 푸시 알림. setup.sql 을 먼저 실행한 뒤, SQL Editor 에 전체를 붙여넣고 Run. 여러 번 실행해도 됩니다.
create extension if not exists pg_net;

create table if not exists app.push_subs (endpoint text primary key, member_id int not null references app.members, sub jsonb not null);
create table if not exists app.outbox (id bigserial primary key, member_id int not null references app.members, kind text not null, ctx jsonb not null, created timestamptz not null default now(), sent_at timestamptz);
create table if not exists app.notified (member_id int not null, round_no int not null, minutes int not null, primary key (member_id, round_no, minutes));
do $$ declare t text; begin
  foreach t in array array['push_subs','outbox','notified'] loop execute format('alter table app.%I enable row level security', t); end loop;
end $$;

create or replace function public.pl_push(p_token uuid, p_sub jsonb) returns json
language plpgsql security definer set search_path = app, pg_temp as $$
declare me int := app.who(p_token); fresh boolean;
begin
  if coalesce(p_sub ->> 'endpoint', '') !~ '^https://' or length(p_sub::text) > 2000 then raise exception '알림 주소가 올바르지 않아요.'; end if;
  fresh := not exists (select 1 from push_subs where endpoint = p_sub ->> 'endpoint');
  insert into push_subs values (p_sub ->> 'endpoint', me, p_sub) on conflict (endpoint) do update set member_id = me, sub = p_sub;
  if fresh then insert into outbox (member_id, kind, ctx) select id, 'hello', jsonb_build_object('name', name) from members where id = me; end if;
  return json_build_object('ok', true);
end $$;
revoke execute on function public.pl_push(uuid, jsonb) from public;
grant execute on function public.pl_push(uuid, jsonb) to anon, authenticated;

-- 앱의 알림함: 내게 온 최근 알림
create or replace function public.pl_inbox(p_token uuid) returns json
language plpgsql security definer set search_path = app, pg_temp as $$
declare me int := app.who(p_token);
begin
  return (select coalesce(json_agg(json_build_object('id', id, 'kind', kind, 'ctx', ctx, 'at', floor(extract(epoch from created) * 1000)) order by id desc), '[]'::json)
          from (select * from outbox where member_id = me and created > now() - interval '30 days' order by id desc limit 30) x);
end $$;
revoke execute on function public.pl_inbox(uuid) from public;
grant execute on function public.pl_inbox(uuid) to anon, authenticated;

create or replace function app.wants(p_member int, p_key text, p_default boolean) returns boolean language sql stable as $$
  select coalesce((alerts ->> 'on')::boolean, true) and coalesce((alerts ->> p_key)::boolean, p_default) from app.members where id = p_member $$;

-- 라운드별 점수 (js/rules.js 의 scoreMatch 와 같음)
create or replace function app.totals(p_no int) returns table (member_id int, total numeric, late boolean) language sql stable as $$
  select p.member_id,
    sum(case when f.status <> 'finished' or sign(p.h - p.a) <> sign(f.score_h - f.score_a) then 0
             when p.h = f.score_h and p.a = f.score_a then 3 when f.score_h = f.score_a then 1
             when p.h - p.a = f.score_h - f.score_a then 2 else 1 end) - case when bool_or(p.late) then 2.5 else 0 end,
    bool_or(p.late)
  from app.round_matches r join app.fixtures f on f.id = r.match_id join app.preds p on p.match_id = r.match_id
  where r.no = p_no and app.has_entry(p.member_id, p_no) group by p.member_id $$;

create or replace function app.left_text(p_min int) returns text language sql immutable as $$
  select concat_ws(' ', nullif(p_min / 1440, 0) || '일', nullif(p_min % 1440 / 60, 0) || '시간', nullif(p_min % 60, 0) || '분') $$;

create or replace function app.make_notices() returns void language plpgsql set search_path = app, pg_temp as $$
declare r record; m record; t int; dl timestamptz; prev int; champ text; last_id int; champ_id int; ctx jsonb;
begin
  -- 마감 알림: 정한 시각이 되었고 아직 안 낸 사람
  for r in select distinct no from round_matches loop
    dl := app.deadline(r.no);
    continue when dl <= now() or dl > now() + interval '8 days';
    select max(no) into prev from round_matches rm where no < r.no and app.deadline(no) <= now()
      and not exists (select 1 from round_matches x join fixtures f on f.id = x.match_id where x.no = rm.no and f.status <> 'finished');
    champ_id := null; last_id := null; champ := null;
    if prev is not null then
      select member_id into champ_id from app.totals(prev) order by total desc limit 1;
      select member_id into last_id from app.totals(prev) order by total limit 1;
      select name into champ from members where id = champ_id;
    end if;
    for m in select * from members where pin_hash is not null and coalesce((alerts ->> 'on')::boolean, true) and not app.has_entry(id, r.no) loop
      for t in select value::int from jsonb_array_elements_text(coalesce(m.alerts -> 'times', '[720,180]'::jsonb)) loop
        continue when not (now() >= dl - make_interval(mins => t) and now() < dl - make_interval(mins => t - 10));
        insert into notified values (m.id, r.no, t) on conflict do nothing;
        continue when not found;
        ctx := jsonb_build_object('name', m.name, 'round', r.no, 'left', app.left_text(t), 'minutes', t);
        if coalesce((m.alerts ->> 'witty')::boolean, true) and prev is not null then
          ctx := ctx || jsonb_build_object('wasChampion', m.id = champ_id, 'wasLast', m.id = last_id and m.id <> champ_id,
            'wasLate', coalesce((select late from app.totals(prev) where member_id = m.id), false),
            'champ', case when m.id <> champ_id then champ end);
        end if;
        insert into outbox (member_id, kind, ctx) values (m.id, 'deadline', ctx);
      end loop;
    end loop;
  end loop;
  -- 결과 발표: 마지막 경기가 최근에 끝난 라운드
  for r in select rm.no from round_matches rm join fixtures f on f.id = rm.match_id group by rm.no
           having bool_and(f.status = 'finished') and max(f.kickoff) > now() - interval '12 hours' loop
    for m in select mb.* from members mb join app.totals(r.no) s on s.member_id = mb.id where app.wants(mb.id, 'result', true) loop
      insert into notified values (m.id, r.no, -1) on conflict do nothing;
      if found then insert into outbox (member_id, kind, ctx) values (m.id, 'result', jsonb_build_object('name', m.name, 'round', r.no)); end if;
    end loop;
  end loop;
end $$;

create or replace function app.on_comment() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
declare who text; target int;
begin
  select name into who from members where id = new.member_id;
  select member_id into target from comments where id = new.parent;
  if target is not null and target <> new.member_id and app.wants(target, 'reply', true) then
    insert into outbox (member_id, kind, ctx) select id, 'reply', jsonb_build_object('name', name, 'from', who, 'round', new.round_no, 'c', new.id) from members where id = target;
  end if;
  insert into outbox (member_id, kind, ctx) select id, 'comment', jsonb_build_object('name', name, 'from', who, 'round', new.round_no, 'c', new.id)
  from members where id <> new.member_id and id is distinct from target and pin_hash is not null and app.wants(id, 'comment', false);
  return null;
end $$;
drop trigger if exists push_comment on app.comments;
create trigger push_comment after insert on app.comments for each row execute function app.on_comment();

create or replace function app.on_reaction() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
declare target int; no int;
begin
  select member_id, round_no into target, no from comments where id = new.comment_id;
  if target <> new.member_id and app.wants(target, 'reaction', true)
     and not exists (select 1 from outbox where member_id = target and kind = 'reaction' and ctx ->> 'key' = new.comment_id || ':' || new.member_id) then
    insert into outbox (member_id, kind, ctx) select target, 'reaction', jsonb_build_object('name', t.name, 'from', f.name, 'emoji', new.emoji, 'key', new.comment_id || ':' || new.member_id, 'round', no, 'c', new.comment_id)
    from members t, members f where t.id = target and f.id = new.member_id;
  end if;
  return null;
end $$;
drop trigger if exists push_reaction on app.reactions;
create trigger push_reaction after insert on app.reactions for each row execute function app.on_reaction();
revoke execute on all functions in schema app from public;

-- 1분마다 보낼 것을 만들고, 있으면 발송 함수를 깨움
create or replace function app.push_tick() returns void language plpgsql set search_path = app, pg_temp as $$
begin
  perform app.make_notices();
  if exists (select 1 from outbox where sent_at is null and created > now() - interval '1 hour') then
    perform net.http_post(url := 'https://htfhudnhmsanhpopgptm.supabase.co/functions/v1/push', body := '{}'::jsonb);
  end if;
end $$;
revoke execute on function app.push_tick() from public;
select cron.schedule('pl-push', '* * * * *', 'select app.push_tick()');
select '성공: 알림 준비 완료' as "결과";
