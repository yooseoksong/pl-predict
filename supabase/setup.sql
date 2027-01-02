-- PL 승부예측 서버 설정. Supabase > SQL Editor 에 전체를 붙여넣고 Run.
-- 여러 번 실행해도 기록은 지워지지 않습니다.
create extension if not exists pgcrypto with schema extensions;
create extension if not exists http with schema extensions;
create extension if not exists pg_cron;

-- 표는 app 스키마에 둠(Data API 에 노출되지 않음). 아래 public 함수로만 접근
create schema if not exists app;
revoke all on schema app from public;

create table if not exists app.members (
  id serial primary key, name text unique not null, nick text, pin_hash text,
  look jsonb not null default '{"top":"white","pants":"jeans"}', color text, alerts jsonb not null default '{}',
  fails int not null default 0, locked_until timestamptz);
create table if not exists app.sessions (token uuid primary key default gen_random_uuid(), member_id int not null references app.members, created timestamptz not null default now());
create table if not exists app.teams (fpl_id int primary key, code text not null);
create table if not exists app.fixtures (
  id text primary key, home text not null, away text not null, kickoff timestamptz, status text not null, score_h int, score_a int);
create table if not exists app.round_matches (match_id text primary key, no int not null, locked boolean not null default false);
create table if not exists app.preds (
  member_id int not null references app.members, match_id text not null, h int not null, a int not null, late boolean not null,
  updated timestamptz not null default now(), primary key (member_id, match_id));
create table if not exists app.comments (
  id text primary key, round_no int not null, member_id int not null references app.members, body text not null, parent text, at timestamptz not null default now());
create table if not exists app.reactions (comment_id text not null references app.comments, emoji text not null, member_id int not null references app.members, primary key (comment_id, emoji, member_id));
create table if not exists app.sync_log (one boolean primary key default true check (one), ok_at timestamptz, message text);
-- 바뀌거나 지워진 기록을 모두 남김
create table if not exists app.history (at timestamptz not null default now(), tbl text not null, op text not null, row_data jsonb not null);

create or replace function app.keep_history() returns trigger language plpgsql as $$
begin
  insert into app.history (tbl, op, row_data)
  values (tg_table_name, tg_op, (case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end) - 'pin_hash' - 'fails' - 'locked_until');
  return null;
end $$;
do $$ declare t text; begin
  foreach t in array array['members','preds','comments','reactions','round_matches'] loop
    execute format('drop trigger if exists keep_history on app.%I', t);
    if t <> 'round_matches' then
      execute format('create trigger keep_history after insert or update or delete on app.%I for each row execute function app.keep_history()', t);
    end if;
  end loop;
  foreach t in array array['members','sessions','teams','fixtures','round_matches','preds','comments','reactions','sync_log','history'] loop
    execute format('alter table app.%I enable row level security', t);
  end loop;
end $$;

insert into app.members (name) values __MEMBERS__ on conflict (name) do nothing;

-- ── 라운드 ─────────────────────────────────────────────
-- js/rules.js 의 deadlineOf 와 같음
create or replace function app.deadline(p_no int) returns timestamptz language sql stable as $$
  select to_timestamp(floor((extract(epoch from min(f.kickoff)) - 5400 - 0.001 + 32400) / 86400) * 86400 - 32400)
  from app.round_matches r join app.fixtures f on f.id = r.match_id where r.no = p_no and f.kickoff is not null $$;

