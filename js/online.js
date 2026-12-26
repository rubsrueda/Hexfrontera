/* Multijugador en red (salas de hasta 4 jugadores).
   Transporte: REST + RPC de Supabase (sql/hf_multiplayer.sql) con sondeo del
   estado, que tolera cambios de app y reconexiones. La partida se juega en el
   tablero local; cada cliente aplica las acciones de la sala. */
(function (G) {
  const HF = G.HF;
  const KEY = 'online_session';
  const SKEY = KEY;
  const SS = (() => { try { return G.sessionStorage || null; } catch (e) { return null; } })();
  const LS = (() => { try { return G.localStorage || null; } catch (e) { return null; } })();
  const MY_ROOMS_KEY = 'hf_online_my_rooms';
  const POLL_MS = 700;
  const HEARTBEAT_MS = 9000;
  const CODE_ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  // Cada asiento tiene un color distinto: el color de la tribu se repite.
  const SEAT_COLORS = ['#3b82f6', '#ef4444', '#22c55e', '#eab308'];

  const getSession = () => {
    if (SS) { try { const v = SS.getItem(SKEY); return v ? JSON.parse(v) : null; } catch (e) { return null; } }
    return HF.store.get(SKEY, null);
  };
  const setSession = s => {
    if (SS) { try { s ? SS.setItem(SKEY, JSON.stringify(s)) : SS.removeItem(SKEY); } catch (e) { } }
    else { s ? HF.store.set(SKEY, s) : HF.store.del(SKEY); }
  };
  // Identidad por pestaña: dos pestañas normales comparten el perfil de
  // localStorage, pero deben ser jugadores distintos en la sala.
  let myId = null;
  function pid() {
    if (myId) return myId;
    try { myId = SS && SS.getItem('hf_online_pid'); } catch (e) { myId = null; }
    if (!myId) {
      myId = 'P-' + Math.random().toString(36).slice(2, 7).toUpperCase();
      try { if (SS) SS.setItem('hf_online_pid', myId); } catch (e) { }
    }
    return myId;
  }
  function usePlayerId(value) {
    if (!value) return;
    myId = String(value);
    try { if (SS) SS.setItem('hf_online_pid', myId); } catch (e) { }
  }
  const rpc = (fn, args) => (HF.cloud && HF.cloud.rpc ? HF.cloud.rpc(fn, args) : Promise.resolve({ ok: false, offline: true }));
  const row = data => (Array.isArray(data) ? data[0] : data) || null;

  function makeCode() {
    let c = '';
    for (let i = 0; i < 5; i++) c += CODE_ALPHA[Math.floor(Math.random() * CODE_ALPHA.length)];
    return c;
  }
  function errMsg(r) {
    const d = r && r.data;
    if (d && (d.message || d.error)) {
      lastError = String(d.message || d.error).replace(/^.*?:\s*/, '');
      console.warn('[online]', r.status || '', d);
      if (/Could not find the function/i.test(lastError)) {
        lastError = /close_waiting_room/i.test(lastError)
          ? 'El servidor todavía no permite cerrar salas en espera; falta actualizar sus funciones.'
          : /(?:turns_version|host_action_time|skip_expired_turn|claim_host_v2)/i.test(lastError)
          ? 'Falta la actualización de turnos: ejecuta sql/hf_turns_v4.sql en Supabase'
          : /(?:quick_match_v2|list_public_rooms_v2|join_public_room_v2)/i.test(lastError)
            ? 'Falta la actualización de emparejamiento: ejecuta sql/hf_matchmaking_v2.sql en Supabase'
            : 'Faltan las funciones en Supabase: ejecuta sql/hf_multiplayer.sql en el proyecto configurado';
      } else if (/schema cache/i.test(lastError)) {
        lastError = 'PostgREST no ve las funciones: ejecuta el SQL y recarga el esquema (notify pgrst)';
      }
      return lastError;
    }
    if (r && r.blocked) {
      lastError = 'Servicios en línea desactivados para este dominio. Abre federati.org o una dirección local de prueba.';
    } else if (r && r.offline) {
      if (r.networkError === 'navigator.onLine=false') lastError = 'El navegador indica que no hay conexión de red.';
      else if (r.timeout) lastError = 'Supabase tardó demasiado en responder. Revisa la conexión y vuelve a intentar.';
      else lastError = 'No se pudo contactar con Supabase (posible bloqueo de red/CORS o endpoint no disponible).';
    } else if (r && (r.status === 401 || r.status === 403)) {
      lastError = 'Supabase rechazó la clave pública o los permisos de la sala.';
    } else {
      lastError = 'No se pudo completar (HTTP ' + ((r && r.status) || '?') + ')';
    }
    console.warn('[online]', r);
    return lastError;
  }
  function myTribe() {
    const t = HF.loadTribe ? HF.loadTribe() : {};
    return { name: t.name || 'Jugador', crest: t.crest || 'c01', color: t.color || '#3b82f6' };
  }

  let timer = 0, beat = 0, lastRoom = null, listeners = [], lastError = '';
  const pendingV5Actions = new Set();
  const isV5 = room => Number(room && room.setup_json && room.setup_json.turns_version) === 5;
  async function requireV5Server() {
    const version = await rpc('fn_hf_turns_version', {});
    if (!version.ok) return { ok: false, msg: errMsg(version) };
    if (Number(version.data) !== 5) return { ok: false, msg: 'El servidor aún no tiene activada la actualización multijugador v5.' };
    return { ok: true };
  }

  function rememberRoom(room, ownerId) {
    if (!room || !room.room_code) return;
    if (!LS) {
      console.warn('[online] localStorage no disponible: no se podrá conservar Mis salas');
      return;
    }
    try {
      const rooms = storedRooms();
      const code = room.room_code;
      const playerId = ownerId || pid();
      const next = rooms.filter(x => !(x.code === code && x.player_id === playerId));
      next.unshift({
        code,
        player_id: playerId,
        status: room.status || 'WAITING',
        updated: room.updated_at || new Date().toISOString(),
        turn: Number(room.current_turn || 1),
        public: !!room.is_public
      });
      LS.setItem(MY_ROOMS_KEY, JSON.stringify(next.slice(0, 40)));
    } catch (e) { console.warn('[online] no se pudo guardar Mis salas', e); }
  }
  function storedRooms() {
    if (!LS) return [];
    try {
      const data = JSON.parse(LS.getItem(MY_ROOMS_KEY) || '[]');
      if (Array.isArray(data)) return data;
      const migrated = [];
      Object.keys(data || {}).forEach(key => {
        const owner = key.endsWith(':rooms') ? key.slice(0, -6) : '';
        (Array.isArray(data[key]) ? data[key] : []).forEach(item => {
          migrated.push(Object.assign({ player_id: owner }, item));
        });
      });
      return migrated;
    } catch (e) { return []; }
  }

  function isMyOpenRoom(room, playerId) {
    return !!room && (room.status === 'WAITING' || room.status === 'ACTIVE') &&
      Array.isArray(room.players_data) &&
      room.players_data.some(p => p.player_id === playerId && !p.is_bot);
  }

  const api = {
    session: getSession,
    code: () => (getSession() || {}).room_code || '',
    playerId: pid,
    seat: () => {
      const s = getSession(), r = lastRoom;
      if (!r || !s) return -1;
      const p = (r.players_data || []).find(x => x.player_id === pid());
      return p ? p.seat : -1;
    },
    room: () => lastRoom,
    lastError: () => lastError,
    onChange(fn) { listeners.push(fn); return () => { listeners = listeners.filter(f => f !== fn); }; },

    async create(opts) {
      opts = opts || {};
      const compatible = await requireV5Server();
      if (!compatible.ok) return compatible;
      const t = myTribe();
      const setup = Object.assign({}, opts.setup || {
        mode: 'skirmish', seed: (Math.random() * 1e9) | 0, size: 'medium',
        n: opts.max || 4, biome: 'plains', fog: 'FULL', difficulty: 'normal', goal: { type: 'conquer' }
      }, { turns_version: 5 });
      for (let attempt = 0; attempt < 4; attempt++) {
        const code = makeCode();
        const r = await rpc('fn_hf_create_room', {
          p_room: code, p_player: pid(), p_name: t.name, p_crest: t.crest, p_color: t.color,
          p_setup: setup, p_max: opts.max || 4
        });
        if (r.ok) {
          const room = row(r.data);
          setSession({ room_code: room.room_code, player_id: pid() });
          lastRoom = room;
          rememberRoom(room);
          return { ok: true, room, existing: room.room_code !== code };
        }
        if (!/ya existe/i.test(errMsg(r))) return { ok: false, msg: errMsg(r) };
      }
      return { ok: false, msg: 'No se pudo crear la sala' };
    },

    async join(code, isPublic) {
      const compatible = await requireV5Server();
      if (!compatible.ok) return compatible;
      const t = myTribe();
      const r = await rpc(isPublic ? 'fn_hf_join_public_room_v2' : 'fn_hf_join_room', {
        p_room: String(code || '').toUpperCase().trim(), p_player: pid(),
        p_name: t.name, p_crest: t.crest, p_color: t.color
      });
      if (!r.ok) return { ok: false, msg: errMsg(r) };
      const room = row(r.data);
      setSession({ room_code: room.room_code, player_id: pid() });
      lastRoom = room;
      rememberRoom(room);
      return { ok: true, room };
    },

    myRooms() {
      return storedRooms().filter(item => item.player_id === pid() &&
        (item.status === 'ACTIVE' || item.status === 'WAITING')).slice(0, 3);
    },

    async refreshMyRooms() {
      const result = [];
      const currentPlayerId = pid();
      let onlineError = '';
      try {
        for (const saved of api.myRooms()) {
          if (!HF.cloud || !HF.cloud.select) { result.push(saved); continue; }
          const r = await HF.cloud.select('hf_online_matches',
            'room_code=eq.' + encodeURIComponent(saved.code) + '&select=*');
          if (r.ok) {
            const room = row(r.data);
            if (isMyOpenRoom(room, currentPlayerId)) {
              rememberRoom(room, saved.player_id);
              result.push(Object.assign({}, room, { _resumePlayerId: saved.player_id }));
            }
          } else {
            result.push(saved);
            onlineError = errMsg(r);
          }
        }
        if (HF.cloud && HF.cloud.rpc) {
          const r = await rpc('fn_hf_list_my_rooms', { p_player: currentPlayerId });
          if (r.ok) {
            let rooms = r.data;
            if (typeof rooms === 'string') {
              try { rooms = JSON.parse(rooms); } catch (e) { rooms = []; }
            }
            if (!Array.isArray(rooms)) rooms = row(rooms) ? [row(rooms)] : [];
            rooms.forEach(room => {
              if (!isMyOpenRoom(room, currentPlayerId)) return;
              rememberRoom(room, currentPlayerId);
              result.unshift(Object.assign({}, room, { _resumePlayerId: currentPlayerId }));
            });
          } else {
            onlineError = errMsg(r);
          }
        } else {
          onlineError = 'Cliente de Supabase no disponible.';
        }
      } catch (e) {
        console.error('[online] consultar Mis salas', e);
        return { rooms: result, error: 'No se pudieron consultar todas las salas.' };
      }
      const unique = [];
      result.forEach(room => {
        const code = room.room_code || room.code;
        const owner = room._resumePlayerId || room.player_id;
        if (!unique.some(x => (x.room_code || x.code) === code && (x._resumePlayerId || x.player_id) === owner)) unique.push(room);
      });
      return { rooms: unique.slice(0, 3), error: onlineError };
    },

    async resume(saved) {
      if (!saved || !saved.code) return { ok: false, msg: 'Sala guardada no válida' };
      const previousId = pid();
      usePlayerId(saved.player_id);
      const result = await api.join(saved.code);
      if (!result.ok) usePlayerId(previousId);
      return result;
    },

    suspend() {
      api.stop();
      setSession(null);
      lastRoom = null;
    },

    async publicRooms() {
      const r = await rpc('fn_hf_list_public_rooms_v2', {});
      if (!r.ok) return { ok: false, msg: errMsg(r), rooms: [] };
      let rooms = r.data;
      if (typeof rooms === 'string') {
        try { rooms = JSON.parse(rooms); } catch (e) { rooms = []; }
      }
      if (!Array.isArray(rooms)) rooms = row(rooms) ? [row(rooms)] : [];
      return { ok: true, rooms: rooms.filter(room => room.status === 'WAITING' &&
        !api.players(room).some(p => p.player_id === pid())) };
    },

    async fillBots() {
      const s = getSession();
      if (!s) return { ok: false, msg: 'Sin sala' };
      const r = await rpc('fn_hf_fill_bots', { p_room: s.room_code, p_player: pid() });
      return r.ok ? { ok: true, room: (lastRoom = row(r.data)) } : { ok: false, msg: errMsg(r) };
    },

    async quickMatch(opts) {
      opts = opts || {};
      const compatible = await requireV5Server();
      if (!compatible.ok) return compatible;
      const t = myTribe();
      const setup = Object.assign({}, opts.setup || {
        mode: 'skirmish', seed: (Math.random() * 1e9) | 0, size: 'medium',
        n: 2, biome: 'plains', fog: 'FULL', difficulty: 'normal', goal: { type: 'conquer' }
      }, { turns_version: 5 });
      setup.is_public = true;
      const code = makeCode();
      const r = await rpc('fn_hf_quick_match_v2', {
        p_room: code, p_player: pid(), p_name: t.name, p_crest: t.crest,
        p_color: t.color, p_setup: setup, p_max: 2
      });
      if (!r.ok) return { ok: false, msg: errMsg(r) };
      const room = row(r.data);
      setSession({ room_code: room.room_code, player_id: pid() });
      lastRoom = room;
      rememberRoom(room);
      return { ok: true, room, existing: room.status === 'WAITING' && room.room_code !== code };
    },

    async closeWaitingRoom() {
      const s = getSession();
      if (!s) return { ok: false, msg: 'Sin sala' };
      const r = await rpc('fn_hf_close_waiting_room', { p_room: s.room_code, p_player: pid() });
      if (!r.ok) return { ok: false, msg: errMsg(r) };
      api.suspend();
      return { ok: true };
    },

    async state() {
      const s = getSession();
      if (!s) return { ok: true, room: null };
      if (!HF.cloud || !HF.cloud.select) return { ok: false, offline: true };
      const r = await HF.cloud.select('hf_online_matches', 'room_code=eq.' + encodeURIComponent(s.room_code) + '&select=*');
      if (!r.ok) return { ok: false, offline: r.offline, msg: errMsg(r) };
      const room = row(r.data);
      if (!room) { setSession(null); return { ok: true, room: null }; }
      lastRoom = room;
      rememberRoom(room);
      return { ok: true, room };
    },

    async start() {
      const s = getSession();
      if (!s) return { ok: false, msg: 'Sin sala' };
      const r = await rpc('fn_hf_start_room', { p_room: s.room_code, p_player: pid() });
      return r.ok ? { ok: true, room: (lastRoom = row(r.data)) } : { ok: false, msg: errMsg(r) };
    },

    async ready() {
      const s = getSession();
      if (!s) return { ok: false, msg: 'Sin sala' };
      const r = await rpc(isV5(lastRoom) ? 'fn_hf_v5_ready' : 'fn_hf_set_player_ready', {
        p_room: s.room_code, p_player: pid()
      });
      return r.ok ? { ok: true, room: (lastRoom = row(r.data)) } : { ok: false, msg: errMsg(r) };
    },

    async submit(action) {
      const s = getSession();
      if (!s) return { ok: false, msg: 'Sin sala' };
      if (isV5(lastRoom)) {
        const r = await rpc('fn_hf_v5_enqueue_action', {
          p_room: s.room_code, p_player: pid(), p_action: action || {}
        });
        if (!r.ok) return { ok: false, msg: errMsg(r) };
        const entry = row(r.data);
        if (!entry || !entry.id) return { ok: false, msg: 'El servidor no identificó la acción enviada' };
        pendingV5Actions.add(entry.id);
        return { ok: true, pending: true };
      }
      const r = await rpc('fn_hf_submit_action', { p_room: s.room_code, p_player: pid(), p_action: action || {} });
      return r.ok ? { ok: true, room: (lastRoom = row(r.data)) } : { ok: false, msg: errMsg(r) };
    },

    async contact() {
      const s = getSession();
      if (!s) return { ok: false };
      const r = isV5(lastRoom)
        ? await rpc('fn_hf_v5_contact', { p_room: s.room_code, p_player: pid() })
        : await rpc('fn_hf_set_phase', { p_room: s.room_code, p_player: pid(), p_phase: 'TURN_BASED' });
      return r.ok ? { ok: true, room: (lastRoom = row(r.data)) } : { ok: false, msg: errMsg(r) };
    },

    async timeout() {
      const s = getSession();
      if (!s) return { ok: false };
      const r = await rpc('fn_hf_timeout', { p_room: s.room_code, p_player: pid() });
      return r.ok ? { ok: true, room: (lastRoom = row(r.data)) } : { ok: false, msg: errMsg(r) };
    },

    async leave() {
      const s = getSession();
      api.stop();
      setSession(null);
      lastRoom = null;
      if (!s) return { ok: true };
      const r = await rpc('fn_hf_leave_room', { p_room: s.room_code, p_player: pid() });
      return { ok: r.ok, msg: r.ok ? '' : errMsg(r) };
    },

    stop() {
      if (timer) { clearInterval(timer); timer = 0; }
      if (beat) { clearInterval(beat); beat = 0; }
    },

    // Arranca el sondeo de la sala y avisa con onChange(room).
    watch() {
      api.stop();
      const tick = async () => {
        if (G.document && G.document.hidden) return;
        const r = await api.state();
        if (r.ok && r.room) { lastRoom = r.room; listeners.forEach(fn => { try { fn(r.room); } catch (e) { } }); }
      };
      tick();
      timer = setInterval(tick, POLL_MS);
      beat = setInterval(() => {
        const s = getSession();
        if (s && !(G.document && G.document.hidden)) api.heartbeat();
      }, HEARTBEAT_MS);
      return () => api.stop();
    },

    // --- partida: anfitrión autoritativo ---
    mySeat(room) {
      const me = api.me(room);
      return me ? me.seat - 1 : -1;
    },
    dirty(g) { if (g && g.online) g._onlineDirty = true; },

    async publish(state) {
      const s = getSession();
      if (!s) return { ok: false, msg: 'Sin sala' };
      const v5 = isV5(lastRoom);
      const r = await rpc(v5 ? 'fn_hf_v5_publish_initial_state' : 'fn_hf_publish_state',
        { p_room: s.room_code, p_player: pid(), p_state: state });
      if (!r.ok) return { ok: false, msg: errMsg(r) };
      if (v5) {
        const room = row(r.data);
        if (!room || !room.state_json) return { ok: false, msg: 'El servidor no devolvió el tablero inicial' };
        lastRoom = room;
        return { ok: true, seq: room.state_seq, state: room.state_json };
      }
      return { ok: true, seq: (r.data && r.data.state_seq) || 0 };
    },

    // Abre el tablero: el anfitrión crea la partida desde el setup y publica el
    // estado; los invitados deserializan el último snapshot.
    async enterMatch() {
      const compatible = await requireV5Server();
      if (!compatible.ok) return compatible;
      let r = await api.state();
      if (!r.ok || !r.room) return { ok: false, msg: 'Sin sala' };
      let room = r.room;
      if (room.status !== 'ACTIVE') return { ok: false, msg: 'La partida no ha empezado' };
      if (!isV5(room)) return { ok: false, msg: 'La sala pertenece a una versión anterior del multijugador.' };
      const seat = api.mySeat(room);
      if (seat < 0) return { ok: false, msg: 'No estás en la sala' };
      let host = api.isHost(room);
      // El invitado espera hasta 10 s a que el anfitrión publique el estado.
      if (!host && !room.state_json) {
        for (let i = 0; i < 8 && !room.state_json; i++) {
          await new Promise(res => setTimeout(res, 1250));
          r = await api.state();
          if (r.ok && r.room) room = r.room;
        }
        if (!room.state_json && isV5(room)) {
          const claim = await api.claimHost();
          if (claim.ok) { room = claim.room; host = api.isHost(room); }
        }
        if (!room.state_json && !host) return { ok: false, msg: 'El anfitrión aún no ha abierto el tablero' };
      }
      let g;
      if (host) {
        if (room.state_json) { g = HF.deserialize(room.state_json); g._onlineAck = (room.actions || []).length; }
        else {
          const spec = Object.assign({}, room.setup_json || {});
          spec.mode = 'skirmish';
          const ps = api.players(room);
          // Solo las facciones con jugador: nada de IAs pasivas en la sala.
          spec.n = Math.max(2, ps.length);
          g = HF.makeGame(spec, HF.loadTribe());
          g.f.forEach((f, i) => {
            const p = ps.find(x => x.seat === i + 1);
            if (p) { f.name = p.name; f.crest = p.crest; f.color = SEAT_COLORS[i % SEAT_COLORS.length]; f.human = !api.isBot(p); }
            else { f.human = false; f.color = SEAT_COLORS[i % SEAT_COLORS.length]; }
          });
          // El anfitrión aplicará desde la primera acción recibida.
          g._onlineAck = 0;
        }
      } else {
        g = HF.deserialize(room.state_json);
      }
      g.fog = g.fog || (room.setup_json && room.setup_json.fog) || 'FULL';
      g.fogMap = null;
      g.mySeat = seat;
      g.online = { host, seat: g.mySeat, room_code: room.room_code };
      lastRoom = room;
      HF.updateFog(g);
      // Estado inicial autoritativo: sin esto el invitado nunca recibe el mapa.
      if (host && !room.state_json) {
        const pub = await api.publish(HF.serialize(g));
        if (!pub.ok) { console.error('[online] publicar estado inicial', pub); return { ok: false, msg: 'No se pudo publicar el estado: ' + (pub.msg || '') }; }
        if (pub.state) {
          const keep = { online: g.online, mySeat: g.mySeat };
          Object.assign(g, HF.deserialize(pub.state), keep);
          HF.updateFog(g);
        }
      }
      HF.startGame(g);
      return { ok: true };
    },

    async endTurn() {
      const s = getSession();
      if (!s) return { ok: false };
      const r = await rpc(isV5(lastRoom) ? 'fn_hf_v5_ready' : 'fn_hf_end_turn', {
        p_room: s.room_code, p_player: pid()
      });
      return r.ok ? { ok: true, room: (lastRoom = row(r.data)) } : { ok: false, msg: errMsg(r) };
    },
    async hostActionTime(startedAt) {
      const s = getSession();
      if (!s) return { ok: false, msg: 'Sin sala' };
      const r = await rpc('fn_hf_host_action_time', {
        p_room: s.room_code, p_player: pid(), p_turn_started_at: startedAt
      });
      return r.ok ? { ok: true, room: (lastRoom = row(r.data)) } : { ok: false, msg: errMsg(r) };
    },
    async timeoutPlayer(playerId) {
      const s = getSession();
      if (!s) return { ok: false };
      const r = isV5(lastRoom)
        ? await rpc('fn_hf_v5_tick', { p_room: s.room_code, p_player: pid() })
        : await rpc('fn_hf_skip_expired_turn', { p_room: s.room_code, p_player: playerId });
      return r.ok ? { ok: true, room: (lastRoom = row(r.data)) } : { ok: false, msg: errMsg(r) };
    },
    async claimHost() {
      const s = getSession();
      if (!s) return { ok: false };
      const r = await rpc(isV5(lastRoom) ? 'fn_hf_v5_claim_host' : 'fn_hf_claim_host_v2',
        { p_room: s.room_code, p_player: pid() });
      return r.ok ? { ok: true, room: (lastRoom = row(r.data)) } : { ok: false, msg: errMsg(r) };
    },
    async heartbeat() {
      const s = getSession();
      if (!s) return { ok: false };
      return rpc(isV5(lastRoom) ? 'fn_hf_v5_heartbeat' : 'fn_hf_heartbeat',
        { p_room: s.room_code, p_player: pid() });
    },
    applyRemoteAction(g, entry) {
      if (!entry || !Number.isInteger(entry.seat) || entry.seat < 1 ||
          !g.f || !g.f[entry.seat - 1] || !entry.action) {
        return { ok: false, msg: 'Acción remota inválida' };
      }
      const previous = g.cur;
      try {
        g.cur = entry.seat - 1;
        const action = entry.action;
        if (action.k === 'act') return HF.act(g, action.from, action.to, action.kind);
        if (action.k === 'build') return HF.build(g, action.b, action.i);
        if (action.k === 'recruit') return HF.recruit(g, action.type, action.i, undefined, action.tier);
        if (action.k === 'cargo') {
          const from = g.cells && g.cells[action.from];
          if (!from || from.o !== g.cur) return { ok: false, msg: 'El puerto de origen no es tuyo' };
          return HF.sendCargo(g, action.from, action.to, action.resource, action.quantity);
        }
        if (action.k === 'bank') {
          const ci = action.ci;
          const give = action.give;
          const get = action.get;
          const qtyN = Math.floor(+action.qty || 0);
          if (!g.cells || !g.cells[ci] || g.cells[ci].o !== g.cur) return { ok: false, msg: 'Ciudad no es tuya' };
          if (g.over) return { ok: false, msg: 'Partida terminada' };
          const f = g.f[g.cur], c = g.cells[ci];
          if (!f || !f.alive) return { ok: false, msg: 'Facción no válida' };
          if (!c || !c.cap || c.b !== HF.B.CIUDAD) return { ok: false, msg: 'Solo en una ciudad capital' };
          if (qtyN <= 0) return { ok: false, msg: 'Cantidad no válida' };
          const comp = c.comp != null ? c.comp : 0;
          const stock = f.stock && f.stock[comp];
          if (!stock) return { ok: false, msg: 'La capital no tiene tesorería conectada' };
          if (give === 'gold') {
            // Oro → recurso
            return HF.bankExchange(g, ci, get, qtyN);
          }
          const qGive = HF.bankQuote(g, f, give);
          if (!qGive) return { ok: false, msg: 'No produces ese recurso' };
          if (get === 'gold') {
            // Recurso → Oro
            const oroObtenido = Math.floor(qtyN * qGive.rate);
            if ((stock[give] || 0) < qtyN) return { ok: false, msg: 'No tienes suficiente recurso' };
            stock[give] -= qtyN;
            stock.gold = (stock.gold || 0) + oroObtenido;
            HF.syncTotals(f);
            return { ok: true, qty: qtyN, target: 'gold' };
          }
          // Recurso → Recurso
          const qGet = HF.bankQuote(g, f, get);
          if (!qGet) return { ok: false, msg: 'No produces ese recurso' };
          const exactGet = Math.round(qGet.rate * qtyN * 1000) / 1000;
          const oroNecesario = Math.ceil(exactGet);
          const giveNeeded = Math.ceil(oroNecesario / qGive.rate);
          if ((stock[give] || 0) < giveNeeded) return { ok: false, msg: 'No tienes suficiente recurso' };
          const oroObtenido = Math.floor(giveNeeded * qGive.rate);
          if (oroObtenido < oroNecesario) return { ok: false, msg: 'No se obtiene suficiente oro para la compra' };
          stock[give] -= giveNeeded;
          stock.gold = (stock.gold || 0) + oroObtenido - oroNecesario;
          stock[get] = (stock[get] || 0) + qtyN;
          HF.syncTotals(f);
          return { ok: true, qty: qtyN, target: get };
        }
        if (action.k === 'loan') {
          const ci = action.ci;
          if (!g.cells || !g.cells[ci] || g.cells[ci].o !== g.cur) return { ok: false, msg: 'Ciudad no es tuya' };
          if (g.over) return { ok: false, msg: 'Partida terminada' };
          return HF.loan(g, ci);
        }
        if (action.k === 'delete') {
          const ci = action.ci;
          const f = g.f[g.cur], c = g.cells[ci];
          if (g.over) return { ok: false, msg: 'Partida terminada' };
          if (!c || !c.u || c.u.owner !== g.cur) return { ok: false, msg: 'No puedes eliminar esa unidad' };
          if (f.human && !g.noReplay) HF.snap(g);
          if (c.u.cargo) {
            const cargo = c.u.cargo;
            c.u = null;
            g.cells[ci].u = cargo;
            cargo.mv = 0;
          } else {
            c.u = null;
          }
          return { ok: true };
        }
        if (action.k === 'diplomacy' && HF.Diplomacy) {
          const d = HF.Diplomacy, seat = entry.seat - 1;
          let result;
          if (action.op === 'propose') result = d.proposeTreaty(g, seat, action.target, action.type, action.terms);
          else if (action.op === 'respond') result = d.respondToTreaty(g, action.treaty, seat, action.response);
          else if (action.op === 'break') result = d.breakTreaty(g, action.treaty, seat);
          else if (action.op === 'requestLoan') result = d.requestLoan(g, seat, action.amount, action.rate, action.purpose, action.lender);
          else if (action.op === 'offerLoan') result = d.offerLoan(g, seat, action.amount, action.rate, action.minScore);
          else return { ok: false, msg: 'Acción diplomática no reconocida' };
          return { ok: !!(result && result.success), msg: result && result.message };
        }
        return { ok: false, msg: 'Acción remota no reconocida' };
      } finally {
        g.cur = previous;
      }
    },
    async processNextV5Action(room) {
      if (!room || room.host_id !== pid() || !room.setup_json ||
          Number(room.setup_json.turns_version) !== 5) {
        return { ok: false, msg: 'La sala no usa el nuevo sistema de turnos' };
      }
      const action = (room.actions || []).find(entry => entry && entry.status === 'pending');
      if (!action) return { ok: true, processed: false };
      if (!room.room_code || !action.id || !room.state_json || !Number.isInteger(room.state_seq)) {
        return { ok: false, msg: 'Falta el estado de la partida para validar la acción' };
      }
      let candidate, result;
      try {
        candidate = HF.deserialize(JSON.parse(JSON.stringify(room.state_json)));
        result = api.applyRemoteAction(candidate, action);
      } catch (e) {
        console.error('[online] validar acción pendiente', e);
        return { ok: false, msg: 'No se pudo validar la acción pendiente' };
      }
      if (!result || typeof result.ok !== 'boolean') {
        return { ok: false, msg: 'El motor no devolvió un resultado de acción válido' };
      }
      let state = null;
      if (result.ok) {
        try { state = HF.serialize(candidate); }
        catch (e) {
          console.error('[online] preparar estado de acción', e);
          return { ok: false, msg: 'No se pudo preparar el estado de la acción' };
        }
      }
      const response = await rpc('fn_hf_v5_commit_action', {
        p_room: room.room_code, p_host: pid(), p_action_id: action.id,
        p_state_seq: room.state_seq, p_accepted: result.ok,
        p_state: state, p_message: result.ok ? null : (result.msg || 'Acción rechazada')
      });
      if (!response.ok) return { ok: false, msg: errMsg(response) };
      const updatedRoom = row(response.data);
      if (!updatedRoom) return { ok: false, msg: 'El servidor no devolvió el estado de la sala' };
      const committed = (updatedRoom.actions || []).find(entry => entry && entry.id === action.id);
      if (!committed || !['accepted', 'rejected'].includes(committed.status)) {
        return { ok: false, msg: 'El servidor no confirmó el resultado de la acción' };
      }
      lastRoom = updatedRoom;
      return { ok: true, processed: true, accepted: committed.status === 'accepted', room: updatedRoom };
    },
    async processV5Engine(room, kind) {
      if (!room || !room.state_json || !Number.isInteger(room.state_seq) || room.host_id !== pid()) {
        return { ok: false, msg: 'No se puede sincronizar el tablero' };
      }
      let candidate;
      try {
        candidate = HF.deserialize(JSON.parse(JSON.stringify(room.state_json)));
        const round = candidate.turn;
        const wasBot = p => api.isBot(p) &&
          (p.bot_from_round == null || Number(p.bot_from_round) <= round);
        for (const p of api.players(room)) {
          if (candidate.f[p.seat - 1]) candidate.f[p.seat - 1].human = !wasBot(p);
        }
        if (kind === 'round') {
          if (room.game_phase === 'SIMULTANEOUS') {
            for (const p of api.players(room)) if (wasBot(p)) {
              candidate.cur = p.seat - 1;
              HF.aiPlay(candidate, p.seat - 1);
            }
            candidate.cur = 0;
          }
          HF.mpEndRound(candidate);
        } else if (kind === 'bot' || kind === 'backlog') {
          const backlog = room.setup_json && room.setup_json.bot_backlog;
          const botId = kind === 'backlog' && Array.isArray(backlog) && backlog[0]
            ? backlog[0].player_id : room.active_player;
          const bot = api.players(room).find(p => p.player_id === botId);
          if (!api.isBot(bot)) return { ok: false, msg: 'No hay un bot activo' };
          candidate.cur = bot.seat - 1;
          HF.aiPlay(candidate, bot.seat - 1);
          candidate.cur = 0;
        } else return { ok: false, msg: 'Actualización del tablero no admitida' };
        const response = await rpc('fn_hf_v5_commit_engine', {
          p_room: room.room_code, p_host: pid(), p_state_seq: room.state_seq,
          p_kind: kind, p_round: round,
          p_active: kind === 'backlog' ? room.setup_json.bot_backlog[0].player_id : room.active_player,
          p_state: HF.serialize(candidate)
        });
        if (!response.ok) return { ok: false, msg: errMsg(response) };
        const updated = row(response.data);
        if (!updated) return { ok: false, msg: 'El servidor no devolvió el estado del tablero' };
        lastRoom = updated;
        return { ok: true, room: updated };
      } catch (e) {
        console.error('[online] sincronizar turno del motor', e);
        return { ok: false, msg: 'No se pudo procesar el turno del motor' };
      }
    },
    // Comprueba que el SQL del multijugador está instalado en Supabase.
    async ping() {
      const r = await rpc('fn_hf_ping', {});
      if (!r.ok) return { ok: false, msg: errMsg(r) };
      const required = [
        ['fn_hf_list_public_rooms_v2', {}],
        ['fn_hf_list_my_rooms', { p_player: pid() }]
      ];
      for (const [fn, args] of required) {
        const check = await rpc(fn, args);
        if (!check.ok) return { ok: false, msg: errMsg(check) };
      }
      const compatible = await requireV5Server();
      if (!compatible.ok) return compatible;
      return { ok: true, data: r.data };
    },

    // Sondeo de la partida: el anfitrión aplica acciones ajenas y publica;
    // los invitados recargan el snapshot. Incluye relojes, bots y relevo.
    bind(g, refresh) {
      let seq = -1, stopped = false, nextClaimAt = 0, contactPending = false, ticking = false;
      let v5Match = isV5(lastRoom);
      let lastSyncError = '';
      const reportSyncError = result => {
        const msg = result.msg || 'No se pudo actualizar la partida';
        if (msg !== lastSyncError) {
          lastSyncError = msg;
          console.warn('[online]', msg);
          if (HF.toast) HF.toast(msg);
        }
      };
      let ack = g._onlineAck != null ? g._onlineAck : ((lastRoom && lastRoom.actions) ? lastRoom.actions.length : 0);
      const runBot = seat => {
        try { g.cur = Math.max(0, seat); HF.aiPlay(g, Math.max(0, seat)); return true; }
        catch (e) { console.warn('[online] bot', e); return false; }
        finally { g.cur = 0; }
      };
      const applyHost = room => {
        const acts = room.actions || [];
        let changed = false;
        for (; ack < acts.length; ack++) {
          const a = acts[ack];
          if (!a || a.player_id === pid()) continue;
          try {
            const result = api.applyRemoteAction(g, a);
            if (result && result.ok) changed = true;
            else console.warn('[online] acción remota rechazada', result && result.msg);
          } catch (e) { console.warn('[online] acción remota', e); }
        }
        g._onlineAck = ack;
        return changed;
      };
      const applyGuest = room => {
        if (!room.state_json || room.state_seq === seq) return false;
        try {
          const ng = HF.deserialize(room.state_json);
          const keep = { online: g.online, mySeat: g.mySeat };
          Object.assign(g, ng, keep);
          g.fogMap = null;
          HF.updateFog(g);
          seq = room.state_seq;
          return true;
        } catch (e) { console.warn('[online] snapshot', e); return false; }
      };
      const takeHost = room => {
        g.online.host = true;
        g.online.seat = api.mySeat(room);
        g.mySeat = g.online.seat;
        if (g._setSeat) g._setSeat(g.mySeat);
        if (!isV5(room)) g._onlineDirty = true;
      };
      const dropHost = room => {
        g.online.host = false;
        g.online.seat = api.mySeat(room);
        g.mySeat = g.online.seat;
        if (g._setSeat) g._setSeat(g.mySeat);
      };
      const tick = async () => {
        if (stopped || ticking || (G.document && G.document.hidden)) return;
        ticking = true;
        try {
        const r = await api.state();
        if (!r.ok) return;
        if (!r.room) {
          if (v5Match) {
            stopped = true;
            clearInterval(id); clearInterval(hb);
            api.suspend();
            if (HF.toast) HF.toast('La partida ya no está disponible.');
            HF.go('online');
          }
          return;
        }
        let room = r.room;
        v5Match = isV5(room);
        if (isV5(room)) {
          if (room.status === 'FINISHED' && api.me(room) && room.state_json && room.state_json.over) {
            if (applyGuest(room)) refresh(true);
            stopped = true;
            clearInterval(id); clearInterval(hb);
            return;
          }
          if (room.status !== 'ACTIVE' || !isMyOpenRoom(room, pid())) {
            stopped = true;
            clearInterval(id); clearInterval(hb);
            api.suspend();
            if (HF.toast) HF.toast(room.status === 'ACTIVE'
              ? 'Has sido reemplazado por inactividad y ya no participas en esta partida.'
              : 'Esta partida ha terminado.');
            HF.go('online');
            return;
          }
          for (const action of room.actions || []) {
            if (!pendingV5Actions.has(action.id) || action.status === 'pending') continue;
            pendingV5Actions.delete(action.id);
            if (HF.toast) HF.toast(action.status === 'accepted'
              ? 'Acción aceptada' : (action.message || 'Acción rechazada'));
          }
          if (applyGuest(room)) refresh(true);
        }
        if (g.f) {
          for (const p of api.players(room)) {
            const f = g.f[p.seat - 1];
            if (f) f.human = !api.isBot(p);
          }
        }

        // El relevo cambia el anfitrión sin sustituir a un humano por un bot.
        if (room.host_id !== pid()) {
          if (g.online.host) dropHost(room);
          const hp = (room.players_data || []).find(p => p.player_id === room.host_id);
          const stale = !hp || !hp.last_seen || (Date.now() - Date.parse(hp.last_seen) > 20000);
          if (stale && Date.now() >= nextClaimAt) {
            nextClaimAt = Date.now() + 10000;
            const c = await api.claimHost();
            if (c.ok) { room = c.room || room; takeHost(room); lastSyncError = ''; }
            else reportSyncError(c);
          }
        } else if (!g.online.host) { takeHost(room); nextClaimAt = 0; }
        else nextClaimAt = 0;

        if (g.online.host) {
          if (isV5(room)) {
            const backlog = room.setup_json && room.setup_json.bot_backlog;
            const nextBot = Array.isArray(backlog) && backlog[0];
            if (room.state_json && nextBot && nextBot.turn === g.turn) {
              const played = await api.processV5Engine(room, 'backlog');
              if (!played.ok) reportSyncError(played);
              else { room = played.room; if (applyGuest(room)) refresh(true); lastSyncError = ''; }
            } else if (room.state_json && room.current_turn > g.turn) {
              const synced = await api.processV5Engine(room, 'round');
              if (!synced.ok) reportSyncError(synced);
              else { room = synced.room; if (applyGuest(room)) refresh(true); lastSyncError = ''; }
            } else if (room.state_json && room.game_phase === 'TURN_BASED' &&
                api.isBot(api.players(room).find(p => p.player_id === room.active_player))) {
              const played = await api.processV5Engine(room, 'bot');
              if (!played.ok) reportSyncError(played);
              else { room = played.room; if (applyGuest(room)) refresh(true); lastSyncError = ''; }
            } else if (room.state_json && room.current_turn === g.turn) {
              const processed = await api.processNextV5Action(room);
              if (!processed.ok) reportSyncError(processed);
              else if (processed.processed) {
                room = processed.room;
                if (applyGuest(room)) refresh(true);
                lastSyncError = '';
              }
            }
          } else {
          let changed = false;
          changed = applyHost(room);
          let ended = false, acted = false;
          if (room.game_phase === 'TURN_BASED') {
            if (room.current_turn > g.turn && !g.over) { try { HF.mpEndRound(g); ended = true; } catch (e) { } }
            const act = (room.players_data || []).find(p => p.player_id === room.active_player);
            if (act) {
              if (api.isBot(act) && !g.over) {
                acted = runBot(act.seat - 1);
                refresh(); g._onlineDirty = true;
                const e = await api.endTurn();
                if (e.ok) {
                  room = e.room || room;
                  if (room.current_turn > g.turn) { try { HF.mpEndRound(g); ended = true; } catch (er) { } }
                }
              }
            }
          } else if (room.current_turn > g.turn && !g.over) {
            for (const p of api.players(room)) if (api.isBot(p)) runBot(p.seat - 1);
            try { HF.mpEndRound(g); ended = true; } catch (e) { console.warn(e); }
          }
          if (changed || ended || acted) { refresh(); g._onlineDirty = true; }
          if (g._onlineDirty) {
            g._onlineDirty = false;
            const published = await api.publish(HF.serialize(g));
            if (!published.ok) {
              g._onlineDirty = true;
              console.error('[online] no se pudo publicar el estado:', published.msg);
              if (HF.toast) HF.toast('No se pudo sincronizar la partida; se intentará de nuevo.');
            }
          }
          if (!g._onlineDirty && !stopped && (g.over || (g.f && g.f[g.mySeat] && g.f[g.mySeat].alive === false))) refresh(true);
          }
        } else {
          if (applyGuest(room)) refresh(true);
        }
        if (!g.over && room.game_phase === 'SIMULTANEOUS' && (!isV5(room) || g.online.host) &&
            !contactPending && HF.hasContact(g)) {
          contactPending = true;
          const c = await api.contact();
          contactPending = false;
          if (c.ok) { room = c.room || room; lastSyncError = ''; }
          else reportSyncError(c);
        }
        // Un turno vencido se cede sin cambiar el control humano.
        if (!g.over && isV5(room) && room.game_phase === 'SIMULTANEOUS') {
          const expired = api.players(room).some(p => !api.isBot(p) && !p.is_ready &&
            api.timeLeft(room, p.player_id) === 0);
          if (expired) {
            const result = await api.timeoutPlayer(pid());
            if (!result.ok) reportSyncError(result);
            else lastSyncError = '';
          }
        } else if (!g.over && room.game_phase === 'TURN_BASED') {
          const act = (room.players_data || []).find(p => p.player_id === room.active_player);
          const remaining = act ? api.timeLeft(room, act.player_id) : null;
          if (act && !api.isBot(act) && remaining !== null && remaining <= 0) {
            const result = await api.timeoutPlayer(act.player_id);
            if (!result.ok) reportSyncError(result);
            else lastSyncError = '';
          }
        }
        } finally { ticking = false; }
      };
      const id = setInterval(tick, POLL_MS);
      const hb = setInterval(() => { if (!stopped) api.heartbeat(); }, HEARTBEAT_MS);
      tick();
      return () => { stopped = true; clearInterval(id); clearInterval(hb); };
    },

    // --- ayudas de presentación ---
    players(room) { return (room && room.players_data) || []; },
    isBot(p) { return !!p && p.is_bot === true && /^BOT-\d+$/.test(p.player_id || ''); },
    me(room) { return api.players(room).find(p => p.player_id === pid()) || null; },
    isHost(room) { return !!room && room.host_id === pid(); },
    allReady(room) {
      const ps = api.players(room).filter(p => !api.isBot(p));
      return ps.length > 0 && ps.every(p => p.is_ready);
    },
    timeLeft(room, playerId) {
      if (!room) return null;
      const v5 = Number(room.setup_json && room.setup_json.turns_version) === 5;
      if (!v5 && room.game_phase !== 'TURN_BASED') return null;
      const p = api.players(room).find(x => x.player_id === playerId);
      if (!p) return null;
      if (v5) {
        if (room.status !== 'ACTIVE' || p.is_ready || api.isBot(p) ||
            (room.game_phase === 'TURN_BASED' && room.active_player !== playerId) ||
            !['SIMULTANEOUS', 'TURN_BASED'].includes(room.game_phase)) return null;
        const bank = Number(p.time_bank_seconds);
        const started = Date.parse(p.turn_started_at || '');
        if (!Number.isFinite(bank) || bank < 0 || !Number.isFinite(started)) return null;
        return Math.max(0, Math.ceil(bank - Math.max(0, (Date.now() - started) / 1000)));
      }
      const bank = Number(p.time_bank_seconds || 0);
      const started = Date.parse(room.turn_started_at || '') || Date.now();
      const used = Math.max(0, (Date.now() - started) / 1000);
      return Math.max(0, Math.round(bank - used));
    },
    fmtTime(sec) {
      if (sec == null) return '—';
      const m = Math.floor(sec / 60), s = sec % 60;
      return m + ':' + String(s).padStart(2, '0');
    },
    phaseLabel(room) {
      if (!room) return '';
      if (room.status === 'WAITING') return 'Esperando jugadores';
      if (room.status === 'FINISHED') return 'Partida terminada';
      return room.game_phase === 'TURN_BASED' ? 'Turnos individuales' : 'Turnos simultáneos';
    }
  };

  HF.online = api;

  // ---------- pantalla de sala ----------
  HF.screen('online', el => {
    let watching = false;
    let openingQuickMatch = false;
    let quickOpenFailed = false;
    let quickOpenError = '';
    const cleanups = [];
    async function openQuickMatch(room) {
      if (!room || room.status !== 'ACTIVE' || !(room.setup_json && room.setup_json.quick_match)
          || openingQuickMatch || quickOpenFailed || !el.isConnected) return;
      openingQuickMatch = true;
      const notice = el.querySelector('#scMsg');
      if (notice) notice.textContent = 'Rival encontrado. Abriendo el tablero…';
      try {
        const result = await api.enterMatch();
        if (!result.ok && el.isConnected) {
          quickOpenFailed = true;
          quickOpenError = result.msg + ' Pulsa «Entrar al tablero» para reintentar.';
          const current = el.querySelector('#scMsg');
          if (current) current.textContent = quickOpenError;
        }
      } catch (e) {
        console.error('[online] abrir partida rápida', e);
        quickOpenFailed = true;
        quickOpenError = 'No se pudo abrir la partida. Pulsa «Entrar al tablero» para reintentar.';
        const current = el.querySelector('#scMsg');
        if (current) current.textContent = quickOpenError;
      } finally { openingQuickMatch = false; }
    }
    const render = room => {
      const s = getSession();
      const ps = api.players(room);
      const me = api.me(room);
      const status = room ? api.phaseLabel(room) : '';
      const joinCard = `<div class="card">
        <b>Unirse a una sala</b>
        <p class="dim small">Pide el código al anfitrión; él elige el mapa, el bioma y la niebla.</p>
        <label>Código</label>
        <div class="row"><input id="scCode" maxlength="5" placeholder="ABCDE" style="text-transform:uppercase;flex:1;min-width:0"><button id="scJoin" class="pri">Entrar</button></div>
      </div>
      <div class="card">
        <b>Jugar ahora</b>
        <p class="dim small">Empareja con una partida pública o inicia una partida contra rivales controlados por la IA.</p>
        <div class="row" style="gap:6px"><button id="scQuick" class="pri grow">⚡ Búsqueda rápida</button><button id="scBot" class="grow">🤖 Jugar con bots</button></div>
      </div>
      <div class="card" id="scPublicCard">
        <b>Partidas públicas</b>
        <div id="scPublicList" class="dim small">Cargando partidas…</div>
      </div>
      <div class="card" id="scMyRoomsCard">
        <b>Mis salas</b>
        <div id="scMyRooms" class="dim small">Consultando salas guardadas y Supabase…</div>
      </div>
      <div class="card">
        <div class="dim small">Para crear una sala, elige la configuración en <b>Nueva partida</b> y pulsa “🌐 Crear sala en línea”.</div>
        <button id="scConfig" style="margin-top:6px">⚙️ Configurar partida</button>
        <button id="scTest" style="margin-top:6px">🔌 Probar conexión</button>
      </div>`;
      const rows = ps.map(p => `<div class="row" style="padding:5px 0;border-bottom:1px solid var(--line)">
        ${HF.crestHTML(p.crest, 24)}
        <div class="grow"><span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${SEAT_COLORS[(p.seat - 1) % SEAT_COLORS.length]};margin-right:6px;vertical-align:middle"></span><b>${HF.esc(p.name)}</b>${p.player_id === pid() ? ' <span class="sc-you">Tú</span>' : ''}${api.isBot(p) ? ' <span class="dim small">bot</span>' : ''}${room && room.active_player === p.player_id ? ' <span class="small" style="color:var(--acc)">▶ turno</span>' : ''}</div>
        <span class="dim small">${p.is_ready ? '✔ listo' : '…'}</span>
      </div>`).join('');
      const bank = room && room.game_phase === 'TURN_BASED' && me
        ? `<div class="small" style="margin-top:6px">⏱ Tu banco: ${api.fmtTime(api.timeLeft(room, pid()))}</div>` : '';
      const roomCodeTxt = room ? room.room_code : (s ? s.room_code : '');
      const su = room && room.setup_json;
      const suTxt = su && su.size && HF.SIZES[su.size] ? ` · ${HF.SIZES[su.size].name}` : '';
      const biTxt = su && su.biome && HF.BIOMES[su.biome] ? ` · ${HF.BIOMES[su.biome].name}` : '';
      const fogTxt = su && su.fog ? ` · ${({ FULL: 'niebla completa', EXPLORED: 'niebla explorada', NONE: 'sin niebla' })[su.fog] || ''}` : '';
      const roomCards = `<div class="card">
        <div class="row"><div class="grow"><div class="dim small">Sala</div><b style="font-size:22px;letter-spacing:3px">${HF.esc(roomCodeTxt)}</b></div>
        <button id="scCopy" style="min-height:36px">Copiar</button></div>
        <div class="dim small">${status}${room && room.status === 'ACTIVE' ? ' · Turno ' + room.current_turn : ''}${suTxt}${biTxt}${fogTxt}${su && su.seed ? ' · semilla ' + su.seed : ''}</div>
        ${room && room.status === 'WAITING' && su && su.quick_match ? '<p class="small" role="status">Estamos esperando rival en esta sala pública. Mantén esta pantalla abierta.</p>' : ''}
      </div>
      <div class="card"><b>Jugadores (${ps.length}/${room ? room.max_players : 4})</b>${rows}${bank}</div>
      ${ps.length < 2 ? `<p class="dim small">Comparte el código con otro jugador. Cada pestaña o ventana cuenta como un jugador distinto.</p>` : ''}
      <div class="row" style="gap:6px;flex-wrap:wrap">
        ${room && room.status === 'ACTIVE' ? `<button class="pri grow" id="scEnter">⚔️ Entrar al tablero</button>` : ''}
        ${room && room.status === 'WAITING' && api.isHost(room) ? `<button class="pri grow" id="scStart" ${ps.length < 2 ? 'disabled' : ''}>Iniciar partida</button>` : ''}
        ${room && room.status === 'WAITING' && api.isHost(room) ? `<button id="scFillBots">🤖 Rellenar con bots</button>` : ''}
        ${room && room.status === 'WAITING' && api.isHost(room) && ps.length === 1 ? `<button id="scCloseRoom">Cerrar sala</button>` : ''}
        ${room && room.status === 'ACTIVE' && room.game_phase === 'SIMULTANEOUS' && me && !me.is_ready ? `<button class="pri grow" id="scReady">Estoy listo</button>` : ''}
        <button id="scLeave">Volver a Mis salas</button>
      </div>
      ${room && room.status === 'ACTIVE' ? `<p class="dim small" style="margin-top:8px">Niebla por jugador. La partida empieza en turnos simultáneos y pasa a turnos individuales con reloj cuando dos facciones se ven.</p>` : ''}
      <div class="card" id="scMyRoomsCard"><b>Mis salas</b><div id="scMyRooms" class="dim small">Consultando salas guardadas y Supabase…</div></div>`;
      el.innerHTML = `<div class="screen">${HF.header('🌐 Multijugador')}<div class="scroll">${!s ? joinCard : roomCards}<p class="dim small" id="scMsg" style="min-height:16px">${HF.esc(quickOpenError)}</p></div></div>`;
      HF.wireBack(el);
      const msg = t => { const m = el.querySelector('#scMsg'); if (m) m.textContent = t || ''; };
      const q = s2 => el.querySelector(s2);
      const publicBox = q('#scPublicList');
      if (publicBox) {
        api.publicRooms().then(res => {
          if (!publicBox.isConnected) return;
          if (!res.ok) { publicBox.textContent = res.msg || 'No se pudieron cargar las partidas públicas'; return; }
          if (!res.rooms.length) { publicBox.textContent = 'No hay partidas públicas disponibles.'; return; }
          publicBox.innerHTML = res.rooms.map(room => `<div class="row" style="padding:5px 0;border-bottom:1px solid var(--line)">
            <div class="grow"><b>${HF.esc(room.room_code)}</b><div class="dim small">${room.status === 'WAITING' ? 'Esperando' : 'Activa'} · ${api.players(room).length}/${room.max_players} · turno ${room.current_turn || 1}</div></div>
            <button class="pubJoin" data-code="${HF.esc(room.room_code)}" ${room.status !== 'WAITING' ? 'disabled' : ''}>Entrar</button>
          </div>`).join('');
          publicBox.querySelectorAll('.pubJoin').forEach(btn => btn.onclick = async () => {
            btn.disabled = true;
            const r = await api.join(btn.dataset.code, true);
            if (!r.ok) { btn.disabled = false; return msg(r.msg); }
            HF.sfx('good'); startWatch(); render(r.room);
          });
        });
      }
      const myBox = q('#scMyRooms');
      if (myBox) {
        const saved = api.myRooms();
        if (saved.length) myBox.innerHTML = saved.map(item => `<div class="row" style="padding:5px 0;border-bottom:1px solid var(--line)">
          <div class="grow"><b>${HF.esc(item.code)}</b><div class="dim small">${item.status === 'ACTIVE' ? 'Activa' : item.status === 'FINISHED' ? 'Terminada' : 'Esperando'} · turno ${item.turn || 1}</div></div>
          ${item.status !== 'FINISHED' ? `<button class="myJoin" data-code="${HF.esc(item.code)}" data-player="${HF.esc(item.player_id || '')}">Abrir</button>` : ''}
        </div>`).join('');
        myBox.querySelectorAll('.myJoin').forEach(btn => btn.onclick = async () => {
          btn.disabled = true;
          const r = await api.resume({ code: btn.dataset.code, player_id: btn.dataset.player });
          if (!r.ok) { btn.disabled = false; return msg(r.msg); }
          HF.sfx('good'); startWatch(); render(r.room);
        });
        api.refreshMyRooms().then(({ rooms, error }) => {
          if (!myBox.isConnected) return;
          if (!rooms.length) {
            myBox.textContent = error
              ? 'No se pudieron consultar tus salas en Supabase: ' + error
              : 'No hay salas guardadas ni partidas asociadas a este jugador.';
            return;
          }
          myBox.innerHTML = rooms.map(room => typeof room.room_code === 'undefined'
            ? `<div class="row" style="padding:5px 0"><div class="grow"><b>${HF.esc(room.code)}</b><div class="dim small">${room.status === 'ACTIVE' ? 'Activa' : room.status === 'FINISHED' ? 'Terminada' : 'Estado guardado'} · turno ${room.turn || 1}</div></div><button class="myJoin" data-code="${HF.esc(room.code)}" data-player="${HF.esc(room.player_id || '')}">Abrir</button></div>`
            : `<div class="row" style="padding:5px 0;border-bottom:1px solid var(--line)">
                <div class="grow"><b>${HF.esc(room.room_code)}</b><div class="dim small">${room.status === 'ACTIVE' ? 'Activa' : room.status === 'FINISHED' ? 'Terminada' : 'Esperando'} · turno ${room.current_turn || 1}</div></div>
                ${room.status !== 'FINISHED' ? `<button class="myJoin" data-code="${HF.esc(room.room_code)}" data-player="${HF.esc(room._resumePlayerId || room.host_id || '')}">Abrir</button>` : ''}
              </div>`).join('');
          myBox.querySelectorAll('.myJoin').forEach(btn => btn.onclick = async () => {
            btn.disabled = true;
            const r = await api.resume({ code: btn.dataset.code, player_id: btn.dataset.player });
            if (!r.ok) { btn.disabled = false; return msg(r.msg); }
            HF.sfx('good'); startWatch(); render(r.room);
          });
          if (error) {
            const note = document.createElement('p');
            note.className = 'dim small';
            note.textContent = 'Algunas salas muestran el estado guardado localmente: ' + error;
            myBox.appendChild(note);
          }
        }).catch(e => {
          if (!myBox.isConnected) return;
          console.error('[online] cargar Mis salas', e);
          if (!saved.length) myBox.textContent = 'No se pudo consultar Supabase. Revisa la conexión y vuelve a intentar.';
        });
      }
      if (q('#scConfig')) q('#scConfig').onclick = () => HF.go('newgame');
      if (q('#scJoin')) q('#scJoin').onclick = async () => {
        const code = (q('#scCode').value || '').trim().toUpperCase();
        if (code.length < 4) return msg('Escribe el código de la sala');
        msg('Entrando…');
        const r = await api.join(code);
        if (!r.ok) return msg(r.msg);
        HF.sfx('good'); startWatch(); render(api.room());
      };
      if (q('#scQuick')) q('#scQuick').onclick = async () => {
        const btn = q('#scQuick');
        btn.disabled = true; btn.textContent = 'Buscando…';
        const r = await api.quickMatch({ max: 2 });
        btn.disabled = false; btn.textContent = '⚡ Búsqueda rápida';
        if (!r.ok) return msg(r.msg);
        HF.sfx('good'); startWatch(); render(r.room); openQuickMatch(r.room);
        if (r.existing) msg('Ya tenías una sala esperando rival; abrimos esa sala.');
        else if (r.room.status === 'WAITING') msg('No había partidas abiertas; se creó una sala pública y estamos esperando rival.');
      };
      if (q('#scBot')) q('#scBot').onclick = async () => {
        const btn = q('#scBot');
        btn.disabled = true; btn.textContent = 'Preparando IA…';
        const r = await api.create({
          max: 2,
          setup: { mode: 'skirmish', seed: (Math.random() * 1e9) | 0, size: 'medium',
            n: 2, biome: 'plains', fog: 'FULL', difficulty: 'normal', goal: { type: 'conquer' }, is_public: false }
        });
        if (!r.ok) { btn.disabled = false; btn.textContent = '🤖 Jugar con bots'; return msg(r.msg); }
        if (r.existing) {
          btn.disabled = false; btn.textContent = '🤖 Jugar con bots';
          startWatch(); render(r.room);
          return msg('Ya tenías una sala esperando rival. Puedes abrirla o cerrarla antes de crear otra.');
        }
        const bots = await api.fillBots();
        btn.disabled = false; btn.textContent = '🤖 Jugar con bots';
        if (!bots.ok) return msg(bots.msg);
        HF.sfx('good'); startWatch(); render(bots.room);
      };
      if (q('#scCopy')) q('#scCopy').onclick = () => {
        const code = room ? room.room_code : s.room_code;
        const btn = q('#scCopy');
        let copied = false;
        const showCopied = () => {
          copied = true;
          if (btn) { btn.textContent = '✓ Copiado'; btn.classList.add('pri'); }
          msg('Código copiado: ' + code);
          HF.toast('Código copiado: ' + code);
          setTimeout(() => { if (btn && el.isConnected) { btn.textContent = 'Copiar'; btn.classList.remove('pri'); } }, 1800);
        };
        const fallback = () => {
          const ta = document.createElement('textarea');
          ta.value = code;
          ta.setAttribute('readonly', '');
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          try {
            if (document.execCommand('copy')) showCopied();
            else { msg('No se pudo copiar automáticamente. Código: ' + code); HF.toast('Código: ' + code); }
          } catch (e) {
            msg('No se pudo copiar automáticamente. Código: ' + code);
            HF.toast('Código: ' + code);
          } finally { ta.remove(); }
        };
        try {
          if (G.navigator && navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(code).then(showCopied).catch(fallback);
          } else fallback();
        } catch (e) { fallback(); }
      };
      if (q('#scStart')) q('#scStart').onclick = async () => {
        const r = await api.start();
        msg(r.ok ? '' : r.msg);
        if (r.ok) render(r.room);
      };
      if (q('#scFillBots')) q('#scFillBots').onclick = async () => {
        msg('Añadiendo rivales IA…');
        const r = await api.fillBots();
        if (!r.ok) return msg(r.msg);
        HF.sfx('good');
        render(r.room);
      };
      if (q('#scReady')) q('#scReady').onclick = async () => {
        const r = await api.ready();
        msg(r.ok ? '' : r.msg);
        if (r.ok) render(r.room);
      };
      if (q('#scTest')) q('#scTest').onclick = async () => {
        msg('Probando conexión…');
        const r = await api.ping();
        if (r.ok) msg('✅ Supabase responde y las funciones de salas públicas/guardadas están instaladas');
        else msg('❌ ' + r.msg);
      };
      if (q('#scLeave')) q('#scLeave').onclick = () => { stopWatch(); api.suspend(); render(null); };
      if (q('#scCloseRoom')) q('#scCloseRoom').onclick = async () => {
        if (!confirm('¿Cerrar esta sala en espera?')) return;
        const r = await api.closeWaitingRoom();
        if (!r.ok) return msg(r.msg);
        stopWatch(); render(null); msg('Sala cerrada.');
      };
      if (q('#scEnter')) q('#scEnter').onclick = async () => {
        quickOpenFailed = false;
        quickOpenError = '';
        msg('Abriendo el tablero…');
        const r = await api.enterMatch();
        if (!r.ok) return msg(r.msg);
      };
    };

    function startWatch() {
      if (watching) return;
      watching = true;
      cleanups.push(api.watch());
      cleanups.push(api.onChange(room => {
        if (!el.isConnected) return;
        render(room);
        openQuickMatch(room);
      }));
    }

    function stopWatch() {
      watching = false;
      cleanups.splice(0).forEach(f => { try { f(); } catch (e) { console.warn('[online] limpieza', e); } });
    }

    HF.onLeave = () => { stopWatch(); api.stop(); };
    render(api.room());
    if (getSession()) {
      startWatch();
      api.state().then(r => { if (r.ok && r.room && el.isConnected) { render(r.room); openQuickMatch(r.room); } });
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
