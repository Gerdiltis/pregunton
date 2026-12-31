-- Pregunton: esquema, seguridad y funciones.
-- Los invitados nunca acceden a las tablas: solo a las funciones del final.

create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  role text not null check (role in ('admin', 'creator')),
  created_at timestamptz not null default now()
);

create table public.presentations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  join_code text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.presentations (owner_id);

create table public.slides (
  id uuid primary key default gen_random_uuid(),
  presentation_id uuid not null references public.presentations on delete cascade,
  position int not null,
  type text not null check (type in ('quiz', 'poll')),
  question text not null default '' check (char_length(question) <= 300),
  options jsonb not null check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) between 2 and 6),
  seconds int not null default 20 check (seconds between 5 and 120),
  points int not null default 1000 check (points between 0 and 2000)
);
create index on public.slides (presentation_id, position);

-- Separada de slides para que la solución no viaje nunca junto a la pregunta.
create table public.slide_answers (
  slide_id uuid primary key references public.slides on delete cascade,
  correct int not null check (correct between 0 and 5)
);

create table public.sessions (
  id uuid primary key default gen_random_uuid(),
  presentation_id uuid not null references public.presentations on delete cascade,
  phase text not null default 'lobby' check (phase in ('lobby', 'question', 'results', 'leaderboard', 'ended')),
  slide_id uuid references public.slides on delete set null,
  starts_at timestamptz,
  ends_at timestamptz,
  version int not null default 1,
  created_at timestamptz not null default now()
);
create unique index one_open_session on public.sessions (presentation_id) where phase <> 'ended';
create index on public.sessions (presentation_id);
create index on public.sessions (slide_id);

create table public.participants (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions on delete cascade,
  nickname text not null check (char_length(nickname) between 1 and 24),
  token_hash bytea not null unique,
  shard int not null,
  kicked boolean not null default false,
  joined_at timestamptz not null default now()
);
create unique index one_nickname on public.participants (session_id, lower(nickname)) where not kicked;
create index on public.participants (session_id);

create table public.responses (
  participant_id uuid not null references public.participants on delete cascade,
  slide_id uuid not null references public.slides on delete cascade,
  session_id uuid not null references public.sessions on delete cascade,
  choice int not null check (choice between 0 and 5),
  correct boolean,
  points int not null default 0,
  answered_at timestamptz not null default now(),
  primary key (participant_id, slide_id)
);
create index on public.responses (session_id, slide_id);
create index on public.responses (slide_id);

-- ---------- Permisos ----------

create function public.is_creator() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = auth.uid());
$$;

alter table public.profiles enable row level security;
alter table public.presentations enable row level security;
alter table public.slides enable row level security;
alter table public.slide_answers enable row level security;
alter table public.sessions enable row level security;
alter table public.participants enable row level security;
alter table public.responses enable row level security;

revoke all on public.profiles, public.presentations, public.slides, public.slide_answers,
  public.sessions, public.participants, public.responses from public, anon, authenticated;
grant select on public.profiles, public.sessions, public.participants, public.responses to authenticated;
grant select, insert, update, delete on public.slides, public.slide_answers to authenticated;
grant select, delete on public.presentations to authenticated;
grant update (name, updated_at) on public.presentations to authenticated;

create policy own_profile on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy own_presentations on public.presentations for all to authenticated
  using (owner_id = (select auth.uid()) and (select public.is_creator()))
  with check (owner_id = (select auth.uid()) and (select public.is_creator()));
-- Las subconsultas aplican a su vez la política de presentations.
create policy own_slides on public.slides for all to authenticated
  using (exists (select 1 from public.presentations p where p.id = presentation_id))
  with check (exists (select 1 from public.presentations p where p.id = presentation_id));
create policy own_answers on public.slide_answers for all to authenticated
  using (exists (select 1 from public.slides s where s.id = slide_id))
  with check (exists (select 1 from public.slides s where s.id = slide_id));
create policy own_sessions on public.sessions for select to authenticated
  using (exists (select 1 from public.presentations p where p.id = presentation_id));
