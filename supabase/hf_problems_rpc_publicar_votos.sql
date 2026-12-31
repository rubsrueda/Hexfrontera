-- =============================================================================
-- FEDERATI · Problemas — RPC de publicación y votos de descarte
-- -----------------------------------------------------------------------------
-- hf_problems ya existe con lectura pública de publicados y sin escritura
-- para anon (RLS). Publicar insertando directo desde el cliente será
-- denegado: esta es la vía. Dos RPC security definer, como el resto del
-- proyecto (fn_hf_auth + fn_hf_rate_limit de sql/security_hardening.sql,
-- que deben estar aplicados):
--
--   fn_hf_publish_problem(...)  publica un problema marcado por un jugador,
--                               validando id/título/objetivo/dificultad/
--                               payload y con rate limit por autor e IP.
--   fn_hf_vote_problem_down(...) voto de descarte: un voto por jugador y
--                               problema (PK), rate limit, y descarte
--                               automático al llegar a 15 votos.
--
-- Solo tablas hf_* con RLS. Idempotente: se puede ejecutar más de una vez.
-- OJO: crear funciones/tablas no devuelve filas; eso es éxito, no fallo.
-- La consulta de comprobación del final debe devolver las dos funciones,
-- las dos tablas con rowsecurity = true y el conteo de problemas.
-- Si no se ejecuta: el cliente degrada a local/enlace (candidatos locales
-- y cola de publicación), sin romper el reto diario.
-- =============================================================================

-- Tabla de votos: un voto de descarte por jugador y problema.
create table if not exists public.hf_problem_votes (
  problem_id text not null references public.hf_problems(id) on delete cascade,
  player_id  text not null,
  created_at timestamptz not null default now(),
  primary key (problem_id, player_id)
);

alter table public.hf_problem_votes enable row level security;
drop policy if exists hf_problem_votes_none on public.hf_problem_votes;
create policy hf_problem_votes_none on public.hf_problem_votes
  for all using (false) with check (false);
revoke all on public.hf_problem_votes from anon, authenticated;

-- IP del cliente según PostgREST (null en el editor SQL): para rate limit.
create or replace function public.fn_hf_client_ip()
returns text
language sql
stable
set search_path = public
as $$
  select nullif(split_part(
    coalesce((current_setting('request.headers', true)::jsonb ->> 'x-forwarded-for'), ''),
    ',', 1), '');