-- js/rules.js 의 buildRounds 와 같음
create or replace function app.refresh_rounds() returns void language plpgsql set search_path = app, pg_temp as $$
declare w record; carry text[] := '{}'; groups jsonb := '[]'; g jsonb; n int; i int; moved text[];
begin
  -- 확정된 라운드에서 연기됐거나 일주일 넘게 옮겨진 경기는 뺌
  select coalesce(array_agg(r.match_id), '{}') into moved
  from round_matches r join fixtures f on f.id = r.match_id
  join (select r2.no, (array_agg(f2.kickoff order by f2.kickoff))[count(*) / 2 + 1] as middle
        from round_matches r2 join fixtures f2 on f2.id = r2.match_id where r2.locked and f2.kickoff is not null group by r2.no) m on m.no = r.no
  where r.locked and (f.kickoff is null or abs(extract(epoch from f.kickoff - m.middle)) > 7 * 86400);
  delete from preds where match_id = any(moved);
  delete from round_matches where match_id = any(moved) or not locked;

  for w in
    select day - (array[2,3,0,1,2,0,1])[((day + 4) % 7) + 1] as key, array_agg(id order by kickoff, id) as ids
    from (select id, kickoff, floor(extract(epoch from kickoff) / 86400)::int as day from fixtures
          where kickoff is not null and status <> 'postponed' and id not in (select match_id from round_matches)) x
    group by 1 order by 1
  loop
    carry := carry || w.ids;
    if cardinality(carry) < 7 then
      n := jsonb_array_length(groups);
      if n > 0 and jsonb_array_length(groups -> (n - 1)) + cardinality(carry) <= 13 then
        groups := jsonb_set(groups, array[(n - 1)::text], (groups -> (n - 1)) || to_jsonb(carry)); carry := '{}';
      end if;
      continue;
    end if;
    while cardinality(carry) > 13 loop
      groups := groups || jsonb_build_array(to_jsonb(carry[1:10])); carry := carry[11:cardinality(carry)];
    end loop;
    groups := groups || jsonb_build_array(to_jsonb(carry)); carry := '{}';
  end loop;
  if cardinality(carry) > 0 then groups := groups || jsonb_build_array(to_jsonb(carry)); end if;

  select coalesce(max(no), 0) into i from round_matches;
  for g in select * from jsonb_array_elements(groups) loop
    i := i + 1;
    insert into round_matches (match_id, no) select value, i from jsonb_array_elements_text(g);
  end loop;
  update round_matches set locked = true where no in (select no from (select distinct no from round_matches) d where now() >= app.deadline(d.no));
end $$;

-- ── 경기 일정·결과 받기 (프리미어리그 FPL) ──────────────
create or replace function app.sync_fixtures() returns text language plpgsql set search_path = app, extensions, pg_temp as $$
declare r record; list jsonb; n int;
begin
  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '20000');
  if (select count(*) from teams) <> 20 then
    select * into r from extensions.http_get('https://fantasy.premierleague.com/api/bootstrap-static/');
    if r.status <> 200 then raise exception '팀 목록 응답 %', r.status; end if;
    delete from teams where true;
    insert into teams select (t ->> 'id')::int, t ->> 'short_name' from jsonb_array_elements(r.content::jsonb -> 'teams') t;
  end if;
  -- FPL 앞단 캐시가 몇 분 지난 자료를 주기도 해서, 주소 끝에 매번 다른 값을 붙여 새 자료를 받음
  select * into r from extensions.http_get('https://fantasy.premierleague.com/api/fixtures/?_=' || floor(extract(epoch from clock_timestamp()))::bigint);
  if r.status <> 200 then raise exception '경기 목록 응답 %', r.status; end if;
  list := r.content::jsonb;
  if jsonb_array_length(list) <> 380 then raise exception '경기 수가 380이 아님'; end if;
  -- 다음 시즌 자료로 이번 시즌 기록을 덮지 않음
  if exists (select 1 from jsonb_array_elements(list) f where (f ->> 'kickoff_time')::timestamptz not between '2026-07-01' and '2027-07-31') then
    raise exception '다른 시즌 자료';
  end if;

  insert into fixtures (id, home, away, kickoff, status, score_h, score_a)
  select h.code || '-' || a.code, h.code, a.code, (f ->> 'kickoff_time')::timestamptz,
         case when f ->> 'kickoff_time' is null then 'postponed' when done then 'finished' when live then 'live' else 'scheduled' end,
         case when done or live then (f ->> 'team_h_score')::int end, case when done or live then (f ->> 'team_a_score')::int end
  -- live: 경기 중. 스코어는 보여주기만 하고 승점은 끝난 뒤(finished)에 계산
  from (select f, (coalesce((f ->> 'finished')::boolean, false) or coalesce((f ->> 'finished_provisional')::boolean, false)) and f ->> 'team_h_score' is not null as done,
               coalesce((f ->> 'started')::boolean, false) and f ->> 'team_h_score' is not null as live
        from jsonb_array_elements(list) f) x
  join teams h on h.fpl_id = (f ->> 'team_h')::int join teams a on a.fpl_id = (f ->> 'team_a')::int
  on conflict (id) do update set kickoff = excluded.kickoff, status = excluded.status, score_h = excluded.score_h, score_a = excluded.score_a;
  get diagnostics n = row_count;
  if n <> 380 then raise exception '팀 번호가 맞지 않음'; end if;

  perform app.refresh_rounds();
  insert into sync_log (ok_at, message) values (now(), '성공') on conflict (one) do update set ok_at = now(), message = '성공';
  return '성공: 380경기를 받았어요';
exception when others then
  insert into app.sync_log (message) values (sqlerrm) on conflict (one) do update set message = excluded.message;
  return '실패: ' || sqlerrm;
end $$;

