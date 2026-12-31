-- =============================================================================
-- FEDERATI · Cerrar las 7 tablas sin RLS (Supabase Iberion)
-- -----------------------------------------------------------------------------
-- Censo 29-12-2026: active_matches, alliance_chat, battle_pass_definitions,
-- match_history, replay_shares, user_achievements, user_battle_pass salían
-- con rowsecurity = false: cualquiera con la clave publishable podía leer,
-- insertar, editar y BORRAR sus filas vía PostgREST.
--
-- Verificación en el repo (clon Hexfrontera-run, 29-12-2026): NINGUNA de las
-- 7 se referencia en js/, sql/, supabase/, tools/ ni tester_qa/. El cliente
-- actual solo toca por REST hf_players, hf_map_scores, hf_daily_scores,
-- hf_community_maps, hf_first_contact_events, hf_learn_rows y RPCs
-- fn_hf_* / fn_ef_* (js/cloud.js, js/online.js, js/event-feedback.js).
-- Las repeticiones compartidas van por sql/short_links.sql (hf_map_links),
-- no por replay_shares. Es decir: son tablas legado o de funciones aún no
-- conectadas (alianzas, pase de batalla, logros).
--
-- Por eso el cierre seguro es: RLS activado + privilegios revocados para
-- anon/authenticated + NINGUNA política. Solo service_role y funciones
-- SECURITY DEFINER podrán tocarlas. El juego actual no se entera.
-- Idempotente: se puede ejecutar varias veces.
-- =============================================================================

-- 1) Activar RLS en las 7 -----------------------------------------------------
alter table if exists public.active_matches          enable row level security;
alter table if exists public.alliance_chat           enable row level security;
alter table if exists public.battle_pass_definitions enable row level security;
alter table if exists public.match_history           enable row level security;
alter table if exists public.replay_shares           enable row level security;
alter table if exists public.user_achievements       enable row level security;
alter table if exists public.user_battle_pass        enable row level security;

-- 2) Revocar privilegios directos de anon/authenticated -----------------------
-- Sin esto, un GRANT antiguo seguiría permitiendo acceso aunque RLS esté
-- activo (RLS sin políticas ya deniega, pero defensa en profundidad).
revoke all on table public.active_matches          from anon, authenticated;
revoke all on table public.alliance_chat           from anon, authenticated;
revoke all on table public.battle_pass_definitions from anon, authenticated;
revoke all on table public.match_history           from anon, authenticated;
revoke all on table public.replay_shares           from anon, authenticated;
revoke all on table public.user_achievements       from anon, authenticated;
revoke all on table public.user_battle_pass        from anon, authenticated;

-- 3) Sin políticas a propósito ------------------------------------------------
-- No se crea ninguna política: con RLS activo y sin políticas, anon y
-- authenticated no pueden leer ni escribir ni una fila. service_role
-- (solo servidor) y las funciones SECURITY DEFINER siguen funcionando.

-- =============================================================================
-- SI ALGÚN DÍA SE CONECTAN ESTAS FUNCIONES (no ejecutar ahora):
-- -----------------------------------------------------------------------------
-- a) battle_pass_definitions como catálogo público de solo lectura:
--      grant select on public.battle_pass_definitions to anon;
--      create policy bp_defs_lectura_publica
--        on public.battle_pass_definitions for select to anon using (true);
--    Escritura: solo service_role / panel de Supabase. Nunca insert anon.
--
-- b) replay_shares por código: NO dar select público (permitiría enumerar
--    todas las repeticiones). Alternativa segura: RPC SECURITY DEFINER
--    fn_replay_share(p_code text) que devuelva solo la fila de ese código,
--    igual que ya hacen los enlaces cortos (sql/short_links.sql).
--
-- c) user_achievements / user_battle_pass / match_history / active_matches /
--    alliance_chat: contienen datos de usuario; con anon no hay forma
--    segura de acotar «lo mío» porque el cliente de Federati no usa
--    auth.uid() (identidad = player_id + secret_key, ver
--    sql/security_hardening.sql). Alternativa: RPCs SECURITY DEFINER que
--    validen player_id + secret_key en servidor, como el resto del juego.
--    Si algún día se migra a Supabase Auth, políticas por dueño:
--      create policy dueno on public.user_achievements
--        for select to authenticated using (auth.uid() = user_id);
--    (requiere que la columna user_id sea uuid de auth.users; verificar
--    antes el esquema real con \d o information_schema.columns).
-- =============================================================================

-- Verificación tras ejecutar (debe devolver las 7 con rowsecurity = true):
--   select tablename, rowsecurity from pg_tables
--   where schemaname = 'public' and tablename in
--     ('active_matches','alliance_chat','battle_pass_definitions',
--      'match_history','replay_shares','user_achievements','user_battle_pass');

-- =============================================================================
-- NO INCLUIDAS: las 32 tablas pr_* (pr_usuarios, pr_rh_contratos,
-- pr_rh_ausencias, pr_tickets, pr_gmail_log, pr_organizaciones, etc.)
-- -----------------------------------------------------------------------------
-- Parecen de otra aplicación (RRHH/nómina/tickets), no de Federati, y
-- también están sin RLS: si contienen datos de empleados, es la exposición
-- más grave del proyecto. NO se tocan aquí porque cerrarlas a ciegas puede
-- tumbar esa aplicación si su cliente usa la clave anon directamente.
-- Antes de cerrarlas hay que saber:
--   1) Qué aplicación las usa y con qué clave (anon, authenticated con
--      Supabase Auth, o service_role desde un servidor).
--   2) Si el cliente filtra por usuario/organización (pr_organizaciones,
--      pr_usuarios_acceso_datos sugieren multi-empresa: la política
--      debería acotar por organización, no solo por usuario).
--   3) Qué columnas identifican al dueño (user_id, organizacion_id...).
-- Con eso: RLS + políticas por dueño/organización, o mover el acceso a un
-- servidor con service_role si hoy va con anon.
-- =============================================================================
