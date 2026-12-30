-- ============================================================================
-- FEDERATI · Aprendizaje desde partidas terminadas (29-12-2026)
-- ----------------------------------------------------------------------------
-- QUÉ HACE ESTE ARCHIVO
--   Crea la tabla hf_learn_rows donde el juego sube, al terminar cada
--   partida, las decisiones registradas en vivo (js/learn-live.js), cada una
--   con su estado económico y etiquetada con ganador/perdedor. Con esas
--   filas, tools/train-loop.mjs --human entrena a la IA rival imitando al
--   ganador.
--
-- CÓMO USARLO (Ruben)
--   Supabase → proyecto Iberion → SQL Editor → pegar TODO este archivo →
--   Run. Es idempotente: ejecutarlo dos veces no rompe nada.
--
-- SEGURIDAD
--   Row-Level Security activado y UNA sola política: el cliente anónimo
--   (clave publishable) solo puede INSERTAR filas con forma sensata.
--   No hay políticas de SELECT/UPDATE/DELETE para anon: nadie puede leer,
--   editar ni borrar filas ajenas desde el navegador. La lectura para
--   entrenar se hace con la clave service_role (salta RLS), que vive solo
--   en el entorno de quien entrena, nunca en el repo ni en el cliente.
-- ============================================================================

-- 1) La tabla. Una fila = una decisión en una partida.
create table if not exists public.hf_learn_rows (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  game_id     text not null,          -- id de partida del registro en vivo
  player_id   text,                   -- identidad opaca del jugador (HF-XXXX)
  turn        int  not null,
  seat        int  not null,          -- asiento que tomó la decisión
  human       boolean not null,       -- true si decidió una persona
  kind        text not null,          -- unit | recruit | build | bank | loan
  detail      jsonb not null default '{}'::jsonb,  -- qué hizo exactamente
  eco         jsonb not null default '{}'::jsonb,  -- economía/territorio al decidir
  won         boolean,                -- ganó esa facción (null = empate/sin ganador)
  app_version text                    -- versión del cliente que subió la fila
);

-- 2) Índices: agrupar por partida y leer lo nuevo desde una fecha.
create index if not exists hf_learn_rows_game_idx
  on public.hf_learn_rows (game_id);
create index if not exists hf_learn_rows_created_idx
  on public.hf_learn_rows (created_at);

-- 3) RLS activado. Sin políticas, nadie con la clave pública toca la tabla;
--    la única política de abajo abre solo la inserción acotada.
alter table public.hf_learn_rows enable row level security;

-- 4) Única política: insert anónimo con controles de cordura.
--    - kind en la lista cerrada que produce learn-live.js
--    - turn entre 1 y 200, seat entre 0 y 15
--    - detail y eco acotados en tamaño (nadie sube megas de basura)
--    - game_id con longitud razonable
--    OJO: no se crean políticas de select/update/delete para anon a
--    propósito. Si algún día hacen falta, que sea una decisión explícita.
drop policy if exists hf_learn_rows_insert_anon on public.hf_learn_rows;
create policy hf_learn_rows_insert_anon
  on public.hf_learn_rows
  for insert
  to anon
  with check (
    kind in ('unit', 'recruit', 'build', 'bank', 'loan')
    and turn between 1 and 200
    and seat between 0 and 15
    and length(game_id) between 1 and 80
    and pg_column_size(detail) <= 2048
    and pg_column_size(eco) <= 4096
  );

-- 5) Permisos de tabla coherentes con la política: anon solo inserta.
--    (RLS manda, pero quitar el resto de privilegios es cinturón y tirantes.)
revoke all on public.hf_learn_rows from anon;
grant insert on public.hf_learn_rows to anon;
-- service_role conserva acceso completo para leer al entrenar (salta RLS).
grant all on public.hf_learn_rows to service_role;

-- ============================================================================
-- PLANTILLA APARTE · CERRAR LA TABLA PÚBLICA QUE MARQUE ADVISORS
-- ----------------------------------------------------------------------------
-- *** RELLENA EL NOMBRE ***
-- Esto NO se ejecuta tal cual: está comentado. Cuando Advisors diga qué
-- tabla está pública sin RLS, sustituye NOMBRE_TABLA por ese nombre,
-- descomenta SOLO el bloque que corresponda a su uso y ejecútalo.
--
-- Antes de cerrar, piensa quién la usa:
--   a) Solo el servidor / Edge Functions (service_role): activa RLS y no
--      crees ninguna política para anon. El cliente deja de verla y el
--      servidor sigue trabajando igual.
--   b) El cliente la lee (p. ej. clasificaciones): RLS + política SELECT
--      para anon, sin insert/update/delete públicos; las escrituras deben
--      ir por RPC validada (como fn_hf_submit_map_score).
--   c) El cliente inserta directamente: RLS + política INSERT acotada
--      como la de hf_learn_rows, sin select/update/delete.
--
-- -- a) Solo servidor:
-- -- alter table public.NOMBRE_TABLA enable row level security;
-- -- revoke all on public.NOMBRE_TABLA from anon;
-- -- grant all on public.NOMBRE_TABLA to service_role;
--
-- -- b) Lectura pública, escritura solo servidor/RPC:
-- -- alter table public.NOMBRE_TABLA enable row level security;
-- -- drop policy if exists NOMBRE_TABLA_select_anon on public.NOMBRE_TABLA;
-- -- create policy NOMBRE_TABLA_select_anon
-- --   on public.NOMBRE_TABLA for select to anon using (true);
-- -- revoke insert, update, delete on public.NOMBRE_TABLA from anon;
-- -- grant select on public.NOMBRE_TABLA to anon;
-- -- grant all on public.NOMBRE_TABLA to service_role;
--
-- -- c) Inserción pública acotada (ajusta el with check a sus columnas):
-- -- alter table public.NOMBRE_TABLA enable row level security;
-- -- drop policy if exists NOMBRE_TABLA_insert_anon on public.NOMBRE_TABLA;
-- -- create policy NOMBRE_TABLA_insert_anon
-- --   on public.NOMBRE_TABLA for insert to anon
-- --   with check (true);  -- <-- acota aquí: rangos, tamaños, listas cerradas
-- -- revoke select, update, delete on public.NOMBRE_TABLA from anon;
-- -- grant insert on public.NOMBRE_TABLA to anon;
-- -- grant all on public.NOMBRE_TABLA to service_role;
--
-- Tras ejecutarlo, vuelve a Advisors y confirma que el aviso desaparece y
-- prueba en federati.org lo que use esa tabla (salas, nube, clasificación).
-- ============================================================================
