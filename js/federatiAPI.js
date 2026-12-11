(function (G) {
  const qa = new URLSearchParams(G.location.search).get('qa');
  if (qa !== '1' && qa !== 'true') return;

  const HF = G.HF;
  const current = () => HF.cur && HF.cur();
  const explored = (g, c) => g.fog === 'NONE' || !!(g.fogMap && g.fogMap[c.i] >= 1);
  const owner = (id, seat) => id < 0 ? 'neutral' : id === seat ? 'jugador' : 'rival';
  const terrain = ['llano', 'colina', 'montana', 'rio', 'mar'];
  const resources = [null, 'oro', 'trigo', 'madera'];
  const buildings = ['', 'arbol', 'camino', 'campamento', 'pueblo', 'ciudad', 'bastion'];
  const units = { INF: 'infanteria', ENG: 'ingeniero', ARC: 'arquero', CAB: 'caballeria', SIE: 'asedio', BAR: 'barco' };
  const actions = { move: 'mover', atk: 'atacar', shoot: 'atacar', siege: 'atacar' };

  function playerSeat(ctx) {
    const seat = typeof ctx.playerSeat === 'function' ? ctx.playerSeat()
      : ctx.playerSeat == null ? (ctx.g.mySeat || 0) : ctx.playerSeat;
    if (!Number.isInteger(seat) || !ctx.g.f[seat]) throw new Error('Facción del jugador no válida');
    return seat;
  }

  function objectiveText(ctx) {
    if (typeof ctx.objectiveText === 'function') return ctx.objectiveText();
    const gl = ctx.g.goal || {};
    return { conquer: 'Conquista: elimina todas las ciudades rivales', survive: `Sobrevive hasta el turno ${gl.n}`,
      gold: `Reúne ${gl.n} de oro`, territory: `Controla ${gl.n} casillas`,
      city: `Ten ${gl.n} ciudades`, maxTurns: `Gana antes del turno ${gl.n}` }[gl.type] || 'Conquista';
  }

  function findCell(ctx, q, r) {
    if (!Number.isInteger(q) || !Number.isInteger(r)) return null;
    return ctx.g.cells.find(c => c && c.q === q && c.r === r && explored(ctx.g, c)) || null;
  }

  function activeFaction(ctx, seat) {
    const g = ctx.g;
    if (g.online) {
      const room = HF.online && HF.online.room();
      if (!room) return null;
      if (room.game_phase === 'SIMULTANEOUS') return 'simultanea';
      if (room.game_phase !== 'TURN_BASED') return null;
      const player = HF.online.players(room).find(p => p.player_id === room.active_player);
      return player ? (Number(player.seat) - 1 === seat ? 'jugador' : 'rival') : null;
    }
    return ctx.st.busy || g.cur !== seat ? 'ia_rival' : 'jugador';
  }

  function canInteract(ctx) {
    const modal = G.document.getElementById('modal');
    if (ctx.st.busy || ctx.g.over || (modal && !modal.classList.contains('hidden'))) return false;
    if (Array.from(G.document.querySelectorAll('[aria-modal="true"]')).some(el => el.getClientRects().length)) return false;
    if (!ctx.g.online) return ctx.g.cur === playerSeat(ctx);
    const room = HF.online && HF.online.room();
    return !!room && (room.game_phase === 'SIMULTANEOUS' ||
      (room.game_phase === 'TURN_BASED' && room.active_player === HF.online.playerId()));
  }

  function validAction(ctx, c, visible) {
    if (!visible || !canInteract(ctx)) return null;
    const st = ctx.st;
    if (st.pending) return st.pending.kind === 'build' && st.pending.cells.has(c.i) ? 'construir' : null;
    const option = st.opts.get(c.i);
    if (!option) return null;
    const choices = [option].concat(option.alt || []);
    const allowed = choices.find(o => actions[o.k] && (o.k !== 'atk' || o.ok));
    return allowed ? actions[allowed.k] : null;
  }

  function snapshotCell(ctx, c, seat) {
    const g = ctx.g, board = ctx.board, visible = !!HF.visible(g, c.i);
    const pos = board.toScreen.apply(board, board.pos(c));
    const rect = board.cv.getBoundingClientRect();
    const unit = visible && c.u;
    const stats = unit ? HF.unitStats(g, unit.type, unit.tier, unit.owner) : null;
    const car = visible && HF.caravansAt(g, c.i).find(x => x.owner !== seat);
    const resource = car && car.kind === 'cargo' && car.cargo ? car.cargo.res : 'gold';
    return {
      q: c.q, r: c.r,
      px: Math.round(rect.left + pos[0] * rect.width / board.W),
      py: Math.round(rect.top + pos[1] * rect.height / board.H),
      visible,
      terreno: visible && c.b === HF.B.ARBOL ? 'bosque' : (resources[c.res] || terrain[c.t]),
      recurso: resources[c.res] || null,
      dueno: visible ? owner(c.o, seat) : null,
      aislada: visible ? (c.o >= 0 && (!c.sup || c.iso === g.turn)) : null,
      edificio: visible && c.b > HF.B.ARBOL ? buildings[c.b] : null,
      unidad: unit ? {
        tipo: units[unit.type], tier: unit.tier, dueno: owner(unit.owner, seat),
        ataque: stats.atk + (unit.vet ? unit.vet.atk || 0 : 0),
        defensa: stats.def + (unit.vet ? unit.vet.def || 0 : 0),
        movimientosRestantes: unit.mv,
        seleccionada: ctx.st.sel === c.i
      } : null,
      recursoSaqueable: car ? (car.kind === 'sea' || car.kind === 'cargo' ? 'barco_' : 'carro_') +
        ({ gold: 'oro', food: 'trigo', wood: 'madera' }[resource] || resource) : null,
      accionValida: validAction(ctx, c, visible)
    };
  }

  G.federatiAPI = {
    obtenerEstado: () => {
      const ctx = current();
      if (!ctx) throw new Error('No hay una partida activa');
      const g = ctx.g, seat = playerSeat(ctx);
      const stock = HF.stockFor(g, g.f[seat], null);
      const result = g.online ? HF.onlineResult(g, seat) : g.over;
      return {
        turno: g.turn,
        recursos: { oro: stock.gold, trigo: stock.food, madera: stock.wood },
        casillasControladas: g.cells.filter(c => c && c.o === seat).length,
        estadoPartida: result ? (result.won ? 'victoria' : 'derrota') : 'jugando'
      };
    },
    obtenerEstadoGeneral: () => {
      const ctx = current();
      if (!ctx) return {
        pantallaActual: HF.currentScreen || 'intro', misionId: null, turno: null,
        faccionActiva: null, objetivoTexto: null, casillasControladas: null,
        recursos: null, menuAbierto: 'ninguno'
      };
      const g = ctx.g, seat = playerSeat(ctx), f = g.f[seat], meta = g.meta || {};
      const stock = HF.stockFor(g, f, null), pv = HF.preview(g, f, null);
      const result = g.online ? HF.onlineResult(g, seat) : g.over;
      return {
        pantallaActual: result ? (result.won ? 'victoria' : 'derrota') : 'tablero',
        misionId: g.mode === 'campaign' && Number.isInteger(meta.act) && Number.isInteger(meta.level)
          ? (meta.act + 1) + '-' + (meta.level + 1) : null,
        turno: g.turn, faccionActiva: activeFaction(ctx, seat), objetivoTexto: objectiveText(ctx),
        casillasControladas: g.cells.filter(c => c && c.o === seat).length,
        recursos: {
          oro: stock.gold, oroBalance: pv.inc.gold - pv.upkeepGold - (pv.loan || 0),
          trigo: stock.food, trigoBalance: pv.inc.food - pv.upkeep,
          madera: stock.wood, maderaBalance: pv.inc.wood
        },
        menuAbierto: ctx.st.drawer === 'build' ? 'construir' : ctx.st.drawer === 'unit' ? 'reclutar' : 'ninguno'
      };
    },
    obtenerMapa: () => {
      const ctx = current();
      if (!ctx) return [];
      const seat = playerSeat(ctx);
      return ctx.g.cells.filter(c => c && explored(ctx.g, c)).map(c => snapshotCell(ctx, c, seat));
    },
    clicHexagono: (q, r) => {
      const ctx = current();
      if (!ctx) return { ok: false, error: 'No hay una partida activa' };
      const c = findCell(ctx, q, r);
      if (!c) return { ok: false, error: 'Hexágono inexistente o no explorado' };
      if (!canInteract(ctx))
        return { ok: false, error: 'El tablero no acepta clics en este momento' };
      ctx.board.h.onTap(c.i);
      return { ok: true, hex: { q, r } };
    },
    centrarEn: (q, r) => {
      const ctx = current();
      if (!ctx) return { ok: false, error: 'No hay una partida activa' };
      const c = findCell(ctx, q, r);
      if (!c) return { ok: false, error: 'Hexágono inexistente o no explorado' };
      ctx.board.centerOn(c.i);
      return { ok: true };
    }
  };
})(window);