create policy own_participants on public.participants for select to authenticated
  using (exists (select 1 from public.sessions s where s.id = session_id));
create policy own_responses on public.responses for select to authenticated
  using (exists (select 1 from public.sessions s where s.id = session_id));

-- Canales privados: se pueden escuchar, pero ningún cliente puede emitir.
create policy listen_to_sessions on realtime.messages for select to anon, authenticated
  using (extension = 'broadcast' and (select realtime.topic()) like 's:%');

-- ---------- Creación y edición ----------

create function public.create_presentation(p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_code text;
begin
  if not public.is_creator() then raise exception 'not_allowed'; end if;
  loop
    v_code := (100000 + floor(random() * 900000))::int::text;
    begin
      insert into public.presentations (owner_id, name, join_code)
      values (auth.uid(), trim(p_name), v_code) returning id into v_id;
      return v_id;
    exception when unique_violation then null; -- código repetido: otro intento
    end;
  end loop;
end $$;

-- Con permisos de quien llama: RLS decide qué puede guardar.
create function public.save_presentation(p_id uuid, p_name text, p_slides jsonb) returns void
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
    insert into public.slides (id, presentation_id, position, type, question, options, seconds, points)
    values (v_slide, p_id, v_pos, v ->> 'type', v ->> 'question', v -> 'options',
            (v ->> 'seconds')::int, (v ->> 'points')::int)
    on conflict (id) do update set position = excluded.position, type = excluded.type,
      question = excluded.question, options = excluded.options,
      seconds = excluded.seconds, points = excluded.points
      where public.slides.presentation_id = p_id;
    delete from public.slide_answers where slide_id = v_slide;
    if v ->> 'type' = 'quiz' and v ->> 'correct' is not null then
      if (v ->> 'correct')::int >= jsonb_array_length(v -> 'options') then raise exception 'bad_correct'; end if;
      insert into public.slide_answers values (v_slide, (v ->> 'correct')::int);
    end if;
    v_pos := v_pos + 1;
  end loop;
end $$;

-- ---------- Estado compartido (uso interno) ----------

create function public.session_scores(p_session uuid)
returns table (participant_id uuid, nickname text, score bigint, rank bigint)
language sql stable security definer set search_path = '' as $$
  select p.id, p.nickname, coalesce(sum(r.points), 0),
         rank() over (order by coalesce(sum(r.points), 0) desc)
  from public.participants p
  left join public.responses r on r.participant_id = p.id
  where p.session_id = p_session and not p.kicked
  group by p.id;
$$;

create function public.public_state(p_session uuid) returns jsonb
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
      'seconds', sl.seconds, 'points', sl.points,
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

-- ---------- Presentador ----------

create function public.assert_host(p_session uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_creator() or not exists (
    select 1 from public.sessions s join public.presentations p on p.id = s.presentation_id
    where s.id = p_session and p.owner_id = auth.uid()) then
    raise exception 'not_allowed';
  end if;
end $$;

create function public.start_session(p_presentation uuid) returns uuid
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
  insert into public.sessions (presentation_id) values (p_presentation) returning id into v_id;
  return v_id;
end $$;

create function public.host_state(p_session uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.assert_host(p_session);
  return public.public_state(p_session) || jsonb_build_object(
    'participants', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'nickname', nickname) order by joined_at)
      from public.participants where session_id = p_session and not kicked), '[]'),
    'shards', coalesce((select max(shard) + 1 from public.participants where session_id = p_session), 0),
    'answered', (select count(*) from public.responses r
      join public.sessions s on s.id = r.session_id and s.slide_id = r.slide_id
      join public.participants p on p.id = r.participant_id and not p.kicked
      where r.session_id = p_session));
end $$;

-- p_version evita que un doble clic avance dos pasos.
create function public.advance_session(p_session uuid, p_version int, p_end boolean default false) returns jsonb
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
      ends_at = v_start + make_interval(secs => nx.seconds), version = version + 1 where id = s.id;
  else
    update public.sessions set phase = v_phase, version = version + 1 where id = s.id;
  end if;
  return public.host_state(p_session);
