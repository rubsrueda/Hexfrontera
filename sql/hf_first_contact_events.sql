-- =====================================================================
-- hf_first_contact_events.sql
-- Telemetría mínima de primer contacto (Federati).
-- Tabla dedicada para los 4 eventos de primer contacto:
--   abrio_la_web, cerro_o_salto_intro, turno_1_completado, partida_terminada
--
-- Inserción anónima segura: cualquier cliente (anon key) puede INSERT,
-- pero no puede SELECT ni leer datos de otros jugadores.
-- =====================================================================

CREATE TABLE IF NOT EXISTS hf_first_contact_events (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  v             INTEGER NOT NULL DEFAULT 1,
  app           TEXT NOT NULL DEFAULT 'hexfrontier',
  kind          TEXT NOT NULL,                          -- abrio_la_web | cerro_o_salto_intro | turno_1_completado | partida_terminada
  at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  ts            BIGINT NOT NULL,                        -- epoch ms del cliente
  seed          BIGINT,                                 -- semilla del mapa (si aplica)
  turn_end      INTEGER,                                -- turno de cierre (si aplica)
  result        TEXT,                                   -- victoria | derrota (si aplica)
  session_id    TEXT NOT NULL DEFAULT 'anon',           -- id de sesión local
  url           TEXT,                                   -- URL de la página
  ua            TEXT,                                   -- user agent
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Índice para consultas propias (por sesión / por tipo)
CREATE INDEX IF NOT EXISTS idx_hf_first_contact_events_kind
  ON hf_first_contact_events(kind);
CREATE INDEX IF NOT EXISTS idx_hf_first_contact_events_session
  ON hf_first_contact_events(session_id);
CREATE INDEX IF NOT EXISTS idx_hf_first_contact_events_at
  ON hf_first_contact_events(at DESC);

-- ----------------------------------------------------------------------
-- Habilitar RLS
-- ----------------------------------------------------------------------
ALTER TABLE hf_first_contact_events ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------
-- Políticas RLS mínimas
-- ----------------------------------------------------------------------
-- 1. Inserción anónima: el rol `anon` (clave pública de Supabase) puede
--    INSERTar pero no puede leer nada. Esto evita exponer datos ajenos.
-- ----------------------------------------------------------------------
CREATE POLICY "anon_insert_first_contact_events"
  ON hf_first_contact_events
  FOR INSERT
  TO anon
  WITH CHECK (true);

-- 2. Lectura restringida: solo el rol `authenticated` (o service_role)
--    puede leer. En la práctica, el cliente usa `anon`, así que no puede
--    hacer SELECT de esta tabla desde el navegador.
CREATE POLICY "authenticated_read_first_contact_events"
  ON hf_first_contact_events
  FOR SELECT
  TO authenticated
  USING (true);

-- 3. El rol `service_role` tiene acceso total (bypass RLS por defecto),
--    usado por Edge Functions / admin.

-- ----------------------------------------------------------------------
-- Comentarios
-- ----------------------------------------------------------------------
COMMENT ON TABLE hf_first_contact_events IS
  'Telemetría mínima de primer contacto: eventos de arranque, salto de tutorial, turno 1 y fin de partida.';
COMMENT ON COLUMN hf_first_contact_events.kind IS
  'abrio_la_web | cerro_o_salto_intro | turno_1_completado | partida_terminada';
COMMENT ON COLUMN hf_first_contact_events.result IS
  'victoria | derrota (solo en partida_terminada)';