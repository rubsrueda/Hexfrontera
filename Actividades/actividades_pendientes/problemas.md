# Problemas (fase 3.2) — estado y siguientes pasos

## Hecho
- Problemas base medidos por la IA (`tools/problems-generate.mjs`): genera
  posiciones IA contra IA, las mide con solucionadores (IA interna débil +
  agente de cierre con ruido y fase de banca) y descarta trivial/imposible.
- Sin botón ni pantalla aparte: los problemas son un tipo más del pool del
  reto diario (ciclo problema / clásica / problema, determinista por fecha).
- Marcar una posición como problema desde el menú de partida: el sistema
  sugiere objetivos según el estado (deuda, ciudad/capital alcanzable,
  amenaza, ganar), el jugador elige tipo y ajusta límite y título; la IA
  mide al guardar y solo entra al pool si está en banda. Sin servidor:
  candidato local + enlace compartible. Biblioteca persistente preparada en
  `supabase/hf_problems.sql` (solo `hf_*` con RLS), aún sin aplicar.

## Siguiente paso: reto mensual de crear (diseño, sin implementar)
- Una vez al mes (o cada 15 días), el reto diario no es jugar: es crear un
  mapa-problema (marcar una posición o crearla en el editor).
- Los creados ese día pasan el filtro IA (trivial/imposible fuera) y los
  jugadores descartan los que no sirven (votos en `hf_problems.votes_down`).
- Los que quedan entran al pool del reto diario para siempre.
- Requiere: aplicar `hf_problems.sql`, publicar candidatos a la biblioteca
  y leer el pool desde ella en vez de solo local/base.
- Después: editor como problema (posición construida a mano) y problemas
  contra otro humano.
