-- ============================================
-- TABLAS HF_: SISTEMA DE SUGERENCIAS (TUTORIAL)
-- Diseño basado en dominios (6 áreas) y acciones (UI + mutación futura)
-- Carga una sola vez al iniciar partida en memoria.
-- No se consulta en cada clic.
-- ============================================

-- ---------------------------------------------------------
-- HF_tutorial_dominios: Las 7 áreas del juego
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS HF_tutorial_dominios (
    codigo VARCHAR(50) PRIMARY KEY,
    nombre_legible VARCHAR(100) NOT NULL,
    alcance VARCHAR(50) NOT NULL,
    descripcion TEXT
);

-- ---------------------------------------------------------
-- HF_tutorial_acciones: Acciones de UI (tutorial actual) y mutación (futuro)
-- Usa id SERIAL como PK para referencias en HF_tutorial_reglas
-- ============================================
CREATE TABLE IF NOT EXISTS HF_tutorial_acciones (
    id SERIAL PRIMARY KEY,
    codigo VARCHAR(50) NOT NULL UNIQUE,
    tipo VARCHAR(20) NOT NULL CHECK (tipo IN ('ui', 'mutacion')),
    nombre_legible VARCHAR(100) NOT NULL,
    descripcion TEXT,
    parametros_requeridos JSONB DEFAULT '{}',
    activa BOOLEAN DEFAULT TRUE
);

-- ---------------------------------------------------------
-- HF_tutorial_condiciones: Condiciones evaluables en memoria
-- Cada condición es una pregunta sí/no sobre el estado actual
-- ============================================
CREATE TABLE IF NOT EXISTS HF_tutorial_condiciones (
    id SERIAL PRIMARY KEY,
    codigo VARCHAR(60) NOT NULL UNIQUE,
    nombre_legible VARCHAR(100) NOT NULL,
    descripcion TEXT,
    activa BOOLEAN DEFAULT TRUE
);

-- ---------------------------------------------------------
-- HF_tutorial_reglas: Reglas (CONDICIÓN → ACCIÓN → MENSAJE)
-- Cada regla dice: SI [condición] ENTONCES [acción] MUESTRA [mensaje]
-- ============================================
CREATE TABLE IF NOT EXISTS HF_tutorial_reglas (
    id SERIAL PRIMARY KEY,
    nombre VARCHAR(100) NOT NULL,
    
    -- SUJETO: condición que debe cumplirse
    condicion_id INTEGER REFERENCES HF_tutorial_condiciones(id),
    condicion_params JSONB DEFAULT '{}',
    
    -- VERBO: acción del juego
    accion_id INTEGER REFERENCES HF_tutorial_acciones(id),
    accion_parametros JSONB DEFAULT '{}',
    
    -- OBJETO: texto de la burbuja
    instruccion_texto TEXT NOT NULL,
    
    prioridad INTEGER DEFAULT 100,
    activa BOOLEAN DEFAULT TRUE,
    fecha_creacion TIMESTAMP DEFAULT NOW()
);

-- ---------------------------------------------------------
-- HF_tutorial_player_estado: Estado del jugador en MEMORIA
-- (se actualiza cada vez que el jugador hace una acción,
--  NO se consulta en cada clic del tablero)
-- ============================================
CREATE TABLE IF NOT EXISTS HF_tutorial_player_estado (
    jugador_id INTEGER PRIMARY KEY REFERENCES jugadores(id) ON DELETE CASCADE,
    turno_actual INTEGER DEFAULT 1,
    
    -- Unidades
    unidades_sin_mover INTEGER DEFAULT 0,
    unidad_seleccionada BOOLEAN DEFAULT FALSE,
    unidad_seleccionada_tiene_movimiento BOOLEAN DEFAULT FALSE,
    
    -- Edificios
    puede_construir_bastion BOOLEAN DEFAULT FALSE,
    puede_construir_ciudad BOOLEAN DEFAULT FALSE,
    
    -- Recursos
    oro INTEGER DEFAULT 0,
    trigo INTEGER DEFAULT 0,
    madera INTEGER DEFAULT 0,
    
    -- Casillas
    casillas_trigo_sin_conquistar INTEGER DEFAULT 0,
    casillas_oro_sin_conquistar INTEGER DEFAULT 0,
    casillas_madera_sin_conquistar INTEGER DEFAULT 0,
    arboles_bloqueando_recurso_propio INTEGER DEFAULT 0,
    
    -- Combate
    contacto_enemigo BOOLEAN DEFAULT FALSE,
    
    -- Banca
    puede_intercambiar_banca BOOLEAN DEFAULT FALSE,
    
    fecha_actualizacion TIMESTAMP DEFAULT NOW()
);

