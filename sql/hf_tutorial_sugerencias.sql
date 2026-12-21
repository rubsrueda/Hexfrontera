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
-- ============================================
CREATE TABLE IF NOT EXISTS HF_tutorial_acciones (
    codigo VARCHAR(50) PRIMARY KEY,
    tipo VARCHAR(20) NOT NULL CHECK (tipo IN ('ui', 'mutacion')),
    nombre_legible VARCHAR(100) NOT NULL,
    descripcion TEXT,
    parametros_requeridos JSONB DEFAULT '{}',
    activa BOOLEAN DEFAULT TRUE
);

-- ---------------------------------------------------------
-- HF_tutorial_condiciones: Las 37 funciones/condiciones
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
-- HF_tutorial_flujos: Los 32 flujos (reglas)
-- Cada flujo tiene: condiciones (lista), acciones[] (lista ordenada)
-- ============================================
CREATE TABLE IF NOT EXISTS HF_tutorial_flujos (
    id SERIAL PRIMARY KEY,
    codigo_flujo VARCHAR(50) NOT NULL UNIQUE,
    dominio VARCHAR(50) NOT NULL,
    prioridad INTEGER NOT NULL,
    solo_ui BOOLEAN DEFAULT TRUE,
    mensaje_jugador TEXT,
    activa BOOLEAN DEFAULT TRUE,
    fecha_creacion TIMESTAMP DEFAULT NOW()
);

-- ---------------------------------------------------------
-- HF_tutorial_flujo_condiciones: Condiciones de un flujo (muchos a muchos)
-- ============================================
CREATE TABLE IF NOT EXISTS HF_tutorial_flujo_condiciones (
    flujo_id INTEGER REFERENCES HF_tutorial_flujos(id) ON DELETE CASCADE,
    condicion_id INTEGER REFERENCES HF_tutorial_condiciones(id) ON DELETE CASCADE,
    esperado BOOLEAN NOT NULL DEFAULT true,
    PRIMARY KEY (flujo_id, condicion_id)
);

-- ---------------------------------------------------------
-- HF_tutorial_flujo_acciones: Acciones de un flujo (ordenadas)
-- ============================================
CREATE TABLE IF NOT EXISTS HF_tutorial_flujo_acciones (
    flujo_id INTEGER REFERENCES HF_tutorial_flujos(id) ON DELETE CASCADE,
    orden INTEGER NOT NULL,
    accion_id INTEGER REFERENCES HF_tutorial_acciones(id) ON DELETE CASCADE,
    accion_parametros JSONB DEFAULT '{}',
    PRIMARY KEY (flujo_id, orden)
);

-- ---------------------------------------------------------
-- HF_tutorial_player_estado: Estado del jugador en MEMORIA
-- NO es tabla persistente, se mantiene en memoria durante la partida
-- (esta tabla solo existe para referencia de estructura, se usa en memoria)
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
    flujo_id INTEGER REFERENCES HF_tutorial_flujos(id),
    sugerencia_mostrada BOOLEAN DEFAULT FALSE,
    texto_mostrado TEXT,
    
    fecha TIMESTAMP DEFAULT NOW()
);

-- ---------------------------------------------------------
-- ÍNDICES
-- ---------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_hf_flujos_activa_prioridad 
    ON HF_tutorial_flujos(activa, prioridad);
CREATE INDEX IF NOT EXISTS idx_hf_estado_jugador 
    ON HF_tutorial_player_estado(jugador_id);
CREATE INDEX IF NOT EXISTS idx_hf_evento_log_jugador 
    ON HF_tutorial_evento_log(jugador_id, fecha);

-- ============================================
-- DATOS: Las 7 dominios del juego
-- ============================================
INSERT INTO HF_tutorial_dominios (codigo, nombre_legible, alcance, descripcion) VALUES
('movimiento', 'Movimiento y exploración', 'tablero', 'Selección, ruta, bloqueo, niebla, peligro'),
('construccion', 'Construcción', 'tablero', 'Bastión, ciudad, camino, elegibilidad de casilla'),
('reclutamiento', 'Reclutamiento', 'tablero', 'Infantería, arquero, ingeniero, cupo y spawn'),
('combate', 'Combate', 'tablero', 'Contacto enemigo, frente'),
('banca', 'Banca', 'economia', 'Déficit, excedente e intercambios en provincia'),
('puertos', 'Envío entre puertos', 'economia', 'Puerto origen/destino, excedente y ruta marítima'),
('veterania', 'Veteranía', 'turno', 'Evolución de tier')
ON CONFLICT (codigo) DO NOTHING;

