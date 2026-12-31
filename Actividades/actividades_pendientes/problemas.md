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

## Reto de crear y editor como problema (hecho)
- Los días 1 y 16 de cada mes el reto diario es crear un problema:
  marcar una posición en partida o convertir un mapa del editor
  (botón «♟️ Problema» en la barra del editor, mismo marcado con
  sugerencias y filtro IA). Cuenta como diario: primer problema en
  banda oficial, racha y medalla según dificultad medida
  (difícil 🥇, medio 🥈, fácil 🥉). Trivial/imposible no cuenta ni
  penaliza.
- Publicación preparada: al guardar en banda se intenta publicar en
  `hf_problems` (RPC `fn_hf_publish_problem` cuando exista; si no,
  insert directo); si la tabla no responde, queda en cola local
  (`problem_publish_queue`) y sigue como candidato local/compartible.
- Queda: aplicar `hf_problems.sql` (+ RPC de publicación con auth y
  rate limit), leer el pool desde la biblioteca, votos de descarte
  de jugadores y problemas contra otro humano.