-- ---------------------------------------------------------
-- HF_tutorial_evento_log: LO DE QUE REALMENTE OCURRIÓ
-- Cada acción del jugador y cada sugerencia disparada
-- ============================================
CREATE TABLE IF NOT EXISTS HF_tutorial_evento_log (
    id SERIAL PRIMARY KEY,
    jugador_id INTEGER NOT NULL REFERENCES jugadores(id) ON DELETE CASCADE,
    turno INTEGER NOT NULL,
    
    -- Qué hizo el jugador
    accion_jugador VARCHAR(50),
    accion_detalle JSONB,
    
    -- Qué regla se disparó
    regla_id INTEGER REFERENCES HF_tutorial_reglas(id),
    sugerencia_mostrada BOOLEAN DEFAULT FALSE,
    texto_mostrado TEXT,
    
    fecha TIMESTAMP DEFAULT NOW()
);

-- ---------------------------------------------------------
-- ÍNDICES
-- ---------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_hf_reglas_activa_prioridad 
    ON HF_tutorial_reglas(activa, prioridad);
CREATE INDEX IF NOT EXISTS idx_hf_estado_jugador 
    ON HF_tutorial_player_estado(jugador_id);
CREATE INDEX IF NOT EXISTS idx_hf_evento_log_jugador 
    ON HF_tutorial_evento_log(jugador_id, fecha);

-- ============================================
-- DATOS: Las 6 acciones del juego
-- ============================================
INSERT INTO HF_tutorial_acciones (codigo, tipo, nombre_legible, descripcion, icono, activa) VALUES
('mover_unidad', 'ui', 'Mover Unidad', 'Desplazar una unidad por el mapa', '🚶', TRUE),
('construir_edificio', 'ui', 'Construir Edificio', 'Erigir asentamientos, caminos, bastiones y ciudades', '🏗️', TRUE),
('reclutar_unidad', 'ui', 'Reclutar Unidad', 'Crear nuevas unidades militares en asentamientos propios', '👥', TRUE),
('intercambiar_banca', 'ui', 'Intercambiar con la Banca', 'Cambiar recursos en la capital', '🏦', TRUE),
('enviar_recursos', 'ui', 'Enviar Recursos', 'Transferir recursos entre asentamientos o unidades', '📦', TRUE),
('evolucionar_unidad', 'ui', 'Evolucionar Unidad Veterana', 'Mejorar unidades con experiencia a tier superior', '⭐', TRUE)
ON CONFLICT (codigo) DO NOTHING;

-- ============================================
-- DATOS: Las 10 condiciones (SUJETO)
-- Cada condición es una pregunta sí/no sobre el estado actual
-- ============================================
INSERT INTO HF_tutorial_condiciones (codigo, nombre_legible, descripcion) VALUES
('unidad_seleccionada_y_puede_mover', 'Unidad seleccionada con movimiento', 'Hay una unidad seleccionada y tiene mv > 0'),
('recursos_suficientes_para_2_edificios', 'Recursos para 2 edificios', 'Oro >= 20 y trigo >= 10'),
('unidad_sin_mover_y_casilla_trigo_libre', 'Unidad sin mover + trigo libre', 'Hay unidad sin mover y casilla neutral con trigo'),
('unidad_sin_mover_y_casilla_oro_libre', 'Unidad sin mover + oro libre', 'Hay unidad sin mover y casilla neutral con oro'),
('unidad_sin_mover_y_casilla_madera_libre', 'Unidad sin mover + madera libre', 'Hay unidad sin mover y casilla neutral con madera'),
('arbol_bloqueando_recurso_propio', 'Árbol bloqueando recurso propio', 'Hay casilla propia con árbol que bloquea un recurso'),
('frente_que_defender_y_unidad_sin_mover', 'Frente que defender + unidad sin mover', 'Hay unidad sin mover y hay contacto/enemigo cerca'),
('sin_unidad_ni_edificio_por_mover', 'Sin acciones disponibles', 'No hay unidades con mv > 0 ni edificios para construir'),
('puede_intercambiar_recursos_con_ventaja', 'Puede intercambiar con ventaja', 'Hay oportunidad clara en la banca'),
('unidad_veterana_puede_evolucionar', 'Unidad veterana puede evolucionar', 'Hay una unidad veterana lista para subir de nivel')
ON CONFLICT (codigo) DO NOTHING;

