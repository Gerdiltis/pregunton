-- Resultados por sesión y gráfica a elegir en cada pregunta.

alter table public.slides add column chart text not null default 'bars' check (chart in ('bars', 'columns', 'donut'));
alter table public.sessions add column slides jsonb not null default '[]';
alter table public.sessions add column shown int not null default 0;
alter table public.sessions add column ended_at timestamptz;
alter table public.responses add column seconds numeric(6, 2);

-- Los resultados se leen de la copia guardada en la sesión: editar o borrar una pregunta no los cambia.
alter table public.responses drop constraint responses_slide_id_fkey;

create function public.snapshot_slides(p_presentation uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'type', s.type, 'question', s.question, 'options', s.options,
    'seconds', s.seconds, 'points', s.points, 'chart', s.chart, 'correct', a.correct) order by s.position), '[]')
  from public.slides s left join public.slide_answers a on a.slide_id = s.id
  where s.presentation_id = p_presentation;
$$;

-- Sesiones anteriores a este cambio: la mejor copia disponible es la presentación actual.
update public.sessions s set slides = public.snapshot_slides(s.presentation_id),
  shown = (select count(*) from public.slides x join public.slides c on c.id = s.slide_id
           where x.presentation_id = s.presentation_id and x.position <= c.position),
  ended_at = case when s.phase = 'ended' then coalesce(s.ends_at, s.created_at) end;

create or replace function public.save_presentation(p_id uuid, p_name text, p_slides jsonb) returns void
language plpgsql set search_path = '' as $$
declare v jsonb; v_pos int := 0; v_slide uuid;
begin
  update public.presentations set name = trim(p_name), updated_at = now() where id = p_id;
  if not found then raise exception 'not_found'; end if;
  if exists (select 1 from public.sessions where presentation_id = p_id and phase <> 'ended') then
    raise exception 'session_open';
  end if;
  if jsonb_array_length(p_slides) > 100 then raise exception 'too_many_slides'; end if;

  delete from public.slides where presentation_id = p_id
    and id not in (select (e ->> 'id')::uuid from jsonb_array_elements(p_slides) e);

  for v in select e from jsonb_array_elements(p_slides) e loop
    v_slide := (v ->> 'id')::uuid;
    insert into public.slides (id, presentation_id, position, type, question, options, seconds, points, chart)
    values (v_slide, p_id, v_pos, v ->> 'type', v ->> 'question', v -> 'options',
            (v ->> 'seconds')::int, (v ->> 'points')::int, coalesce(v ->> 'chart', 'bars'))
    on conflict (id) do update set position = excluded.position, type = excluded.type,
      question = excluded.question, options = excluded.options,
      seconds = excluded.seconds, points = excluded.points, chart = excluded.chart
      where public.slides.presentation_id = p_id;
    delete from public.slide_answers where slide_id = v_slide;
    if v ->> 'type' = 'quiz' and v ->> 'correct' is not null then
      if (v ->> 'correct')::int >= jsonb_array_length(v -> 'options') then raise exception 'bad_correct'; end if;
      insert into public.slide_answers values (v_slide, (v ->> 'correct')::int);
    end if;
    v_pos := v_pos + 1;
  end loop;
end $$;