end $$;

-- El presentador llama una vez por canal, con pausa, para respetar el límite de mensajes.
create function public.push_state(p_session uuid, p_shard int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.assert_host(p_session);
  perform realtime.send(public.public_state(p_session), 'state', 's:' || p_session || ':' || p_shard, true);
end $$;

create function public.kick_participant(p_participant uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.assert_host((select session_id from public.participants where id = p_participant));
  update public.participants set kicked = true where id = p_participant;
end $$;

-- ---------- Invitados ----------

create function public.find_session(p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name', p.name, 'open', exists (
    select 1 from public.sessions s where s.presentation_id = p.id and s.phase <> 'ended'))
  from public.presentations p where p.join_code = p_code;
$$;

create function public.get_state(p_token uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p public.participants; s public.sessions; r public.responses; v_me jsonb;
begin
  select * into p from public.participants where token_hash = sha256(convert_to(p_token::text, 'UTF8'));
  if not found then return jsonb_build_object('status', 'gone'); end if;
  if p.kicked then return jsonb_build_object('status', 'kicked'); end if;
  select * into s from public.sessions where id = p.session_id;
  select * into r from public.responses where participant_id = p.id and slide_id = s.slide_id;
  v_me := jsonb_build_object('nickname', p.nickname, 'shard', p.shard, 'choice', r.choice);
  -- Acierto y puntos solo cuando la pregunta ya está cerrada.
  if s.phase in ('results', 'leaderboard', 'ended') then
    v_me := v_me || (select jsonb_build_object('score', t.score, 'rank', t.rank)
                     from public.session_scores(s.id) t where t.participant_id = p.id)
                 || jsonb_build_object('correct', r.correct, 'points', coalesce(r.points, 0));
  end if;
  return jsonb_build_object('status', 'ok', 'me', v_me, 'state', public.public_state(s.id));
end $$;

-- El navegador genera el token: si se pierde la respuesta, puede repetir sin duplicarse.
create function public.join_session(p_code text, p_nickname text, p_token uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_session uuid; v_hash bytea := sha256(convert_to(p_token::text, 'UTF8')); v_total int; v_active int;
  v_nick text := trim(regexp_replace(p_nickname, '\s+', ' ', 'g'));
begin
  if exists (select 1 from public.participants where token_hash = v_hash) then
    return public.get_state(p_token);
  end if;
  if char_length(v_nick) not between 1 and 24 then raise exception 'bad_nickname'; end if;
  select s.id into v_session from public.sessions s join public.presentations p on p.id = s.presentation_id
    where p.join_code = p_code and s.phase <> 'ended' for update of s;
  if not found then raise exception 'not_open'; end if;
  select count(*), count(*) filter (where not kicked) into v_total, v_active
    from public.participants where session_id = v_session;
  if v_active >= 180 then raise exception 'session_full'; end if;
  begin
    insert into public.participants (session_id, nickname, token_hash, shard)
    values (v_session, v_nick, v_hash, v_total / 40);
  exception when unique_violation then raise exception 'nickname_taken';
  end;
  return public.get_state(p_token);
end $$;

create function public.submit_answer(p_token uuid, p_slide uuid, p_choice int) returns void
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
    insert into public.responses (participant_id, slide_id, session_id, choice, correct, points, answered_at)
    values (p.id, p_slide, s.id, p_choice, v_ok,
            case when v_ok then round(sl.points * (1 - 0.5 * v_used))::int else 0 end, v_now);
  exception when unique_violation then raise exception 'already_answered';
  end;
end $$;

-- Las funciones son ejecutables por todos por defecto: se cierran y se abren una a una.
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.is_creator(), public.create_presentation(text),
  public.save_presentation(uuid, text, jsonb), public.start_session(uuid), public.host_state(uuid),
  public.advance_session(uuid, int, boolean), public.push_state(uuid, int),
  public.kick_participant(uuid) to authenticated;
grant execute on function public.find_session(text), public.get_state(uuid),
  public.join_session(text, text, uuid), public.submit_answer(uuid, uuid, int) to anon, authenticated;
