-- =============================================================================
-- FEDERATI · Problemas (fase 3.2) — biblioteca persistente
-- -----------------------------------------------------------------------------
-- Un problema es una posición guardada para siempre con objetivo y límite
-- de turnos. Hoy funciona sin servidor (posición en el enlace + base en
-- js/problems-base.js); esta tabla es para cuando los jugadores creen los
-- suyos y haya que guardarlos, medirlos y descartar los que no sirven.
-- Solo tablas hf_* con RLS. Idempotente.
--
-- OJO: crear tabla y políticas no devuelve filas; eso es éxito, no fallo.
-- La consulta de verificación del final debe devolver la tabla con
-- rowsecurity = true y 0 filas.
-- =============================================================================

create table if not exists public.hf_problems (
  id            text primary key,              -- base-1, o id del creador
  title         text not null,
  author_kind   text not null check (author_kind in ('ia', 'humano')),
  author_id     text,                          -- player_id si es humano
  objective     jsonb not null,                -- {kind, cell?, limit}
  payload       text not null,                 -- problema completo (código z…)
  difficulty    jsonb,                         -- {label, solveRate, trials, medianTurns}
  status        text not null default 'published'
                check (status in ('published', 'discarded', 'pending')),
  plays         int not null default 0,
  solves        int not null default 0,
  votes_down    int not null default 0,        -- los jugadores descartan lo que no sirve
  created_at    timestamptz not null default now()
);

create index if not exists idx_hf_problems_status
  on public.hf_problems (status, created_at desc);

alter table public.hf_problems enable row level security;

-- Lectura pública solo de publicados; escritura solo vía RPC/servicio
-- (se añadirá con la creación por jugadores, con fn_hf_auth y rate limit
-- como el resto). Sin políticas de insert/update/delete para anon.
drop policy if exists hf_problems_read on public.hf_problems;
create policy hf_problems_read on public.hf_problems
  for select using (status = 'published');

revoke all on public.hf_problems from anon, authenticated;
grant select on public.hf_problems to anon, authenticated;

-- Verificación (esperado: 1 fila, rowsecurity = true):
select tablename, rowsecurity from pg_tables
where schemaname = 'public' and tablename = 'hf_problems';