-- ============================================
-- DATOS: Las 8 acciones del juego (solo UI en tutorial)
-- ============================================
INSERT INTO HF_tutorial_acciones (codigo, tipo, nombre_legible, descripcion, icono, activa) VALUES
('crear_burbuja', 'ui', 'Mostrar burbuja', 'Muestra el mensaje de sugerencia', '💬', TRUE),
('resaltar_casilla', 'ui', 'Resaltar casilla', 'Resalta una o varias casillas', '🔲', TRUE),
('mostrar_animacion', 'ui', 'Mostrar animación', 'Anima la relación origen → destino', '➡️', TRUE),
('ocultar_burbuja', 'ui', 'Ocultar burbuja', 'Cierra burbujas previas cuando cambia el estado', '❌', TRUE),
('limpiar_resaltados', 'ui', 'Limpiar resaltados', 'Limpia resaltados anteriores antes de pintar los nuevos', '🧹', TRUE),
('crear_ciudad', 'mutacion', 'Crear ciudad', 'Crea una ciudad por evento/script', '🏙️', FALSE),
('crear_unidad', 'mutacion', 'Crear unidad', 'Genera una unidad (ej. espía o refuerzo)', '👥', FALSE),
('crear_barco', 'mutacion', 'Crear barco', 'Genera unidad naval en puerto', '🚢', FALSE)
ON CONFLICT (codigo) DO NOTHING;

-- ============================================
-- DATOS: Las 37 condiciones (SUJETO)
-- Cada condición es una pregunta sí/no sobre el estado actual
-- ============================================
INSERT INTO HF_tutorial_condiciones (codigo, nombre_legible, descripcion) VALUES
('unidad_seleccionada_y_puede_mover', 'Unidad seleccionada con movimiento', 'Unidad propia seleccionada con movimiento y al menos un destino legal'),
('siguiente_unidad_libre', 'Unidad libre', 'Queda alguna unidad propia sin mover en el turno'),
('movimiento_a_casilla', 'Movimiento a casilla', 'El destino elegido es alcanzable en el turno actual'),
('unidad_bloqueando_frente', 'Unidad bloqueando frente', 'Unidad propia bloquea el paso o recurso de otra'),
('casilla_en_niebla', 'Casilla en niebla', 'Hay casillas cercanas aún bajo niebla'),
('unidad_en_zona_peligro', 'Unidad en zona de peligro', 'Unidad expuesta a ataque rival en el siguiente turno'),
('casilla_trigo_libre', 'Casilla de trigo libre', 'Existe casilla de trigo sin conquistar alcanzable'),
('casilla_oro_libre', 'Casilla de oro libre', 'Existe casilla de oro sin conquistar alcanzable'),
('casilla_madera_libre', 'Casilla de madera libre', 'Existe casilla de madera sin conquistar alcanzable'),
('casilla_arbol_libre', 'Casilla de árbol libre', 'Existe casilla con árbol aprovechable o despejable'),
('arbol_bloqueando_recurso_propio', 'Árbol bloqueando recurso propio', 'Un árbol bloquea producción o acceso a recurso propio'),
('recursos_suficientes_para_bastion', 'Recursos para bastión', 'Recursos reales suficientes para bastión'),
('recursos_suficientes_para_ciudad', 'Recursos para ciudad', 'Recursos reales suficientes para ciudad'),
('recursos_suficientes_para_camino', 'Recursos para camino', 'Recursos reales suficientes para camino'),
('casilla_elegible_ciudad', 'Casilla elegible para ciudad', 'Existe casilla válida para fundar ciudad'),
('casilla_elegible_camino', 'Casilla elegible para camino', 'Existe casilla válida para conectar con camino'),
('recurso_propio_aislado_sin_camino', 'Recurso propio aislado sin camino', 'Recurso propio sin conexión vial'),
('casilla_adyacente_a_frontera_propia', 'Casilla adyacente a frontera propia', 'Casilla lindante con frontera propia disponible para ampliar'),
('recursos_suficientes_para_infanteria', 'Recursos para infantería', 'Recursos reales suficientes para infantería'),
('recursos_suficientes_para_arquero', 'Recursos para arquero', 'Recursos reales suficientes para arquero'),
('casilla_disponible_crear_unidad', 'Casilla disponible para reclutar', 'Casilla válida a distancia de edificio para reclutar'),
('recurso_principal_cubierto_recluta', 'Recurso principal cubierto para reclutar', 'El recurso base del tipo de unidad está cubierto'),
('deficit_trigo_en_provincia', 'Déficit de trigo en provincia', 'Falta trigo en la provincia respecto al umbral'),
('deficit_oro_en_provincia', 'Déficit de oro en provincia', 'Falta oro en la provincia respecto al umbral'),
('deficit_madera_en_provincia', 'Déficit de madera en provincia', 'Falta madera en la provincia respecto al umbral'),
('puerto_existente', 'Puerto existente', 'Existe al menos un puerto propio en el mapa'),
('barco_enemigo_visible_en_agua', 'Barco enemigo visible en agua', 'Unidad naval rival detectada en radio marítimo'),
('costa_sin_cobertura_naval', 'Costa sin cobertura naval', 'Tramo costero propio sin barco patrullando'),
('contacto_enemigo', 'Contacto con enemigo', 'Frontera o unidad propia en contacto con el rival'),
('enemigo_en_rango_ataque', 'Enemigo en rango de ataque', 'Hay objetivo enemigo alcanzable por unidad seleccionada'),
('hp_objetivo_menor_o_igual_dano', 'HP enemigo menor o igual daño', 'El golpe estimado basta para eliminar al objetivo'),
('unidad_aliada_adyacente_objetivo', 'Unidad aliada adyacente objetivo', 'Hay unidad aliada tocando al objetivo para apoyo'),
('objetivo_enemigo_asedio_o_rango', 'Objetivo enemigo asedio o rango', 'El objetivo rival es unidad de asedio o distancia'),
('unidad_propia_con_bono_terreno', 'Unidad propia con bono terreno', 'La casilla actual otorga bonificador defensivo u ofensivo'),
('unidad_rival_en_casilla_recurso', 'Unidad rival en casilla recurso', 'Unidad enemiga ocupando casilla de recurso explotable'),
('unidad_defensora_en_casilla_clave', 'Unidad defensora en casilla clave', 'Unidad propia defendiendo casilla estratégica o frontera'),
('unidad_veterana_puede_evolucionar', 'Unidad veterana puede evolucionar', 'Unidad propia alcanzó el umbral de ascenso')
ON CONFLICT (codigo) DO NOTHING;

