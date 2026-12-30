-- ============================================
-- FLUJOS DE BANCA/DEUDA (FLW-47/48/49) en las tablas hf_tutorial_*
-- Espejo en Supabase del bundle js/tutorial_flows.json: el cliente lee el
-- bundle embebido, estas filas mantienen el catálogo sincronizado.
-- Idempotente. Ejecutar en Supabase -> SQL Editor (proyecto Iberion).
-- ============================================

INSERT INTO hf_tutorial_condiciones (codigo, nombre_legible, descripcion) VALUES
('escasez_madera_sin_produccion', 'Escasez de madera',
 'Ingreso de madera 0 con ingreso de oro positivo y casilla de madera ajena alcanzable'),
('banca_madera_ratio_favorable', 'Banca paga caro la madera',
 'Ratio de banca >=3 oro por madera, stock de madera y capital donde vender'),
('oro_bajo_emprestito_disponible', 'Oro bajo, empréstito disponible',
 'Oro en stock bajo el importe del empréstito, sin deuda activa y con capital')
ON CONFLICT (codigo) DO NOTHING;

INSERT INTO hf_tutorial_flujos (codigo_flujo, dominio, prioridad, solo_ui, mensaje_jugador, activa) VALUES
('FLW-47', 'banca', 0, TRUE,
 'Crisis: produces 💰+{ingreso_oro} y 🪵+0, la banca ni cotiza tu madera. Lo escaso se vende caro: toma la casilla 🪵 marcada.', TRUE),
('FLW-48', 'banca', 0, TRUE,
 'La madera escasa se vende cara: 1🪵→{ratio_madera}💰. Toca tu capital → 🏦 Banca y vende {vende_madera}🪵 por {recibe_oro}💰.', TRUE),
('FLW-49', 'banca', 26, TRUE,
 'Oro bajo ({oro_stock}💰). En la banca de tu capital, el empréstito da +{prestamo_importe}💰 ahora y cuesta {prestamo_coste_turno}/turno durante {prestamo_turnos} turnos: deuda para crecer, no dinero gratis.', TRUE)
ON CONFLICT (codigo_flujo) DO UPDATE
  SET dominio = EXCLUDED.dominio, prioridad = EXCLUDED.prioridad,
      mensaje_jugador = EXCLUDED.mensaje_jugador, activa = TRUE;

INSERT INTO hf_tutorial_flujo_condiciones (flujo_id, condicion_id, esperado)
SELECT f.id, c.id, TRUE
FROM (VALUES ('FLW-47','escasez_madera_sin_produccion'),
             ('FLW-48','banca_madera_ratio_favorable'),
             ('FLW-49','oro_bajo_emprestito_disponible')) AS v(flujo, condicion)
JOIN hf_tutorial_flujos f ON f.codigo_flujo = v.flujo
JOIN hf_tutorial_condiciones c ON c.codigo = v.condicion
ON CONFLICT (flujo_id, condicion_id) DO UPDATE SET esperado = TRUE;

INSERT INTO hf_tutorial_flujo_acciones (flujo_id, orden, accion_id, accion_parametros)
SELECT f.id, v.orden, a.id, v.params::jsonb
FROM (VALUES
  ('FLW-47', 1, 'ocultar_burbuja', '{}'),
  ('FLW-47', 2, 'limpiar_resaltados', '{}'),
  ('FLW-47', 3, 'resaltar_casilla', '{"casilla_ids":"AUTO_MADERA"}'),
  ('FLW-47', 4, 'crear_burbuja', '{"texto_key":"tutorial.flw47","casilla_id":"AUTO_MADERA"}'),
  ('FLW-48', 1, 'ocultar_burbuja', '{}'),
  ('FLW-48', 2, 'limpiar_resaltados', '{}'),
  ('FLW-48', 3, 'resaltar_casilla', '{"casilla_ids":"AUTO_CAPITAL"}'),
  ('FLW-48', 4, 'crear_burbuja', '{"texto_key":"tutorial.flw48","casilla_id":"AUTO_CAPITAL"}'),
  ('FLW-49', 1, 'ocultar_burbuja', '{}'),
  ('FLW-49', 2, 'limpiar_resaltados', '{}'),
  ('FLW-49', 3, 'resaltar_casilla', '{"casilla_ids":"AUTO_CAPITAL"}'),
  ('FLW-49', 4, 'crear_burbuja', '{"texto_key":"tutorial.flw49","casilla_id":"AUTO_CAPITAL"}')
) AS v(flujo, orden, accion, params)
JOIN hf_tutorial_flujos f ON f.codigo_flujo = v.flujo
JOIN hf_tutorial_acciones a ON a.codigo = v.accion
ON CONFLICT (flujo_id, orden) DO UPDATE
  SET accion_id = EXCLUDED.accion_id, accion_parametros = EXCLUDED.accion_parametros;
