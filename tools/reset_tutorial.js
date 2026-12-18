/**
 * reset_tutorial.js
 * Ejecutar en la consola del navegador (DevTools > Console) para forzar que
 * el próximo arranque muestre el tutorial de primer contacto desde cero.
 *
 * Uso:
 *   Copiar y pegar todo este bloque en la consola del navegador, o cargar
 *   el archivo como script en la página.
 *
 * Qué hace:
 *   - Elimina firstContactDone, session_first_contact
 *   - Elimina savegame_active y session_in_game (evita reanudar partidas viejas)
 *   - Recarga la página automáticamente
 */
(() => {
  const keys = [
    'firstContactDone',
    'session_first_contact',
    'savegame_active',
    'session_in_game'
  ];
  let cleared = 0;
  for (const k of keys) {
    try {
      if (localStorage.getItem(k) !== null) {
        localStorage.removeItem(k);
        cleared++;
        console.log('[reset_tutorial] eliminado:', k);
      }
    } catch (e) {
      console.warn('[reset_tutorial] no se pudo eliminar', k, e);
    }
  }
  console.log(`[reset_tutorial] ${cleared} clave(s) eliminada(s). Recargando…`);
  location.reload();
})();