-- ============================================
-- DATOS: Los 32 flujos (FLW-01 a FLW-99)
-- Cada flujo tiene: condiciones (lista), acciones[] (lista ordenada)
-- ============================================



-- FLW-01: veterania - unidad veterana puede evolucionar
INSERT INTO HF_tutorial_flujos (codigo_flujo, dominio, prioridad, solo_ui, mensaje_jugador, activa) VALUES
('FLW-01', 'veterania', 1, TRUE, 'Una unidad alcanzó el umbral para evolucionar', TRUE);

-- FLW-02: combate - ataque letal
INSERT INTO HF_tutorial_flujos (codigo_flujo, dominio, prioridad, solo_ui, mensaje_jugador, activa) VALUES
('FLW-02', 'combate', 10, TRUE, 'Golpe letal disponible: elimina la unidad rival', TRUE);

-- FLW-03: combate - objetivo prioritario asedio/rango
INSERT INTO HF_tutorial_flujos (codigo_flujo, dominio, prioridad, solo_ui, mensaje_jugador, activa) VALUES
('FLW-03', 'combate', 12, TRUE, 'Objetivo prioritario (asedio o rango) a tiro', TRUE);

-- FLW-04: combate - enemigo en casilla de recurso
INSERT INTO HF_tutorial_flujos (codigo_flujo, dominio, prioridad, solo_ui, mensaje_jugador, activa) VALUES
('FLW-04', 'combate', 15, TRUE, 'Enemigo ocupando un recurso: recupéralo', TRUE);

-- FLW-05: combate - apoyo aliado adyacente
INSERT INTO HF_tutorial_flujos (codigo_flujo, dominio, prioridad, solo_ui, mensaje_jugador, activa) VALUES
('FLW-05', 'combate', 18, TRUE, 'Tienes apoyo aliado adyacente para presionar', TRUE);

-- FLW-06: combate - bono de terreno
INSERT INTO HF_tutorial_flujos (codigo_flujo, dominio, prioridad, solo_ui, mensaje_jugador, activa) VALUES
('FLW-06', 'combate', 20, TRUE, 'Aprovecha el bono de terreno para atacar o aguantar', TRUE);