-- ============================================
-- DATOS: Reglas (SUJETO → VERBO → OBJETO)
-- Cada regla: SI [condición] ENTONCES [acción] MUESTRA [texto]
-- ============================================

-- Regla 1: Unidad seleccionada → moverla (PRIORIDAD 1)
INSERT INTO HF_tutorial_reglas (
    nombre, condicion_id, condicion_params,
    accion_id, accion_parametros, instruccion_texto, prioridad
) VALUES (
    'Unidad seleccionada → mover',
    (SELECT id FROM HF_tutorial_condiciones WHERE codigo = 'unidad_seleccionada_y_puede_mover'),
    '{}',
    (SELECT id FROM HF_tutorial_acciones WHERE codigo = 'mover_unidad'),
    '{"accion": "mover_unidad_seleccionada"}',
    'Has seleccionado una unidad. Mueve esa unidad a una casilla objetivo.',
    1
);

-- Regla 2: Recursos para 2 edificios → construir (PRIORIDAD 2)
INSERT INTO HF_tutorial_reglas (
    nombre, condicion_id, condicion_params,
    accion_id, accion_parametros, instruccion_texto, prioridad
) VALUES (
    'Recursos para 2 edificios → construir',
    (SELECT id FROM HF_tutorial_condiciones WHERE codigo = 'recursos_suficientes_para_2_edificios'),
    '{"recursos_minimos": {"oro": 20, "trigo": 10}, "tipos": ["bastion", "ciudad"]}',
    (SELECT id FROM HF_tutorial_acciones WHERE codigo = 'construir_edificio'),
    '{"tipos_edificio": ["bastion", "ciudad"]}',
    'Tienes recursos para construir. Considera levantar un Bastión o Ciudad.',
    2
);

-- Regla 3: Unidad sin mover + trigo sin ocupar → reclutar y mover (PRIORIDAD 3)
INSERT INTO HF_tutorial_reglas (
    nombre, condicion_id, condicion_params,
    accion_id, accion_parametros, instruccion_texto, prioridad
) VALUES (
    'Unidad sin mover + trigo → reclutar y mover',
    (SELECT id FROM HF_tutorial_condiciones WHERE codigo = 'unidad_sin_mover_y_casilla_trigo_libre'),
    '{"recursos_minimos": {"oro": 5, "trigo": 5}, "casilla_objetivo": "trigo"}',
    (SELECT id FROM HF_tutorial_acciones WHERE codigo = 'reclutar_unidad'),
    '{"tipo_unidad": "infanteria", "destino": "casilla_trigo"}',
    'Tienes recursos y hay Trigo sin ocupar. Recluta Infantería y muévela.',
    3
);

-- Regla 4: Unidad sin mover, sin trigo, pero oro libre → reclutar arquero (PRIORIDAD 4)
INSERT INTO HF_tutorial_reglas (
    nombre, condicion_id, condicion_params,
    accion_id, accion_parametros, instruccion_texto, prioridad
) VALUES (
    'Unidad sin mover + oro → reclutar arquero',
    (SELECT id FROM HF_tutorial_condiciones WHERE codigo = 'unidad_sin_mover_y_casilla_oro_libre'),
    '{"recursos_minimos": {"oro": 5}, "casilla_objetivo": "oro"}',
    (SELECT id FROM HF_tutorial_acciones WHERE codigo = 'reclutar_unidad'),
    '{"tipo_unidad": "arquero", "destino": "casilla_oro", "cantidad": 3}',
    'No hay Trigo, pero hay Oro sin ocupar. Recluta Archeros y muévelos.',
    4
);

-- Regla 5: Unidad sin mover, sin trigo ni oro, pero madera libre (PRIORIDAD 5)
INSERT INTO HF_tutorial_reglas (
    nombre, condicion_id, condicion_params,
    accion_id, accion_parametros, instruccion_texto, prioridad
) VALUES (
    'Unidad sin mover + madera → reclutar',
    (SELECT id FROM HF_tutorial_condiciones WHERE codigo = 'unidad_sin_mover_y_casilla_madera_libre'),
    '{"recurso_objetivo": "madera", "requiere_casilla_libre": true}',
    (SELECT id FROM HF_tutorial_acciones WHERE codigo = 'reclutar_unidad'),
    '{"tipo_unidad": "infanteria", "destino": "casilla_madera"}',
    'No hay Trigo ni Oro, pero hay Madera. Recluta Infantería y muévela.',
    5
);