create or replace function public.public_state(p_session uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s public.sessions; sl public.slides; v jsonb; v_show boolean;
begin
  select * into s from public.sessions where id = p_session;
  if not found then return null; end if;
  select * into sl from public.slides where id = s.slide_id;
  v_show := s.phase in ('results', 'leaderboard');
  v := jsonb_build_object(
    'session_id', s.id, 'version', s.version, 'phase', s.phase,
    'name', (select name from public.presentations where id = s.presentation_id),
    'starts_at', s.starts_at, 'ends_at', s.ends_at, 'server_now', clock_timestamp());
  if sl.id is not null and s.phase <> 'ended' then
    v := v || jsonb_build_object('slide', jsonb_build_object(
      'id', sl.id, 'type', sl.type, 'question', sl.question, 'options', sl.options,
      'seconds', sl.seconds, 'points', sl.points, 'chart', sl.chart,
      'index', (select count(*) from public.slides x where x.presentation_id = sl.presentation_id and x.position < sl.position),
      'total', (select count(*) from public.slides x where x.presentation_id = sl.presentation_id)));
  end if;
  if v_show then
    v := v || jsonb_build_object(
      'correct', (select correct from public.slide_answers where slide_id = sl.id),
      'counts', (select jsonb_agg((select count(*) from public.responses r
                   join public.participants p on p.id = r.participant_id and not p.kicked
                   where r.session_id = s.id and r.slide_id = sl.id and r.choice = i) order by i)
                 from generate_series(0, jsonb_array_length(sl.options) - 1) i));
  end if;
  if s.phase in ('leaderboard', 'ended') then
    v := v || jsonb_build_object(
      'scored', exists (select 1 from public.slides x where x.presentation_id = s.presentation_id and x.type = 'quiz'),
      'top', coalesce((select jsonb_agg(jsonb_build_object('nickname', t.nickname, 'score', t.score, 'rank', t.rank))
        from (select * from public.session_scores(s.id) order by rank, nickname limit 5) t), '[]'));
  end if;
  return v;
end $$;

create or replace function public.start_session(p_presentation uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform 1 from public.presentations where id = p_presentation and owner_id = auth.uid() for update;
  if not found or not public.is_creator() then raise exception 'not_allowed'; end if;
  select id into v_id from public.sessions where presentation_id = p_presentation and phase <> 'ended';
  if found then return v_id; end if;
  if not exists (select 1 from public.slides where presentation_id = p_presentation) then
    raise exception 'no_slides';
  end if;
  if exists (select 1 from public.slides s left join public.slide_answers a on a.slide_id = s.id
             where s.presentation_id = p_presentation
               and (trim(s.question) = '' or (s.type = 'quiz' and a.correct is null)
                    or exists (select 1 from jsonb_array_elements_text(s.options) o where trim(o) = ''))) then
    raise exception 'incomplete_slides';
  end if;
  insert into public.sessions (presentation_id, slides)
    values (p_presentation, public.snapshot_slides(p_presentation)) returning id into v_id;
  return v_id;
end $$;

create or replace function public.advance_session(p_session uuid, p_version int, p_end boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.sessions; sl public.slides; nx public.slides; v_phase text; v_start timestamptz;
begin
  perform public.assert_host(p_session);
  select * into s from public.sessions where id = p_session for update;
  if s.version <> p_version or s.phase = 'ended' then return public.host_state(p_session); end if;

  select * into sl from public.slides where id = s.slide_id;
  select * into nx from public.slides where presentation_id = s.presentation_id
    and position > coalesce(sl.position, -1) order by position limit 1;

  v_phase := case
    when p_end then 'ended'
    when s.phase = 'question' then 'results'
    when nx.id is null then 'ended'
    when s.phase = 'results' and sl.type = 'quiz' then 'leaderboard'
    else 'question' end;

  if v_phase = 'question' then
    v_start := clock_timestamp() + interval '4 seconds';
    update public.sessions set phase = 'question', slide_id = nx.id, starts_at = v_start,
      ends_at = v_start + make_interval(secs => nx.seconds), version = version + 1,
      shown = (select count(*) from public.slides where presentation_id = s.presentation_id and position <= nx.position)
      where id = s.id;
  else
    update public.sessions set phase = v_phase, version = version + 1,
      ended_at = case when v_phase = 'ended' then clock_timestamp() end where id = s.id;
  end if;
  return public.host_state(p_session);
end $$;

create or replace function public.submit_answer(p_token uuid, p_slide uuid, p_choice int) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.participants; s public.sessions; sl public.slides; v_correct int; v_now timestamptz; v_used float; v_ok boolean;
begin
  select * into p from public.participants where token_hash = sha256(convert_to(p_token::text, 'UTF8')) and not kicked;
  if not found then raise exception 'not_joined'; end if;
  -- Bloqueo compartido: la pregunta no puede cerrarse a mitad de este registro.
  select * into s from public.sessions where id = p.session_id for share;
  v_now := clock_timestamp();
  if s.phase <> 'question' or s.slide_id is distinct from p_slide or v_now < s.starts_at
     or v_now > s.ends_at + interval '1 second' then raise exception 'closed'; end if;
  select * into sl from public.slides where id = p_slide;
  if p_choice is null or p_choice < 0 or p_choice >= jsonb_array_length(sl.options) then raise exception 'bad_choice'; end if;
  if sl.type = 'quiz' then
    select correct into v_correct from public.slide_answers where slide_id = p_slide;
    v_ok := v_correct = p_choice;
  end if;
  v_used := least(1, extract(epoch from v_now - s.starts_at) / sl.seconds);
  begin
    insert into public.responses (participant_id, slide_id, session_id, choice, correct, points, answered_at, seconds)
    values (p.id, p_slide, s.id, p_choice, v_ok,
            case when v_ok then round(sl.points * (1 - 0.5 * v_used))::int else 0 end, v_now,
            round(least(sl.seconds, extract(epoch from v_now - s.starts_at)), 2));
  exception when unique_violation then raise exception 'already_answered';
  end;
end $$;

-- Todo en una llamada: la API corta las consultas normales en 1000 filas.
create function public.session_results(p_session uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s public.sessions;
begin
  perform public.assert_host(p_session);
  select * into s from public.sessions where id = p_session;
  return jsonb_build_object(
    'name', (select name from public.presentations where id = s.presentation_id),
    'started_at', s.created_at, 'ended_at', s.ended_at,
    'slides', coalesce((select jsonb_agg(e.v || jsonb_build_object('counts',
        (select jsonb_agg((select count(*) from public.responses r
           join public.participants p on p.id = r.participant_id and not p.kicked
           where r.session_id = s.id and r.slide_id = (e.v ->> 'id')::uuid and r.choice = i) order by i)
         from generate_series(0, jsonb_array_length(e.v -> 'options') - 1) i)) order by e.n)
      from jsonb_array_elements(s.slides) with ordinality e(v, n) where e.n <= s.shown), '[]'),
    'participants', coalesce((select jsonb_agg(jsonb_build_object('id', t.participant_id, 'nickname', t.nickname,
        'score', t.score, 'rank', t.rank,
        'hits', (select count(*) from public.responses r where r.participant_id = t.participant_id and r.correct))
        order by t.rank, t.nickname)
      from public.session_scores(s.id) t), '[]'),
    'responses', coalesce((select jsonb_agg(jsonb_build_object('participant_id', r.participant_id, 'slide_id', r.slide_id,
        'choice', r.choice, 'correct', r.correct, 'points', r.points, 'seconds', r.seconds))
      from public.responses r join public.participants p on p.id = r.participant_id and not p.kicked
      where r.session_id = s.id), '[]'));
end $$;

revoke execute on function public.snapshot_slides(uuid), public.session_results(uuid) from public, anon, authenticated;
grant execute on function public.session_results(uuid) to authenticated;