-- FLW-07: combate - ataque sin dados
INSERT INTO HF_tutorial_flujos (codigo_flujo, dominio, prioridad, solo_ui, mensaje_jugador, activa) VALUES
('FLW-07', 'combate', 22, TRUE, 'Enemigo en rango de ataque (evalúa intercambio)', TRUE);

-- FLW-08: combate - sitiar ciudad enemiga
INSERT INTO HF_tutorial_flujos (codigo_flujo, dominio, prioridad, solo_ui, mensaje_jugador, activa) VALUES
('FLW-08', 'combate', 25, TRUE, 'Defiende esa casilla clave bajo amenaza', TRUE);

-- FLW-09: combate - enemigo en casilla de recurso
INSERT INTO HF_tutorial_flujos (codigo_flujo, dominio, prioridad, solo_ui, mensaje_jugador, activa) VALUES
('FLW-09', 'combate', 28, TRUE, 'Selecciona una unidad libre para disputar el recurso ocupado', TRUE);

-- FLW-10: movimiento - apartar unidad bloqueadora
INSERT INTO HF_tutorial_flujos (codigo_flujo, dominio, prioridad, solo_ui, mensaje_jugador, activa) VALUES
('FLW-10', 'movimiento', 40, TRUE, 'Aparta la unidad que bloquea el frente o paso', TRUE);

-- FLW-11: movimiento - unidad en zona de peligro
INSERT INTO HF_tutorial_flujos (codigo_flujo, dominio, prioridad, solo_ui, mensaje_jugador, activa) VALUES
('FLW-11', 'movimiento', 42, TRUE, 'Unidad en zona de peligro: reubícala o cúbrela', TRUE);

-- FLW-12: movimiento - ocupar trigo libre
INSERT INTO HF_tutorial_flujos (codigo_flujo, dominio, prioridad, solo_ui, mensaje_jugador, activa) VALUES
('FLW-12', 'movimiento', 45, TRUE, 'Toma la casilla de trigo libre', TRUE);

-- FLW-13: movimiento - ocupar oro libre
INSERT INTO HF_tutorial_flujos (codigo_flujo, dominio, prioridad, solo_ui, mensaje_jugador, activa) VALUES
('FLW-13', 'movimiento', 46, TRUE, 'Toma la casilla de oro libre', TRUE);

-- FLW-14: movimiento - ocupar madera libre
INSERT INTO HF_tutorial_flujos (codigo_flujo, dominio, prioridad, solo_ui, mensaje_jugador, activa) VALUES
('FLW-14', 'movimiento', 47, TRUE, 'Toma la casilla de madera libre', TRUE);

-- FLW-15: movimiento - despejar árbol bloqueando recurso
INSERT INTO HF_tutorial_flujos (codigo_flujo, dominio, prioridad, solo_ui, mensaje_jugador, activa) VALUES
('FLW-15', 'movimiento', 50, TRUE, 'Despeja el árbol que bloquea tu recurso propio', TRUE);

-- FLW-16: movimiento - aprovechar casilla de árbol libre
INSERT INTO HF_tutorial_flujos (codigo_flujo, dominio, prioridad, solo_ui, mensaje_jugador, activa) VALUES
('FLW-16', 'movimiento', 52, TRUE, 'Aprovecha o despeja la casilla de árbol libre', TRUE);

-- FLW-17: movimiento - explorar niebla cercana
INSERT INTO HF_tutorial_flujos (codigo_flujo, dominio, prioridad, solo_ui, mensaje_jugador, activa) VALUES
('FLW-17', 'movimiento', 55, TRUE, 'Explora la niebla cercana', TRUE);

-- FLW-18: movimiento - unidad libre sin mover
INSERT INTO HF_tutorial_flujos (codigo_flujo, dominio, prioridad, solo_ui, mensaje_jugador, activa) VALUES
('FLW-18', 'movimiento', 58, TRUE, 'Tienes una unidad libre sin mover en este turno', TRUE);

-- FLW-19: construccion - reclutar infantería para reforzar frente
INSERT INTO HF_tutorial_flujos (codigo_flujo, dominio, prioridad, solo_ui, mensaje_jugador, activa) VALUES
('FLW-19', 'construccion', 70, TRUE, 'Recluta infantería para reforzar el frente', TRUE);

