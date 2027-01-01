-- 백업과 복원. SQL Editor 에 전체를 붙여넣고 한 번 Run (여러 번 실행해도 됩니다).
--   백업: select app.backup() as backup;        → 결과를 파일로 저장
--   복원: select app.restore($$파일 내용$$);     → 백업한 시점으로 되돌림
-- 백업 파일에는 본명과 비밀번호 정보가 들어 있으니 GitHub 에 올리거나 남에게 보내지 말 것.
create table if not exists app.safety (at timestamptz not null default now(), data text not null);   -- 복원 직전 상태
alter table app.safety enable row level security;

create or replace function app.backup() returns text language sql security definer set search_path = app, pg_temp as $$
  select 'PICK1:' || replace(encode(convert_to(jsonb_build_object(
    'made', now(),
    'members',   (select coalesce(jsonb_agg(to_jsonb(m) - 'fails' - 'locked_until'), '[]') from members m),
    'preds',     (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from preds x),
    'comments',  (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from comments x),
    'reactions', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from reactions x),
    'rounds',    (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from round_matches x)
  )::text, 'UTF8'), 'base64'), E'\n', '') $$;

create or replace function app.restore(p_text text) returns text
language plpgsql security definer set search_path = app, pg_temp as $$
declare d jsonb; missing int;
begin
  if position('PICK1:' in p_text) = 0 then raise exception '백업 파일 내용이 아니에요. PICK1: 로 시작하는 내용 전체를 붙여넣어 주세요.'; end if;
  begin        -- 앞뒤의 제목 줄이나 따옴표는 무시
    d := convert_from(decode(regexp_replace(split_part(p_text, 'PICK1:', 2), '[^A-Za-z0-9+/=]', '', 'g'), 'base64'), 'UTF8')::jsonb;
  exception when others then raise exception '백업 내용이 잘렸거나 망가졌어요. 아무것도 바꾸지 않았어요.';
  end;
  select count(*) into missing from jsonb_array_elements(d -> 'members') b where not exists (select 1 from members m where m.name = b ->> 'name');
  if missing > 0 or jsonb_array_length(d -> 'members') = 0 then raise exception '참가자 명단이 지금 서버와 달라요. 아무것도 바꾸지 않았어요.'; end if;

  insert into safety (data) values (app.backup());      -- 잘못 복원해도 되돌릴 수 있게
  if exists (select 1 from pg_trigger where tgname = 'push_comment') then     -- 복원하면서 알림이 쏟아지지 않게
    alter table comments disable trigger push_comment; alter table reactions disable trigger push_reaction;
  end if;

  delete from reactions; delete from comments; delete from preds; delete from round_matches;
  -- 참가자는 번호가 아니라 이름으로 맞춤
  update members m set nick = b ->> 'nick', pin_hash = b ->> 'pin_hash', look = b -> 'look', color = b ->> 'color',
    alerts = b -> 'alerts', fails = 0, locked_until = null
  from jsonb_array_elements(d -> 'members') b where b ->> 'name' = m.name;
  create temp table who_map on commit drop as
    select (b ->> 'id')::int as old_id, m.id as new_id from jsonb_array_elements(d -> 'members') b join members m on m.name = b ->> 'name';

  insert into round_matches select * from jsonb_populate_recordset(null::round_matches, d -> 'rounds');
  insert into preds select w.new_id, x.match_id, x.h, x.a, x.late, x.updated
    from jsonb_populate_recordset(null::preds, d -> 'preds') x join who_map w on w.old_id = x.member_id;
  insert into comments select x.id, x.round_no, w.new_id, x.body, x.parent, x.at
    from jsonb_populate_recordset(null::comments, d -> 'comments') x join who_map w on w.old_id = x.member_id;
  insert into reactions select x.comment_id, x.emoji, w.new_id
    from jsonb_populate_recordset(null::reactions, d -> 'reactions') x join who_map w on w.old_id = x.member_id;
  drop table who_map;

  if exists (select 1 from pg_trigger where tgname = 'push_comment') then
    alter table comments enable trigger push_comment; alter table reactions enable trigger push_reaction;
  end if;
  return format('복원 완료: 예측 %s개, 댓글 %s개 (백업 시각 %s)', (select count(*) from preds), (select count(*) from comments),
    to_char((d ->> 'made')::timestamptz at time zone 'Asia/Seoul', 'MM-DD HH24:MI'));
end $$;
revoke execute on function app.backup(), app.restore(text) from public;
select '성공: 백업 준비 완료' as "결과";