-- ── 앱이 부르는 함수 ────────────────────────────────────
create or replace function app.who(p_token uuid) returns int language plpgsql stable as $$
declare m int; begin
  select member_id into m from app.sessions where token = p_token;
  if m is null then raise exception 'login'; end if;
  return m;
end $$;

-- 그 라운드에 참가한 것으로 볼지 (일정이 바뀌어 한두 경기만 옮겨온 것은 제외)
create or replace function app.has_entry(p_member int, p_no int) returns boolean language sql stable as $$
  select coalesce(bool_or(p.late), false) or count(p.match_id) * 2 >= count(*)
  from app.round_matches r left join app.preds p on p.match_id = r.match_id and p.member_id = p_member where r.no = p_no $$;

create or replace function public.pl_login(p_name text, p_pin text, p_nick text default '') returns json
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare m app.members; fresh boolean; t uuid;
begin
  select * into m from members where name = regexp_replace(p_name, '\s', '', 'g') for update;
  if m.id is null then return json_build_object('error', '참가자로 등록된 이름이 아니에요.'); end if;
  if p_pin !~ '^[0-9]{4}$' then return json_build_object('error', '비밀번호는 숫자 4자리예요.'); end if;
  if m.locked_until > now() then return json_build_object('error', '여러 번 틀렸어요. 10분 뒤에 다시 해주세요.'); end if;
  fresh := m.pin_hash is null;
  if fresh then
    if coalesce(trim(p_nick), '') = '' then return json_build_object('error', '처음 들어올 때는 별명도 입력해 주세요.'); end if;
    update members set nick = left(trim(p_nick), 8), pin_hash = extensions.crypt(p_pin, extensions.gen_salt('bf', 10)), fails = 0 where id = m.id;
  elsif extensions.crypt(p_pin, m.pin_hash) <> m.pin_hash then
    update members set fails = case when m.fails >= 4 then 0 else m.fails + 1 end,
      locked_until = case when m.fails >= 4 then now() + interval '10 minutes' end where id = m.id;
    return json_build_object('error', '비밀번호가 달라요.');
  else
    update members set fails = 0, locked_until = null where id = m.id;
  end if;
  insert into sessions (member_id) values (m.id) returning token into t;
  return json_build_object('token', t, 'first', fresh);
end $$;