-- FLW-20: construccion - construir bastión para frontera
INSERT INTO HF_tutorial_flujos (codigo_flujo, dominio, prioridad, solo_ui, mensaje_jugador, activa) VALUES
('FLW-20', 'construccion', 72, TRUE, 'Puedes levantar bastión para asegurar frontera', TRUE);

-- FLW-21: construccion - construir camino para conectar recurso aislado
INSERT INTO HF_tutorial_flujos (codigo_flujo, dominio, prioridad, solo_ui, mensaje_jugador, activa) VALUES
('FLW-21', 'construccion', 75, TRUE, 'Construye camino para conectar recurso propio aislado', TRUE);

-- FLW-22: construccion - ampliar red de caminos
INSERT INTO HF_tutorial_flujos (codigo_flujo, dominio, prioridad, solo_ui, mensaje_jugador, activa) VALUES
('FLW-22', 'construccion', 78, TRUE, 'Amplía tu red de caminos en casilla elegible', TRUE);

-- FLW-23: reclutamiento - reclutar infantería para reforzar frente
INSERT INTO HF_tutorial_flujos (codigo_flujo, dominio, prioridad, solo_ui, mensaje_jugador, activa) VALUES
('FLW-23', 'reclutamiento', 90, TRUE, 'Recluta infantería para reforzar el frente', TRUE);

-- FLW-24: reclutamiento - reclutar arquero para apoyar contacto
INSERT INTO HF_tutorial_flujos (codigo_flujo, dominio, prioridad, solo_ui, mensaje_jugador, activa) VALUES
('FLW-24', 'reclutamiento', 92, TRUE, 'Recluta arquero para apoyar el contacto enemigo', TRUE);

-- FLW-25: reclutamiento - reclutar infantería para expandir
INSERT INTO HF_tutorial_flujos (codigo_flujo, dominio, prioridad, solo_ui, mensaje_jugador, activa) VALUES
('FLW-25', 'reclutamiento', 95, TRUE, 'Recluta infantería para expandir o tomar recursos', TRUE);

-- FLW-26: reclutamiento - reclutar arquero en casilla de spawn
INSERT INTO HF_tutorial_flujos (codigo_flujo, dominio, prioridad, solo_ui, mensaje_jugador, activa) VALUES
('FLW-26', 'reclutamiento', 98, TRUE, 'Recluta arquero disponible en casilla de spawn', TRUE);

-- FLW-27: banca - déficit de trigo
INSERT INTO HF_tutorial_flujos (codigo_flujo, dominio, prioridad, solo_ui, mensaje_jugador, activa) VALUES
('FLW-27', 'banca', 110, TRUE, 'Déficit de trigo: revisa intercambio en banca', TRUE);

-- FLW-28: banca - déficit de oro
INSERT INTO HF_tutorial_flujos (codigo_flujo, dominio, prioridad, solo_ui, mensaje_jugador, activa) VALUES
('FLW-28', 'banca', 112, TRUE, 'Déficit de oro: revisa intercambio en banca', TRUE);

-- FLW-29: banca - déficit de madera
INSERT INTO HF_tutorial_flujos (codigo_flujo, dominio, prioridad, solo_ui, mensaje_jugador, activa) VALUES
('FLW-29', 'banca', 114, TRUE, 'Déficit de madera: revisa intercambio en banca', TRUE);

-- FLW-30: puertos - barco enemigo visible
INSERT INTO HF_tutorial_flujos (codigo_flujo, dominio, prioridad, solo_ui, mensaje_jugador, activa) VALUES
('FLW-30', 'puertos', 130, TRUE, 'Barco enemigo visible cerca de tus aguas', TRUE);

-- FLW-31: puertos - costa sin cobertura naval
INSERT INTO HF_tutorial_flujos (codigo_flujo, dominio, prioridad, solo_ui, mensaje_jugador, activa) VALUES
('FLW-31', 'puertos', 132, TRUE, 'Costa propia sin cobertura naval', TRUE);

-- FLW-99: combate - sin acciones útiles pendientes
INSERT INTO HF_tutorial_flujos (codigo_flujo, dominio, prioridad, solo_ui, mensaje_jugador, activa) VALUES
('FLW-99', 'combate', 999, TRUE, 'Sin acciones útiles pendientes: finaliza turno', TRUE);

-- ============================================
-- VISTA: Reglas activas ordenadas por prioridad
-- ============================================
CREATE OR REPLACE VIEW v_hf_flujos_activas AS
SELECT *
FROM HF_tutorial_flujos
WHERE activa = TRUE
ORDER BY prioridad ASC, id ASC;