$$;
revoke all on function public.fn_hf_client_ip() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Publicar un problema. El cliente manda el problema ya medido por el
-- filtro IA; aquí se valida que la dificultad esté en banda (ni trivial
-- ni imposible) y que objetivo/payload tengan forma y tamaño sanos.
-- Republicar el mismo id solo lo puede hacer su autor (actualiza título,
-- objetivo, payload y dificultad; conserva votos y estado).
-- -----------------------------------------------------------------------------
create or replace function public.fn_hf_publish_problem(
  p_player text, p_secret text,
  p_id text, p_title text, p_author_kind text,
  p_objective jsonb, p_payload text, p_difficulty jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ip text := public.fn_hf_client_ip();
  v_kind text;
  v_limit numeric;
  v_rate numeric;
  v_existing public.hf_problems%rowtype;
begin
  if not public.fn_hf_auth(p_player, p_secret) then
    return jsonb_build_object('ok', false, 'msg', 'no autorizado');
  end if;

  -- Identidad y título.
  if p_id is null or p_id !~ '^[A-Za-z0-9_-]{1,64}$' or p_id like 'base-%' then
    return jsonb_build_object('ok', false, 'msg', 'id de problema no válido');
  end if;
  if p_title is null or length(btrim(p_title)) < 1 or length(p_title) > 80
     or p_title ~ '[[:cntrl:]]' then
    return jsonb_build_object('ok', false, 'msg', 'título no válido');
  end if;
  -- Desde el cliente solo publican humanos; la base IA va en el bundle.
  if coalesce(p_author_kind, 'humano') <> 'humano' then
    return jsonb_build_object('ok', false, 'msg', 'autor no válido');
  end if;

  -- Objetivo: tipo conocido, límite 1..30, casilla cuando hace falta,
  -- mínimos acotados y sin claves extrañas.
  if p_objective is null or jsonb_typeof(p_objective) <> 'object'
     or pg_column_size(p_objective) > 2048 then
    return jsonb_build_object('ok', false, 'msg', 'objetivo no válido');
  end if;
  if exists (select 1 from jsonb_object_keys(p_objective) k
             where k not in ('kind', 'cell', 'limit', 'minGold', 'minTerritory')) then
    return jsonb_build_object('ok', false, 'msg', 'objetivo con claves no válidas');
  end if;
  v_kind := p_objective ->> 'kind';
  if v_kind not in ('capital', 'city', 'survive', 'debt', 'win') then
    return jsonb_build_object('ok', false, 'msg', 'tipo de objetivo no válido');
  end if;
  v_limit := (p_objective ->> 'limit')::numeric;
  if v_limit is null or v_limit <> floor(v_limit) or v_limit < 1 or v_limit > 30 then
    return jsonb_build_object('ok', false, 'msg', 'límite de turnos no válido');
  end if;
  if v_kind in ('capital', 'city')
     and coalesce((p_objective ->> 'cell')::numeric, -1) < 0 then
    return jsonb_build_object('ok', false, 'msg', 'objetivo sin casilla');
  end if;
  if coalesce((p_objective ->> 'cell')::numeric, 0) > 10000
     or coalesce((p_objective ->> 'minGold')::numeric, 0) not between 0 and 100000
     or coalesce((p_objective ->> 'minTerritory')::numeric, 0) not between 0 and 10000 then
    return jsonb_build_object('ok', false, 'msg', 'objetivo fuera de rango');
  end if;

  -- Dificultad medida en banda: ni trivial (1) ni imposible (0).
  if p_difficulty is null or jsonb_typeof(p_difficulty) <> 'object'
     or pg_column_size(p_difficulty) > 1024 then
    return jsonb_build_object('ok', false, 'msg', 'dificultad no válida');
  end if;
  v_rate := (p_difficulty ->> 'solveRate')::numeric;
  if v_rate is null or v_rate <= 0 or v_rate >= 1 then
    return jsonb_build_object('ok', false, 'msg', 'el problema no está en banda');
  end if;
  if coalesce((p_difficulty ->> 'trials')::numeric, 0) not between 1 and 100
     or coalesce((p_difficulty ->> 'medianTurns')::numeric, 1) not between 1 and 30
     or coalesce(p_difficulty ->> 'label', 'medio') not in ('fácil', 'medio', 'difícil') then
    return jsonb_build_object('ok', false, 'msg', 'dificultad fuera de rango');
  end if;

  -- Payload: código comprimido z…/j… del formato de problema, acotado.
  if p_payload is null or length(p_payload) < 20 or length(p_payload) > 80000
     or p_payload !~ '^[zj][A-Za-z0-9_+/=-]+$' then
    return jsonb_build_object('ok', false, 'msg', 'payload no válido');
  end if;

  -- Rate limit: 5 publicaciones/hora por autor, 20/hora por IP.
  if not public.fn_hf_rate_limit('publish-problem:' || p_player, 5, 3600) then
    return jsonb_build_object('ok', false, 'msg', 'demasiadas publicaciones, espera un poco');
  end if;
  if v_ip is not null
     and not public.fn_hf_rate_limit('publish-problem-ip:' || v_ip, 20, 3600) then
    return jsonb_build_object('ok', false, 'msg', 'demasiadas publicaciones, espera un poco');
  end if;

  select * into v_existing from public.hf_problems where id = p_id;
  if found and coalesce(v_existing.author_id, '') <> p_player then
    return jsonb_build_object('ok', false, 'msg', 'ese id ya es de otro autor');
  end if;

  insert into public.hf_problems
    (id, title, author_kind, author_id, objective, payload, difficulty, status)
  values
    (p_id, btrim(p_title), 'humano', p_player, p_objective, p_payload, p_difficulty, 'published')
  on conflict (id) do update
    set title = excluded.title,
        objective = excluded.objective,
        payload = excluded.payload,
        difficulty = excluded.difficulty;
  -- Ojo: en republicación no se tocan status/plays/solves/votes_down:
  -- un problema descartado por votos no resucita republicándolo.

  return jsonb_build_object('ok', true, 'id', p_id);
exception
  when invalid_text_representation or numeric_value_out_of_range then
    return jsonb_build_object('ok', false, 'msg', 'objetivo o dificultad no válidos');
end;
$$;

-- -----------------------------------------------------------------------------
-- Voto de descarte («este problema no sirve»). Un voto por jugador y
-- problema lo garantiza la PK de hf_problem_votes; rate limit por
-- jugador e IP; el autor no vota lo suyo; a los 15 votos el problema
-- pasa a 'discarded' y sale del pool (la lectura pública ya lo oculta).
-- -----------------------------------------------------------------------------
create or replace function public.fn_hf_vote_problem_down(
  p_problem_id text, p_player text, p_secret text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ip text := public.fn_hf_client_ip();
  v_problem public.hf_problems%rowtype;
  v_votes int;
  v_status text;
begin
  if not public.fn_hf_auth(p_player, p_secret) then
    return jsonb_build_object('ok', false, 'msg', 'no autorizado');
  end if;
  if not public.fn_hf_rate_limit('vote-problem:' || p_player, 30, 3600) then
    return jsonb_build_object('ok', false, 'msg', 'demasiados votos, espera un poco');
  end if;
  if v_ip is not null
     and not public.fn_hf_rate_limit('vote-problem-ip:' || v_ip, 60, 3600) then
    return jsonb_build_object('ok', false, 'msg', 'demasiados votos, espera un poco');
  end if;

  select * into v_problem from public.hf_problems where id = p_problem_id;
  if not found or v_problem.status <> 'published' then
    return jsonb_build_object('ok', false, 'msg', 'problema no encontrado');
  end if;
  if coalesce(v_problem.author_id, '') = p_player then
    return jsonb_build_object('ok', false, 'msg', 'no puedes descartar tu propio problema');
  end if;

  begin
    insert into public.hf_problem_votes (problem_id, player_id)
    values (p_problem_id, p_player);
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'msg', 'ya votaste este problema',
                              'votes_down', v_problem.votes_down);
  end;

  update public.hf_problems
     set votes_down = coalesce(votes_down, 0) + 1,
         status = case when coalesce(votes_down, 0) + 1 >= 15
                       then 'discarded' else status end
   where id = p_problem_id
   returning votes_down, status into v_votes, v_status;

  return jsonb_build_object('ok', true, 'votes_down', v_votes, 'status', v_status);
end;
$$;

grant execute on function public.fn_hf_publish_problem(text, text, text, text, text, jsonb, text, jsonb)
  to anon, authenticated;
grant execute on function public.fn_hf_vote_problem_down(text, text, text)
  to anon, authenticated;
revoke all on function public.fn_hf_client_ip() from public, anon, authenticated;

-- Comprobación (esperado: 2 funciones; hf_problems y hf_problem_votes
-- con rowsecurity = true; problemas_publicados = los que haya, hoy 0):
select
  (select count(*) from pg_proc
    where proname in ('fn_hf_publish_problem', 'fn_hf_vote_problem_down')
      and pronamespace = 'public'::regnamespace) as funciones_rpc,
  (select string_agg(tablename || ':' || rowsecurity, ', ' order by tablename)
     from pg_tables
    where schemaname = 'public'
      and tablename in ('hf_problems', 'hf_problem_votes')) as tablas_rls,
  (select count(*) from public.hf_problems where status = 'published')
    as problemas_publicados;