-- Regla 6: Árbol bloqueando recurso propio → talarlo (PRIORIDAD 6)
INSERT INTO HF_tutorial_reglas (
    nombre, condicion_id, condicion_params,
    accion_id, accion_parametros, instruccion_texto, prioridad
) VALUES (
    'Árbol bloqueando recurso → talarlo',
    (SELECT id FROM HF_tutorial_condiciones WHERE codigo = 'arbol_bloqueando_recurso_propio'),
    '{"requiere_unidad_sin_mover": true}',
    (SELECT id FROM HF_tutorial_acciones WHERE codigo = 'mover_unidad'),
    '{"accion": "talar_arbol"}',
    'Hay un árbol bloqueando un recurso propio. Mueve una unidad para talarlo.',
    6
);

-- Regla 7: Frente que defender → reclutar infantería (PRIORIDAD 7)
INSERT INTO HF_tutorial_reglas (
    nombre, condicion_id, condicion_params,
    accion_id, accion_parametros, instruccion_texto, prioridad
) VALUES (
    'Frente que defender → reclutar infantería',
    (SELECT id FROM HF_tutorial_condiciones WHERE codigo = 'frente_que_defender_y_unidad_sin_mover'),
    '{"requiere_unidad_sin_mover": true}',
    (SELECT id FROM HF_tutorial_acciones WHERE codigo = 'reclutar_unidad'),
    '{"tipo_unidad": "infanteria", "estrategia": "defensa"}',
    'Hay un frente que defender. Recluta Infantería para defender.',
    7
);

-- Regla 8: No hay nada que hacer → finalizar turno (PRIORIDAD 8)
INSERT INTO HF_tutorial_reglas (
    nombre, condicion_id, condicion_params,
    accion_id, accion_parametros, instruccion_texto, prioridad
) VALUES (
    'Sin acciones → finalizar turno',
    (SELECT id FROM HF_tutorial_condiciones WHERE codigo = 'sin_unidad_ni_edificio_por_mover'),
    '{}',
    (SELECT id FROM HF_tutorial_acciones WHERE codigo = 'mover_unidad'),
    '{"accion": "finalizar_turno"}',
    'No tienes acciones disponibles. Finaliza el turno.',
    8
);

-- Regla 9: Puede intercambiar recursos con ventaja → banca (PRIORIDAD 9)
INSERT INTO HF_tutorial_reglas (
    nombre, condicion_id, condicion_params,
    accion_id, accion_parametros, instruccion_texto, prioridad
) VALUES (
    'Ventaja en intercambio → usar banca',
    (SELECT id FROM HF_tutorial_condiciones WHERE codigo = 'puede_intercambiar_recursos_con_ventaja'),
    '{"requiere_ventaja_clara": true}',
    (SELECT id FROM HF_tutorial_acciones WHERE codigo = 'intercambiar_banca'),
    '{"objetivo": "construir_o_reclutar"}',
    'Puedes intercambiar recursos en la Banca con ventaja. Úsalo para construir o reclutar.',
    9
);

-- Regla 10: Unidad veterana puede evolucionar (PRIORIDAD 10)
INSERT INTO HF_tutorial_reglas (
    nombre, condicion_id, condicion_params,
    accion_id, accion_parametros, instruccion_texto, prioridad
) VALUES (
    'Unidad veterana → evolucionar',
    (SELECT id FROM HF_tutorial_condiciones WHERE codigo = 'unidad_veterana_puede_evolucionar'),
    '{}',
    (SELECT id FROM HF_tutorial_acciones WHERE codigo = 'evolucionar_unidad'),
    '{"accion": "evolucionar"}',
    'Tienes una unidad veterana lista para evolucionar.',
    10
);

-- ============================================
-- VISTA: Reglas activas ordenadas por prioridad
-- ============================================
CREATE OR REPLACE VIEW v_hf_reglas_activas AS
SELECT *
FROM HF_tutorial_reglas
WHERE activa = TRUE
ORDER BY prioridad ASC, id ASC;