create or replace function public.pl_state(p_token uuid) returns json
language plpgsql security definer set search_path = app, pg_temp as $$
declare me int := app.who(p_token); open_nos int[];
begin
  select coalesce(array_agg(no), '{}') into open_nos from (select distinct no from round_matches) d where now() < app.deadline(d.no);
  return json_build_object(
    'me', 'm' || me,
    'players', (select coalesce(json_agg(json_build_object('id', 'm' || id, 'name', name, 'nick', nick, 'look', look, 'color', color,
                  'alerts', case when id = me then alerts else '{}'::jsonb end) order by id), '[]') from members where pin_hash is not null),
    -- 마감 전에는 본인 것만 내려보냄
    'entries', (select coalesce(json_object_agg(no, by_member), '{}') from (
        select no, json_object_agg('m' || member_id, json_build_object('preds', preds, 'late', late)) as by_member from (
          select r.no, p.member_id, json_object_agg(p.match_id, json_build_array(p.h, p.a)) as preds, bool_or(p.late) as late
          from preds p join round_matches r on r.match_id = p.match_id
          where p.member_id = me or r.no <> all(open_nos)
          group by r.no, p.member_id) e
        where app.has_entry(member_id, no) group by no) n),
    'comments', (select coalesce(json_object_agg(round_no, list), '{}') from (
        select c.round_no, json_agg(json_build_object('id', c.id, 'by', 'm' || c.member_id, 'text', c.body, 'parent', c.parent,
          'at', floor(extract(epoch from c.at) * 1000),
          'reactions', (select coalesce(json_object_agg(emoji, who), '{}') from (
              select emoji, json_agg('m' || member_id) as who from reactions where comment_id = c.id group by emoji) x)) order by c.at) as list
        from comments c group by c.round_no) y),
    'frozen', (select coalesce(json_agg(json_build_object('no', no, 'ids', ids) order by no), '[]') from (
        select no, json_agg(match_id) as ids from round_matches group by no) z),
    'fixtures', (select coalesce(json_agg(json_build_object('id', id, 'home', home, 'away', away,
        'kickoff', to_char(kickoff at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'status', status,
        'score', case when score_h is not null then json_build_array(score_h, score_a) end)), '[]') from fixtures),
    'synced', (select floor(extract(epoch from ok_at) * 1000) from sync_log),
    'now', floor(extract(epoch from now()) * 1000));
end $$;

create or replace function public.pl_submit(p_token uuid, p_no int, p_preds jsonb) returns json
language plpgsql security definer set search_path = app, pg_temp as $$
declare me int := app.who(p_token); closed boolean; t record; v jsonb; n int := 0;
begin
  closed := now() >= app.deadline(p_no);
  if closed is null then return json_build_object('error', '없는 라운드예요.'); end if;
  if closed and app.has_entry(me, p_no) then return json_build_object('error', '마감이 지나 수정할 수 없어요.'); end if;
  for t in select f.id from round_matches r join fixtures f on f.id = r.match_id
           where r.no = p_no and f.status = 'scheduled' and f.kickoff > now() loop
    v := p_preds -> t.id;
    if v is null or jsonb_typeof(v) <> 'array' or coalesce(v ->> 0, '') !~ '^[0-9]{1,2}$' or coalesce(v ->> 1, '') !~ '^[0-9]{1,2}$' then
      raise exception '모든 경기의 스코어를 채워주세요.';
    end if;
    insert into preds (member_id, match_id, h, a, late) values (me, t.id, (v ->> 0)::int, (v ->> 1)::int, closed)
    on conflict (member_id, match_id) do update set h = excluded.h, a = excluded.a, late = excluded.late, updated = now();
    n := n + 1;
  end loop;
  if n = 0 then return json_build_object('error', '입력할 수 있는 경기가 없어요.'); end if;
  return json_build_object('ok', true);
end $$;

create or replace function public.pl_profile(p_token uuid, p_nick text, p_look jsonb, p_color text, p_alerts jsonb) returns json
language plpgsql security definer set search_path = app, pg_temp as $$
declare me int := app.who(p_token);
begin
  if length(p_look::text) > 200 or length(p_alerts::text) > 1000 or length(coalesce(p_color, '')) > 20 then raise exception '값이 너무 길어요.'; end if;
  update members set nick = coalesce(nullif(left(trim(p_nick), 8), ''), nick), look = p_look, color = p_color, alerts = coalesce(p_alerts, '{}') where id = me;
  return json_build_object('ok', true);
end $$;

create or replace function public.pl_comment(p_token uuid, p_id text, p_no int, p_text text, p_parent text default null) returns json
language plpgsql security definer set search_path = app, pg_temp as $$
declare me int := app.who(p_token);
begin
  if length(p_id) > 40 or coalesce(trim(p_text), '') = '' then raise exception '댓글을 확인해 주세요.'; end if;
  insert into comments (id, round_no, member_id, body, parent) values (p_id, p_no, me, left(p_text, 200), p_parent) on conflict (id) do nothing;
  return json_build_object('ok', true);
end $$;

create or replace function public.pl_react(p_token uuid, p_id text, p_emoji text, p_on boolean) returns json
language plpgsql security definer set search_path = app, pg_temp as $$
declare me int := app.who(p_token);
begin
  if length(p_emoji) > 16 then raise exception '이모티콘이 아니에요.'; end if;
  if p_on then insert into reactions values (p_id, p_emoji, me) on conflict do nothing;
  else delete from reactions where comment_id = p_id and emoji = p_emoji and member_id = me; end if;
  return json_build_object('ok', true);
end $$;

revoke execute on all functions in schema app from public;
do $$ declare f text; begin
  foreach f in array array['pl_login(text,text,text)','pl_state(uuid)','pl_submit(uuid,int,jsonb)','pl_profile(uuid,text,jsonb,text,jsonb)',
    'pl_comment(uuid,text,int,text,text)','pl_react(uuid,text,text,boolean)'] loop
    execute format('revoke execute on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
end $$;

-- 경기 중(킥오프 뒤 3시간 안, 아직 안 끝남)이면 30초마다, 아니면 2분마다 일정·결과를 받음
create or replace function app.sync_tick() returns text language plpgsql set search_path = app, pg_temp as $$
begin
  if exists (select 1 from fixtures where status <> 'finished' and kickoff <= now() and kickoff > now() - interval '3 hours')
     or (extract(minute from now())::int % 2 = 0 and extract(second from now()) < 30) then   -- 30초 간격 중 2분에 한 번만 걸림
    return sync_fixtures();
  end if;
  return '건너뜀';
end $$;
revoke execute on function app.sync_tick() from public;
select cron.schedule('pl-sync', '30 seconds', 'select app.sync_tick()');
-- 지금 한 번 받기. 결과 칸에 "성공" 이 보여야 합니다
select app.sync_fixtures() as "결과";
