(function (G) {
  const HF = G.HF, B = HF.B;
  let cur = null;
  // Iconos del HUD recortados de art2/oro, art2/trigo y art2/madera.
  const RES_ICO = { gold: 'assets/ui/gold.webp', food: 'assets/ui/wheat.webp', wood: 'assets/ui/wood.webp' };
  const resIco = k => `<img class="res-ico" src="${RES_ICO[k]}" alt="" draggable="false">`;
  const costIcon = k => `<img class="cost-ico" src="${RES_ICO[k]}" alt="" draggable="false">`;

  // Vistas del tablero. La simbología militar (Ajustes) sustituye la vista de
  // combate por la táctica OTAN; el resto de vistas no cambian.
  HF.gameViews = () => {
    const nato = !!HF.settings().nato;
    return [
      { key: 'normal', icon: 'assets/ui/map.webp', name: HF.t('VIEW_NORMAL') },
      nato
        ? { key: 'nato', icon: '🎖️', name: HF.t('VIEW_NATO') }
        : { key: 'combat', icon: 'assets/ui/recruit.webp', name: HF.t('VIEW_COMBAT') },
      { key: 'politic', icon: 'assets/ui/campaign.webp', name: HF.t('VIEW_POLITIC') },
      { key: 'resource', icon: 'assets/ui/history.webp', name: HF.t('VIEW_RESOURCE') }
    ];
  };

  const goalText = g => {
    const gl = g.goal || {};
    return { conquer: 'Conquista: elimina todas las ciudades rivales', survive: `Sobrevive hasta el turno ${gl.n}`, gold: `Reúne ${gl.n} de oro`, territory: `Controla ${gl.n} casillas`, city: `Ten ${gl.n} ciudades`, maxTurns: `Gana antes del turno ${gl.n}` }[gl.type] || 'Conquista';
  };

  HF.onlineResult = function (g, seat) {
    if (!g.online || !g.f[seat]) return null;
    if (g.over) return { won: g.over.winner === seat, reason: g.over.reason };
    if (g.f[seat].alive === false) return { won: false, reason: 'Tu civilización ha caído' };
    return null;
  };

  // Resumen de una facción para el marcador: reservas y neto por recurso,
  // ejército y su desglose, mantenimiento, territorio, estructuras y estado de
  // la capital. Se expone para poder probarlo sin navegador.
  HF.factionSummary = function (g, f) {
    const stock = HF.stockFor(g, f, null) || { gold: 0, food: 0, wood: 0 };
    const pv = HF.preview(g, f, null);
    const loan = pv.loan || 0;
    const netGold = pv.inc.gold - pv.upkeepGold - loan;
    const netFood = pv.inc.food - pv.upkeep;
    const netWood = pv.inc.wood;
    const byType = {};
    let units = 0;
    for (const c of g.cells) if (c && c.u && c.u.owner === f.id) { units++; byType[c.u.type] = (byType[c.u.type] || 0) + 1; }
    let cells = 0, roads = 0, camps = 0, towns = 0, bastions = 0, cities = 0;
    for (const c of g.cells) {
      if (!c || c.o !== f.id) continue;
      cells++;
      if (c.b === B.CAMINO) roads++;
      else if (c.b === B.CAMPAMENTO) camps++;
      else if (c.b === B.PUEBLO) towns++;
      else if (c.b === B.BASTION) bastions++;
      else if (c.b === B.CIUDAD) cities++;
    }
    const cap = g.cells.find(c => c && c.cap && c.o === f.id && c.b === B.CIUDAD) || null;
    const threat = cap ? g.cells.some(c => c && c.u && c.u.owner !== f.id && HF.hexDist(c, cap) <= 2) : false;
    const power = cells * 2 + cities * 14 + towns * 7 + bastions * 9 + camps * 4 + units * 3;
    return { f, stock, pv, loan, netGold, netFood, netWood, byType, units, cells, roads, camps, towns, bastions, cities, cap, threat, power, alive: f.alive !== false };
  };

  HF.startGame = function (g) {
    if (!(g.startedAt > 0)) g.startedAt = Date.now();
    // Primera partida (tutorial-crisis, Fase 2): HF.firstContact deja esta
    // marca antes de startGame; makeGame no propaga spec._tutorial, así que
    // sin esto g._tutorial era siempre undefined (y el prólogo no se omitía).
    if (!g._tutorial && HF.store && HF.store.get && HF.store.get('session_first_contact')) g._tutorial = true;
    // Facción que controla este cliente (0 en local; asiento en multijugador).
    let P = g.mySeat || 0;
    if (typeof document !== 'undefined' && document.body && document.body.classList) document.body.classList.remove('hub-bg');
    HF.closeModal();
    if (HF.onLeave) { HF.onLeave(); HF.onLeave = null; }
    HF.lastGame = { mode: g.mode, meta: g.meta };
    const el = HF.$('#app');
    el.innerHTML = `<div class="screen game">
      <div class="hud-top"><button id="menu">☰</button><span id="turn"></span><span id="clock" class="small" style="color:var(--dim)"></span><div class="res" id="res"></div><button id="bView"><img class="view-ico" src="assets/ui/map.webp" alt="" draggable="false"><small>${HF.t('VIEW_NORMAL')}</small></button><button id="board" title="${HF.lang() === 'en' ? 'Scoreboard' : 'Marcador'}"><img class="board-ico" src="assets/ui/codex.webp" alt="" draggable="false"></button><button id="bDiplomacy" title="${HF.lang() === 'en' ? 'Diplomacy' : 'Diplomacia'}" style="margin-left:8px">🕊️</button></div>
      <div class="boardwrap"><canvas id="cv"></canvas><div class="info" id="info"></div></div>
      <div class="drawer hidden" id="drawer"></div>
      <div class="hud-bot">
        <button id="bBuild" class="hud-art-btn"><img class="hud-art" src="assets/ui/build.webp" alt="" draggable="false"><small>${HF.t('GAME_BUILD')}</small></button><button id="bRec" class="hud-art-btn"><img class="hud-art" src="assets/ui/recruit.webp" alt="" draggable="false"><small>${HF.t('GAME_RECRUIT')}</small></button>
        <button id="bNext" title="${HF.lang() === 'en' ? 'Next idle unit' : 'Siguiente unidad libre'}"><img class="hud-art" src="assets/ui/history.webp" alt="" draggable="false"></button>
        <button id="bUndo">↩<small>${HF.t('GAME_UNDO')}</small></button><button id="bEnd" class="pri">⏭<small>${HF.t('GAME_END')}</small></button>
      </div>
      <div class="tip hidden" id="tip"></div></div>`;
    const q = s => el.querySelector(s);
    // La barra de recursos se delega UNA vez: su innerHTML se reescribe en cada
    // hud(), así que atar el onclick dentro de un setTimeout tras cada pintado
    // dejaba clics perdidos (o caían en un nodo ya sustituido). Delegando en el
    // contenedor, cualquier chip —presente o futuro— abre el detalle.
    q('#res').addEventListener('click', e => {
      const chip = e.target && e.target.closest ? e.target.closest('.res-clickable') : null;
      e.preventDefault();
      e.stopPropagation();
      // El chip de convoyes tiene su propia ventana: no es un recurso.
      if (chip && chip.id === 'hudCars') { caravanModal(); return; }
      // Mismo ámbito que la barra: si hay una provincia seleccionada, el
      // detalle es de esa provincia (antes abría siempre el total de la
      // facción y los números no coincidían con los de arriba).
      if (showResourceDetail(chip && chip.dataset ? chip.dataset.res : 'gold', !(st.prov >= 0)) && HF.banter) {
        HF.banter.noteDiscovery(g, 'resourcesViewed');
      }
    });
    const st = { sel: -1, opts: new Map(), pending: null, drawer: null, busy: false, focus: -1, evPtr: g.events.length, bubbles: [] };
    cur = { g, st, playerSeat: () => P, objectiveText: () => goalText(g) };
    // Contrato para la telemetría (js/telemetry.js): si el runtime revienta,
    // el interceptor llama a serialize() para volcar una copia de emergencia.
    G.gameEngine = {
      get state() { return g; },
      get turn() { return g.turn; },
      serialize: () => HF.serialize(g),
      // Diagnóstico de la IA para copiar desde la consola del navegador.
      aiReport: (seat) => (HF.aiReport ? HF.aiReport(g, seat == null ? P : seat) : null)
    };
    const board = new HF.Board(q('#cv'), {});
    board.colors = g.f.map(f => f.color);
    board.bubbles = st.bubbles;
    board.game = g;
    board.mode = 'play';
    board.startAnim();
    if (HF.bgm) { HF.bgm.start(); HF.bgm.update(g); }
    cur.board = board; HF.cur = () => cur;
    if (HF.replays) HF.replays.init(g);
    if (HF.banter) {
      HF.banter.init(g);
      HF.banter.recordMap(g);
    }
    // Inicializar sistema de tutorial-sugerencias
    if (HF.tutorialSugerencias) {
      HF.tutorialSugerencias.init({ autoActivate: true }).catch(e => console.warn('Init error:', e));
    }
    let discoveryTimer = null;
    if (g.online && HF.banter) {
      discoveryTimer = setInterval(() => {
        if (g.over) { clearInterval(discoveryTimer); discoveryTimer = null; return; }
        HF.banter.triggerDiscoveries(g);
      }, 2200);
    }

    // Abrir panel de gestión de veteranos si hay unidades con XP >= 75
    const veterans = HF.checkVeterans(g, P);
    if (veterans.length > 0 && g.cur === P && !g.over) {
      veteranModal(g, P);
    }

    function nextIdleUnit(g) {
      // Solo unidades con las DOS acciones intactas: mover y atacar.
      const list = g.cells.filter(c => c && c.u && c.u.owner === P && c.u.mv > 0 && c.u.at > 0);
      if (!list.length) {
        HF.toast(HF.lang() === 'en' ? 'No units with both actions' : 'No hay unidades con las dos acciones libres', 1800);
        return;
      }
      let idx = 0;
      if (st.sel >= 0) {
        const cur = list.findIndex(c => c.i === st.sel);
        if (cur >= 0 && cur < list.length - 1) idx = cur + 1;
      }
      const cell = list[idx];
      // Igual que el toque normal: seleccionar, describir y refrescar; antes
      // solo se movia la camara y la unidad nunca quedaba realmente activa.
      select(cell.i);
      renderInfo(cell.i, ` · alcance ${st.opts.size} acciones`);
      board.centerOn(cell.i);
      refresh();
      HF.sfx('click');
    }

    const sync = () => {
  console.log('sync - fog:', g.fog, 'fogMap before:', board.fogMap, 'g.fogMap:', g.fogMap);
  board.cells = g.cells;
  board.R = g.R;
  HF.updateFog(g);
  board.fogMap = g.fog === 'NONE' ? null : g.fogMap;
  console.log('sync - fogMap after:', board.fogMap);
};
    const info = t => { q('#info').innerHTML = t; };
    const fmt = n => (n >= 0 ? '+' : '') + n;

    function hud() {
      const f = g.f[P], fc = st.focus >= 0 ? g.cells[st.focus] : null;
      const provs = HF.provinces(g, f);
      let prov = fc && (fc.o === P || (fc.u && fc.u.owner === P)) && provs.length > 1 ? HF.provOf(g, f, fc) : null;
      if (prov != null && prov < 0) prov = null;
      st.prov = prov;   // ámbito que muestra la barra (lo usa el clic del detalle)
      const pv = HF.preview(g, f, prov), sk = HF.stockFor(g, f, prov);
      const trs = HF.tradeRoutes(g, f);
      const trL = trs.filter(r => r.kind === 'land').length, trS = trs.filter(r => r.kind === 'sea').length;
      const season = HF.season(g), SICON = ['🌸', '☀️', '🍂', '❄️'];
      q('#turn').innerHTML = HF.crestHTML(f.crest, 18, 'hud-crest') + ' T' + g.turn + ' ' + (SICON[season] || '');
      q('#turn').title = HF.seasonName(season);
      q('#res').title = prov != null ? 'Provincia seleccionada' : '';
      const loan = pv.loan || 0, upGold = pv.upkeepGold + loan, upFood = pv.upkeep;
      // Total real de la facción (el HUD de una provincia seleccionada muestra
      // solo esa provincia; el déficit se calcula con todo).
      const totalUpGold = HF.upkeepOf(g, f, 'upGold', null), totalUpFood = HF.upkeepOf(g, f, 'up', null);
      // Desglose del ejército para el tooltip: la barra enseña la SUMA, no el
      // coste de la última unidad (el coste por unidad está en su ficha).
      let detail = '';
      if (prov == null) {
        const bt = {};
        for (const c of g.cells) if (c && c.u && c.u.owner === P) { const k = c.u.type + ' N' + c.u.tier; bt[k] = (bt[k] || 0) + 1; }
        detail = Object.keys(bt).map(k => bt[k] + '× ' + k).join(' + ');
      }
      q('#res').innerHTML = (prov != null ? '<span>📍</span>' : '') +
        `<span class="res-clickable" data-res="gold" title="Ingreso bruto +${pv.inc.gold} · mantenimiento −${pv.upkeepGold}${loan ? ` · préstamo −${loan}` : ''}${detail ? ` · ${detail}` : ''} · TOTAL facción: mantenimiento −${totalUpGold} (click para ver detalle)">${resIco('gold')}${sk.gold}<i class="pos">+${pv.inc.gold}</i><small class="upk" id="upkGold">−${upGold}</small></span>` +
        `<span class="res-clickable" data-res="food" title="Ingreso bruto +${pv.inc.food} · mantenimiento −${pv.upkeep}${detail ? ` · ${detail}` : ''} · TOTAL facción: mantenimiento −${totalUpFood} (click para ver detalle)">${resIco('food')}${sk.food}<i class="pos">+${pv.inc.food}</i><small class="upk" id="upkFood">−${upFood}</small></span>` +
        `<span class="res-clickable" data-res="wood" title="Madera disponible · ingreso +${pv.inc.wood} (click para ver detalle)">${resIco('wood')}${sk.wood}${pv.inc.wood ? `<i class="pos">+${pv.inc.wood}</i>` : ''}</span>` +
        crisisChip();
      // Cuando el mantenimiento cambia de verdad (reclutar, fusionar, perder
      // una unidad, cambiar de provincia...) el chip parpadea en ámbar para que
      // el cambio no pase desapercibido en la barra superior.
      const bump = (id, key, val) => {
        const el = q('#' + id);
        if (!el) return;
        if (st.upk && st.upk[key] !== val) { el.classList.add('bump'); setTimeout(() => el.classList.remove('bump'), 1200); }
      };
      bump('upkGold', 'gold', upGold); bump('upkFood', 'food', upFood);
      st.upk = { gold: upGold, food: upFood };
      const onlineV5 = !!(g.online && HF.online && HF.online.room() &&
        Number((HF.online.room().setup_json || {}).turns_version) === 5);
      q('#bUndo').disabled = onlineV5 || !HF.canUndo(g);
      if (onlineV5) q('#bUndo').title = HF.lang() === 'en'
        ? 'Undo is unavailable in online matches' : 'Deshacer no está disponible en partidas online';
      q('#bEnd').disabled = st.busy || !!g.over;
    }
    function overlay() {
      board.over = new Map(); board.sel = st.sel;
      if (st.pending) for (const i of st.pending.cells) board.over.set(i, { fill: 'rgba(74,222,128,.35)', stroke: '#4ade80' });
      else if (st.sel >= 0) {
        for (const [i, o] of st.opts) {
          if (!HF.visible(g, i) && o.k !== 'move' && o.k !== 'chop' && o.k !== 'fuse') { }
          if (o.k === 'move') board.over.set(i, { fill: 'rgba(74,222,128,.04)', stroke: 'rgba(74,222,128,.12)' });
          else if (o.k === 'chop') board.over.set(i, { fill: 'rgba(74,222,128,.35)', stroke: '#4ade80', label: '+🧱' });
          else if (o.k === 'fuse') board.over.set(i, { fill: 'rgba(59,130,246,.45)', stroke: '#60a5fa', label: '+FUSIÓN' });
          else if (o.k === 'board') board.over.set(i, { fill: 'rgba(56,189,248,.45)', stroke: '#38bdf8', label: '⚓' });
          else if (o.k === 'atk') board.over.set(i, o.lastStand ? { fill: 'rgba(59,130,246,.45)', stroke: '#60a5fa', label: `🛡${o.D}` } : o.ok ? { fill: 'rgba(250,204,21,.38)', stroke: '#facc15', label: `⚔${o.A}${o.A > o.D ? '>' : '≥'}${o.D}` } : { fill: 'rgba(127,29,29,.55)', stroke: '#b91c1c', label: `🔒${o.D}` });
          else if (o.k === 'shoot' || o.k === 'siege') board.over.set(i, { fill: 'rgba(249,115,22,.45)', stroke: '#fb923c', label: o.k === 'shoot' ? '🏹' : '💣' });
          else if (o.k === 'trap') board.over.set(i, { fill: 'rgba(168,85,247,.45)', stroke: '#c084fc', label: '🪤' });
          else if (o.k === 'fire') board.over.set(i, { fill: 'rgba(239,68,68,.5)', stroke: '#f87171', label: '🔥' });
          else if (o.k === 'takeover') board.over.set(i, { fill: 'rgba(234,179,8,.45)', stroke: '#fde047', label: '💰' });
          else if (o.k === 'pack_camp') board.over.set(i, { fill: 'rgba(34,197,94,.4)', stroke: '#4ade80', label: '⛺↩' });
          else if (o.k === 'raid') { const ic = o.res === 'food' ? '🌾' : o.res === 'wood' ? '🪵' : '💰'; board.over.set(i, { fill: 'rgba(234,179,8,.5)', stroke: '#fde047', label: `${ic}${o.loot || 0}` }); }
          else if (o.k === 'wonder') board.over.set(i, { fill: 'rgba(234,179,8,.5)', stroke: '#fde047', label: '🏛' });
          if (o.alt && o.alt.length) {
            const icon = { trap: '🪤', fire: '🔥', takeover: '💰', raid: '💰' };
            const cur = board.over.get(i);
            if (cur) cur.label = (cur.label || '') + o.alt.map(a => icon[a.k] || '+').join('');
          }
        }
      }
      board.draw();
    }
    let onlineResultShown = false;
    function refresh(onlineConfirmed) {
      if (g.online) g.cur = P;
      sync(); hud(); overlay();
      if (HF.replays) HF.replays.touch(g);
      if (HF.bgm && !onlineResultShown) HF.bgm.update(g);
      // Pánico logístico al empezar un turno en déficit (una vez por turno).
      if (HF.banter && g.f[P] && g.f[P].deficit && g._banterPanicTurn !== g.turn) {
        g._banterPanicTurn = g.turn;
        HF.banter.triggerSupplyPanic(g);
      }
      if (HF.banter) HF.banter.triggerDiscoveries(g);
      if (onlineConfirmed && !onlineResultShown) {
        const result = HF.onlineResult(g, P);
        if (result) {
          onlineResultShown = true;
          showEnd(result);
        }
      }
      crisisRender();
    }
    // ---------- Fase 2: tutorial-crisis (primera partida, turnos 1-3) ----------
    // Economía siempre visible (HUD: reservas + ingresos + ratio de banca de
    // madera) y panel corto que guía: escasez -> tomar madera -> venderla en
    // la banca de la capital -> deuda. Saltable; no toca reglas ni ratios.
    const crisisEn = () => HF.lang && HF.lang() === 'en';
    function crisisChip() {
      if (!HF.tutorialCrisis) return '';
      const cr = HF.tutorialCrisis(g, P);
      if (!cr.active) return '';
      const en = crisisEn();
      return cr.woodRate
        ? `<span title="${en ? 'Bank: scarce wood sells dear' : 'Banca: la madera escasa se vende cara'}">🏦🪵1→${Math.round(cr.woodRate * 10) / 10}💰</span>`
        : `<span title="${en ? 'No wood income: the bank does not quote wood yet' : 'Sin ingreso de madera: la banca aún no la cotiza'}">🏦🪵—</span>`;
    }
    function crisisRender() {
      const wrap = q('.boardwrap');
      if (!wrap || !HF.tutorialCrisis) return;
      let panel = wrap.querySelector('#hfCrisis');
      const cr = HF.tutorialCrisis(g, P);
      if (!cr.active || st.crisisDismissed) { if (panel) panel.remove(); return; }
      const en = crisisEn();
      const inc = cr.income, sk = cr.stock;
      const eco = `💰${sk.gold} (+${inc.gold}) · 🌾${sk.food} (+${inc.food}) · 🪵${sk.wood} (+${inc.wood})` +
        (cr.woodRate ? ` · 🏦 1🪵→${Math.round(cr.woodRate * 10) / 10}💰` : (en ? ' · 🏦 wood not quoted yet' : ' · 🏦 madera sin cotizar'));
      let title, body, target = -1;
      if (cr.step === 'capture-wood') {
        title = en ? 'Crisis: wood is scarce' : 'Crisis: falta madera';
        body = en
          ? `You produce 💰+${inc.gold} and 🌾+${inc.food}, but 🪵+0: the bank does not even quote wood. What is scarce sells dear — take the marked 🪵 hex with your unit.`
          : `Produces 💰+${inc.gold} y 🌾+${inc.food}, pero 🪵+0: la banca ni cotiza la madera. Lo escaso se vende caro: toma la casilla 🪵 marcada con tu unidad.`;
        target = cr.woodCellIdx;
      } else if (cr.step === 'sell-wood') {
        title = en ? 'Now sell the scarce wood' : 'Ahora vende la madera escasa';
        body = en
          ? `Wood income is only 🪵+${inc.wood} against 💰+${inc.gold}, so the bank pays dear: 10🪵 → ${cr.sell10Gold}💰 (or ${cr.sell10Food}🌾). Tap your capital → 🏦 Bank → give 10 wood, get gold.`
          : `Solo ingresas 🪵+${inc.wood} frente a 💰+${inc.gold}: la banca paga caro, 10🪵 → ${cr.sell10Gold}💰 (o ${cr.sell10Food}🌾). Toca tu capital → 🏦 Banca → entrega 10 de madera y recibe oro.`;
        target = cr.capitalIdx;
      } else {
        const sale = cr.lastSale || {};
        title = en ? 'That is Federati' : 'Eso es Federati';
        body = (en
          ? `You sold ${sale.qty}🪵 for ${sale.getQty}${sale.get === 'food' ? '🌾' : '💰'}: scarcity paid. It looks like a combat game; it is resources and debt. `
          : `Vendiste ${sale.qty}🪵 por ${sale.getQty}${sale.get === 'food' ? '🌾' : '💰'}: la escasez pagó. Parece de combate; es de recursos y deuda. `) +
          (cr.hasLoan
            ? (en ? 'Your loan is running: grow faster than its cost.' : 'Tu empréstito corre: crece más rápido que su coste.')
            : (en
              ? `Short of gold? In the capital bank, a loan gives +${cr.loanTerms.amount}💰 now and costs ${cr.loanTerms.perTurn}/turn for ${cr.loanTerms.turns} turns — debt to grow, not free money.`
              : `¿Falta oro? En la banca de la capital, el empréstito da +${cr.loanTerms.amount}💰 ahora y cuesta ${cr.loanTerms.perTurn}/turno durante ${cr.loanTerms.turns} turnos: deuda para crecer, no dinero gratis.`));
        target = cr.capitalIdx;
      }
      if (!panel) {
        panel = document.createElement('div');
        panel.id = 'hfCrisis';
        panel.style.cssText = 'position:absolute;left:8px;top:8px;z-index:5;max-width:min(340px,calc(100% - 64px));background:rgba(13,23,48,.92);border:1px solid rgba(245,185,66,.55);border-radius:14px;padding:9px 11px;color:#F4EFEA;font-size:13px;line-height:1.35;box-shadow:0 8px 24px rgba(10,15,29,.35)';
        wrap.appendChild(panel);
      }
      panel.innerHTML = `<b>🏦 ${title}</b> <span style="opacity:.65">(${cr.turn}/3)</span>` +
        `<div style="margin:3px 0;font-size:12px;opacity:.9">${eco}</div><div>${body}</div>` +
        `<div style="display:flex;gap:6px;margin-top:7px">` +
        `<button id="crisisHide" style="flex:1;padding:5px">${en ? 'Continue without guide' : 'Seguir sin guía'}</button>` +
        `<button id="crisisSkip" style="flex:1;padding:5px">${en ? 'Skip tutorial' : 'Saltar tutorial'}</button></div>`;
      panel.querySelector('#crisisHide').onclick = () => { st.crisisDismissed = true; panel.remove(); };
      panel.querySelector('#crisisSkip').onclick = () => {
        const s2 = HF.settings ? HF.settings() : {}; s2.showIntroCrawl = false;
        if (HF.store) { HF.store.set('settings', s2); HF.store.del('session_first_contact'); }
        if (HF.telemetry) HF.telemetry.reportEvent('cerro_o_salto_intro');
        panel.remove(); HF.go('hub');
      };
      // Resalte del objetivo + burbuja al cambiar de paso (sistema nativo).
      if (target >= 0 && board.over) {
        board.over.set(target, { fill: 'rgba(245,185,66,.45)', stroke: '#F5B942', label: cr.step === 'capture-wood' ? '🪵' : '🏦' });
        board.draw();
      }
      if (st.crisisStepShown !== cr.step && target >= 0 && HF.bubbleAt) {
        st.crisisStepShown = cr.step;
        HF.bubbleAt(g, target, title, 'tutorial', 999);
      }
    }
    function clearSel() { st.sel = -1; st.opts = new Map();
      if (HF.tutorialEvaluator && HF.tutorialEvaluator.setSelectedCell) HF.tutorialEvaluator.setSelectedCell(-1);
      if (HF.tutorialEvaluator && HF.tutorialEvaluator.invalidate) HF.tutorialEvaluator.invalidate();
      if (HF.tutorialSugerencias && HF.tutorialSugerencias.evaluateAndShow) HF.tutorialSugerencias.evaluateAndShow(g);
    }
    function select(i) { st.sel = i; st.focus = i; st.opts = HF.options(g, i); st.pending = null; closeDrawer();
      if (HF.tutorialEvaluator && HF.tutorialEvaluator.setSelectedCell) HF.tutorialEvaluator.setSelectedCell(i);
      if (HF.tutorialEvaluator && HF.tutorialEvaluator.invalidate) HF.tutorialEvaluator.invalidate();
      if (HF.tutorialSugerencias && HF.tutorialSugerencias.evaluateAndShow) HF.tutorialSugerencias.evaluateAndShow(g);
    }

    function startBubbles() {
      if (!st.bubbles.length || st.anim) return;
      st.anim = true; let last = performance.now();
      const loop = t => {
        const dt = (t - last) / 1000; last = t;
        // En segundo plano las burbujas se congelan en vez de caducar sin verse.
        if (HF.runtimePaused) { requestAnimationFrame(loop); return; }
        for (const b of st.bubbles) b.life -= dt;
        for (let k = st.bubbles.length - 1; k >= 0; k--) if (st.bubbles[k].life <= 0) st.bubbles.splice(k, 1);
        board.draw();
        if (st.bubbles.length && cur && cur.g === g) requestAnimationFrame(loop); else st.anim = false;
      };
      requestAnimationFrame(loop);
    }
    // El motor de banter empuja burbujas por aquí (no conoce el estado interno).
    // Las burbujas de tipo 'tutorial' son persistentes (vida muy larga) hasta que
    // el jugador hace clic en el tablero.
    HF.bubbleAt = (gg, i, txt, kind, life) => {
      if (!cur || cur.g !== gg || gg.over) return;
      const l = kind === 'tutorial' ? (life || 999) : (life || 3);
      st.bubbles.push({ i, txt, kind: kind || 'ally', life: l, lifeMax: l, born: performance.now() });
      if (kind !== 'tutorial' && st.bubbles.length > 12) st.bubbles.shift();
      startBubbles();
    };

    // Borra todas las burbujas de tutorial (se llama al hacer clic en el tablero).
    // MUTAR EN SITIO: board.bubbles === st.bubbles (mismo array, game.js:114).
    // Reasignar rompería la referencia y las burbujas dejarían de renderizar.
    HF.clearTutorialBubbles = () => {
      if (!st || !st.bubbles) return;
      for (let k = st.bubbles.length - 1; k >= 0; k--) if (st.bubbles[k].kind === 'tutorial') st.bubbles.splice(k, 1);
    };

    function pumpEvents() {
      for (; st.evPtr < g.events.length; st.evPtr++) {
        const e = g.events[st.evPtr];
        if (e.i == null || !HF.visible(g, e.i)) { if (e.i == null) HF.toast(e.txt, 2800); continue; }
        st.bubbles.push({ i: e.i, txt: e.txt, kind: e.kind, life: 3, lifeMax: 3, born: performance.now() });
      }
      startBubbles();
    }

    function describe(i) {
      const c = g.cells[i];
      if (!HF.visible(g, i) && g.fogMap[i] === 0) return 'Territorio inexplorado';
      let t = `${HF.TNAME[c.t]}${c.b ? ' · ' + HF.BICON[c.b] + (c.city || HF.BNAME[c.b]) : ''}${c.res ? ' · ' + ['', 'Oro', 'Trigo', 'Madera'][c.res] : ''}`;
      if (c.br) t += ' · 🌉 puente';
      t += c.o >= 0 ? ` · ${HF.crestHTML(g.f[c.o].crest, 16)} ${HF.esc(g.f[c.o].name)}${(c.sup && c.iso !== g.turn) ? '' : ' · AISLADO'}` : ' · Neutral';
      if (c.u && (c.u.owner === P || HF.visible(g, i))) {
        const uname = c.u.name || HF.UNITS[c.u.type]?.name || c.u.type;
        const st = HF.unitStats(g, c.u.type, c.u.tier, c.u.owner);
        const v = c.u.vet || { atk: 0, def: 0, mv: 0 };
        const effAtk = (st.atk || 0) + (v.atk || 0);
        const effDef = (st.def || 0) + (v.def || 0);
        const effMv  = (st.move || 0) + (v.mv || 0);
        t += ` · ${HF.UNITS[c.u.type]?.icon || ''}${uname} N${c.u.tier} ⚔️${effAtk} 🛡️${effDef} 🥾${effMv}`;
      }
      if (c.u && c.u.owner === P) t += ` · 👣${c.u.mv > 0 ? '✔' : '✖'} ⚔${c.u.at > 0 ? '✔' : '✖'}`;
      if (c.u && c.u.owner === P && HF.unitRange) t += ` · alcance ${HF.unitRange(g, c.u, c)}`;
      if (c.u && c.u.owner === P && c.u.type === 'ENG' && HF.CFG.engineer) {
        t += ` · 🎒 ${HF.t('SUPPLY_CARGO')} ${c.u.supply | 0}/${HF.CFG.engineer.supplyTurns}`;
      }
      if (c.u && c.u.owner === P) {
        const D = HF.UNITS[c.u.type], k = Math.min(c.u.tier, D.up.length) - 1;
        // Fase 3: lectura centralizada (HF.unitUpkeep aplica inflación; sin doble aplicación)
        t += ` · paga ${costIcon('gold')}${HF.unitUpkeep(g.f[P], c.u, 'upGold')} ${costIcon('food')}${HF.unitUpkeep(g.f[P], c.u, 'up')}`;
      }
      if (c.u && c.u.cargo && (c.u.owner === P || HF.visible(g, i))) { const k = c.u.cargo; const cname = k.name || HF.UNITS[k.type]?.name || k.type; t += ` · ⚓ lleva ${HF.UNITS[k.type]?.icon || ''}${cname} N${k.tier}${c.u.owner === P ? ' 👣' + (k.mv > 0 ? '✔' : '✖') : ''}`; }
      if (c.wonder) t += ` · 🏛 Pirámide${c.o >= 0 ? ' ' + (g.f[c.o].wonderTurns || 0) + '/' + HF.CFG.doctrine.wonderStandTurns : ''}`;
      if (c.burn > 0) t += ` · 🕳 cenizas ${c.burn}`;
      if (c.fire > 0) t += ` · 🔥 arde ${c.fire}`;
      if (c.trap === 0) t += ' · 🪤 trampa propia';
      // Convoyes: se anuncian al tocar su hexágono para que se vea el botín y
      // que es un objetivo saqueable, no decoración.
      const cars = HF.caravansAt ? HF.caravansAt(g, i) : [];
      for (const car of cars) {
        // No se revela tráfico rival en zona sin explorar.
        if (car.owner !== P) {
          const shown = car.owner === -1
            ? (g.fog === 'NONE' || (g.fogMap && g.fogMap[i] >= 1))
            : HF.visible(g, i);
          if (!shown) continue;
        }
        const who = car.owner === -1 ? 'neutral' : (g.f[car.owner] ? HF.esc(g.f[car.owner].name) : 'rival');
        const kind = car.kind === 'sea' ? 'urca' : car.kind === 'cargo' ? 'urca de carga' : 'carreta';
        const loot = car.kind === 'cargo'
          ? (({ gold: '💰', food: '🌾', wood: '🪵' }[car.cargo.res] || '📦') + car.cargo.qty)
          : ('💰' + Math.max(0, car.gold | 0));
        t += ` · ${car.kind === 'sea' ? '⛵' : '🐫'} Convoy ${who} (${kind}) ${loot}`;
        if (car.owner !== P) t += ' · 💥 saqueable';
      }
      if (c.cap && c.b === B.CIUDAD && c.o === P && g.f[P].loan) t += ` · 💳 deuda ${g.f[P].loan.turns} turnos`;
      return t;
    }

    // Panel contextual: describe la casilla y abre la banca en la capital.
    function renderInfo(i, extra) {
      const c = g.cells[i], canBank = !!(c && c.cap && c.b === B.CIUDAD && c.o === P && g.cur === P && !g.over);
      const unitVisible = c && c.u && (c.u.owner === P || HF.visible(g, i));
      const bd = c && (unitVisible || (c.b && HF.BDEF[c.b])) ? HF.defenseBreakdown(g, i) : null;
      const canCargo = !!(c && c.o === P && HF.cargoDests && HF.cargoDests(g, g.f[P], i).length);
      const E = HF.CFG.engineer;
      const myEng = !!(c && c.u && c.u.owner === P && c.u.type === 'ENG' && g.cur === P && !g.over);
      const canBridge = !!(myEng && !c.br && !c.b && E && E.bridge.terrains.indexOf(c.t) >= 0 &&
        (c.o === P || c.o === -1) && c.u.at > 0);
      const canUnbridge = !!(myEng && c.br && c.u.at > 0);
      const myUnit = !!(c && c.u && c.u.owner === P && g.cur === P && !g.over);
      q('#info').innerHTML = describe(i) + (extra || '') +
        (bd && bd.parts.length ? `<div class="defbreak">🛡 <b>${bd.total}</b> · ${HF.esc(bd.detail)}</div>` : '') +
        (canBank ? ` <button class="loanbtn" id="bankBtn" title="Banca de la capital">🏦 Banca</button>` : '') +
        (canCargo ? ` <button class="loanbtn" id="cargoBtn">⛵ Enviar carga</button>` : '') +
        (canBridge ? ` <button class="loanbtn" id="bridgeBtn">🌉 ${HF.t('BRIDGE_BUILD')}</button>` : '') +
        (canUnbridge ? ` <button class="loanbtn" id="unbridgeBtn">💥 ${HF.t('BRIDGE_DEMOLISH')}</button>` : '') +
        (myUnit ? ` <button class="loanbtn" id="delUnitBtn" style="background:#7f1d1d;color:#fff;border-color:#991b1b">🗑️ Eliminar unidad</button>` : '');
      const cb = q('#info #cargoBtn');
      if (cb) cb.onclick = e => { e.stopPropagation(); cargoModal(i); };
      const bb = q('#info #bankBtn');
      if (bb) bb.onclick = e => { e.stopPropagation(); bankModal(i); };
      const brb = q('#info #bridgeBtn');
      if (brb) brb.onclick = e => { e.stopPropagation(); act(i, i, 'bridge'); };
      const ub = q('#info #unbridgeBtn');
      if (ub) ub.onclick = e => { e.stopPropagation(); act(i, i, 'unbridge'); };
      const db = q('#info #delUnitBtn');
      if (db) db.onclick = e => { e.stopPropagation(); deleteUnit(i); };
    }

    function deleteUnit(ci) {
      const f = g.f[P], c = g.cells[ci];
      if (!c || !c.u || c.u.owner !== P || g.over) return;

      // En línea con v5: enviar acción remota para que el anfitrión la aplique.
      const room = g.online && HF.online.room && HF.online.room();
      if (g.online && Number(room && room.setup_json && room.setup_json.turns_version) === 5) {
        sendOnlineAction({ k: 'delete', ci: ci });
        return;
      }

      const u = c.u;
      // Snap para poder deshacer
      if (f.human && !g.noReplay) HF.snap(g);
      // Si lleva cargo, soltar la unidad transportada (se queda en la casilla)
      if (u.cargo) {
        const cargo = u.cargo;
        c.u = null;
        // El barco desaparece, el carga queda en la misma casilla
        g.cells[ci].u = cargo;
        cargo.mv = 0;
        // Ajustar owner si es necesario (el carga era del mismo dueño)
      } else {
        c.u = null;
      }
      HF.sfx('click');
      HF.toast('Unidad eliminada');
      clearSel();
      renderInfo(ci);
      refresh();
    }

    // Banca de la capital: intercambio de los 3 recursos + empréstito.
    function bankModal(ci) {
      const f = g.f[P], c = g.cells[ci];
      if (!f || !c || !c.cap || c.b !== B.CIUDAD || c.o !== P || g.cur !== P || g.over) return;
      const inc = HF.income(g, f, null);
      const comp = HF.provOf(g, f, c);
      const st = HF.stockFor(g, f, comp);
      const canLoan = !f.loan;
      HF.modal(`<h3>🏦 Banca</h3>
        <div class="small">Producción: 💰${inc.gold} · 🌾${inc.food} · 🪵${inc.wood} por turno</div>
        <div class="card" style="margin:10px 0">
          <div class="row"><b class="grow">Cambiar recursos</b></div>
          <div style="display:flex;flex-wrap:wrap;gap:8px;margin:8px 0">
            <div style="flex:1 1 200px;min-width:0;display:flex;flex-direction:column;gap:4px">
              <div style="font-size:0.75em;color:#888">Entrego</div>
              <div style="display:flex;gap:4px">
                <button type="button" class="bank-give" data-res="gold" style="flex:1 1 0;min-width:0;padding:8px 2px;font-size:0.85em;white-space:nowrap;border:2px solid #444;background:#24243e;color:#fff;border-radius:5px;cursor:pointer;font-weight:700">💰 Oro</button>
                <button type="button" class="bank-give" data-res="food" style="flex:1 1 0;min-width:0;padding:8px 2px;font-size:0.85em;white-space:nowrap;border:2px solid #444;background:#24243e;color:#fff;border-radius:5px;cursor:pointer;font-weight:700">🌾 Comida</button>
                <button type="button" class="bank-give" data-res="wood" style="flex:1 1 0;min-width:0;padding:8px 2px;font-size:0.85em;white-space:nowrap;border:2px solid #444;background:#24243e;color:#fff;border-radius:5px;cursor:pointer;font-weight:700">🪵 Madera</button>
              </div>
            </div>
            <div style="flex:1 1 200px;min-width:0;display:flex;flex-direction:column;gap:4px">
              <div style="font-size:0.75em;color:#888">Recibo</div>
              <div style="display:flex;gap:4px">
                <button type="button" class="bank-get" data-res="food" style="flex:1 1 0;min-width:0;padding:8px 2px;font-size:0.85em;white-space:nowrap;border:2px solid #444;background:#24243e;color:#fff;border-radius:5px;cursor:pointer;font-weight:700">🌾 Comida</button>
                <button type="button" class="bank-get" data-res="wood" style="flex:1 1 0;min-width:0;padding:8px 2px;font-size:0.85em;white-space:nowrap;border:2px solid #444;background:#24243e;color:#fff;border-radius:5px;cursor:pointer;font-weight:700">🪵 Madera</button>
                <button type="button" class="bank-get" data-res="gold" style="flex:1 1 0;min-width:0;padding:8px 2px;font-size:0.85em;white-space:nowrap;border:2px solid #444;background:#24243e;color:#fff;border-radius:5px;cursor:pointer;font-weight:700">💰 Oro</button>
              </div>
            </div>
          </div>
          <div style="display:flex;align-items:stretch;gap:8px;margin-top:6px">
            <label class="small" style="display:flex;align-items:center;gap:6px;flex:1 1 auto;min-width:0">Cantidad que entrego:
              <input id="bankQty" type="number" min="1" step="1" value="50" inputmode="numeric" style="width:90px;flex:0 1 90px;min-width:64px">
            </label>
            <button id="bankOk" class="pri" style="flex:0 0 auto;min-width:104px;padding:10px 14px;font-weight:700" disabled>Cambiar</button>
          </div>
          <div id="bankQuote" class="small" style="margin-top:6px"></div>
          <div id="bankHave" class="small">Tesorería de la capital: 💰${st.gold} · 🌾${st.food} · 🪵${st.wood}</div>
        </div>
        ${canLoan ? `<button id="bankLoan" class="loanbtn" style="width:100%">${costIcon('gold')} Solicitar empréstito</button>` : `<div class="dim small">Préstamo activo: ${f.loan.turns} turnos · ${f.loan.perTurn}/turno</div>`}
        <br><button id="bankClose" class="big" style="width:100%">Cerrar</button>`, m => {
        let giveRes = null, getRes = null;
        // Tutorial-crisis: la venta guiada viene preseleccionada (10🪵 → oro);
        // el jugador puede cambiarla, solo se le ahorra buscar los botones.
        const crSell = HF.tutorialCrisis && HF.tutorialCrisis(g, P).step === 'sell-wood';
        const inp = m.querySelector('#bankQty');
        const quote = m.querySelector('#bankQuote');
        const ok = m.querySelector('#bankOk');
        const RN = { gold: 'oro', food: 'comida', wood: 'madera' };
        const ICON = { gold: '💰', food: '🌾', wood: '🪵' };
        const fmt = n => String(Math.round(n * 1000) / 1000);
        const setSel = (cls, res, active) => {
          m.querySelectorAll(`.${cls}`).forEach(b => {
            const isActive = b.dataset.res === res;
            b.style.borderColor = isActive && active ? '#fbbf24' : '#444';
            b.style.background = isActive && active ? '#3a3a6e' : '#24243e';
          });
        };
        const paint = () => {
          if (!giveRes || !getRes || giveRes === getRes) {
            quote.innerHTML = 'Selecciona un recurso para entregar y otro distinto para recibir.';
            ok.disabled = true;
            return;
          }
          // Cantidad ÚNICA: siempre lo que ENTREGA, en los tres sentidos.
          const qty = Math.max(1, Math.floor(+inp.value || 0));
          const q = HF.bankTradeQuote ? HF.bankTradeQuote(g, f, giveRes, getRes, qty) : null;
          if (!q) {
            const falta = giveRes !== 'gold' && !HF.bankQuote(g, f, giveRes) ? giveRes : getRes;
            quote.innerHTML = `No produces ${RN[falta]}: no se puede hacer este intercambio.`;
            ok.disabled = true;
            return;
          }
          const have = st[giveRes] || 0;
          quote.innerHTML = `Entrego <b>${qty} ${ICON[giveRes]}${RN[giveRes]}</b> → recibo <b>${q.getQty} ${ICON[getRes]}${RN[getRes]}</b>` +
            (have < qty ? ` <span class="neg">(solo tienes ${have})</span>` : '') +
            (q.getQty <= 0 ? ' <span class="neg">(insuficiente para recibir 1)</span>' : '');
          ok.disabled = have < qty || q.getQty <= 0;
        };
        m.querySelectorAll('.bank-give').forEach(b => {
          b.onclick = () => { giveRes = b.dataset.res; setSel('bank-give', giveRes, true); paint(); };
        });
        m.querySelectorAll('.bank-get').forEach(b => {
          b.onclick = () => { getRes = b.dataset.res; setSel('bank-get', getRes, true); paint(); };
        });
        inp.oninput = paint;
        if (crSell) { giveRes = 'wood'; getRes = 'gold'; inp.value = 10; setSel('bank-give', giveRes, true); setSel('bank-get', getRes, true); }
        paint();
        ok.onclick = () => {
          const qty = Math.max(1, Math.floor(+inp.value || 0));
          // En línea v5: se envía como acción remota; el host valida y aplica.
          const room = g.online && HF.online.room && HF.online.room();
          if (g.online && Number(room && room.setup_json && room.setup_json.turns_version) === 5) {
            HF.closeModal();
            sendOnlineAction({ k: 'bank', ci: ci, give: giveRes, get: getRes, qty: qty });
            return;
          }
          // Toda la banca pasa por el motor (HF.bankTrade): registra en el
          // replayLog también la venta, antes invisible para la repetición.
          const r = HF.bankTrade(g, ci, giveRes, getRes, qty);
          if (!r.ok) { HF.sfx('error'); HF.toast(r.msg); return; }
          HF.toast(`Banca: -${qty} ${ICON[giveRes]}${RN[giveRes]} → +${r.getQty} ${ICON[getRes]}${RN[getRes]}`);
          HF.syncTotals(f);
          HF.sfx('good');
          HF.closeModal();
          refresh();
          renderInfo(ci);
        };
        const loan = m.querySelector('#bankLoan');
        if (loan) loan.onclick = () => {
          const room = g.online && HF.online.room && HF.online.room();
          if (g.online && Number(room && room.setup_json && room.setup_json.turns_version) === 5) {
            HF.closeModal();
            sendOnlineAction({ k: 'loan', ci: ci });
            return;
          }
          const r = HF.loan(g, ci);
          if (!r.ok) { HF.sfx('error'); HF.toast(r.msg); return; }
          HF.sfx('good');
          HF.toast(`Empréstito: +${r.amount} oro · deuda ${r.perTurn}/turno`);
          HF.closeModal();
          refresh();
          renderInfo(ci);
        };
        m.querySelector('#bankClose').onclick = HF.closeModal;
      });
    }

    // Envío manual de carga: de una ciudad/pueblo a una colonia INCOMUNICADA
    // POR TIERRA (campamento costero u otro puerto aislado). Si el destino ya
    // está unido por tierra, se usa la red vial y el mar no tiene sentido.
    function cargoModal(fromIdx) {
      const f = g.f[P], c = g.cells[fromIdx];
      if (!f || !c || !HF.cargoDests) return;
      const dests = HF.cargoDests(g, f, fromIdx);
      if (!dests.length) { HF.sfx('error'); return HF.toast(HF.lang() === 'en' ? 'No isolated port to supply by sea' : 'No hay ningún puerto aislado por tierra al que abastecer'); }
      const comp = c.comp != null ? c.comp : 0;
      const st = (f.stock && f.stock[comp]) || { gold: 0, food: 0, wood: 0 };
      const pn = p => `${p.city || HF.BNAME[p.b] || 'Puerto'} (${p.q},${p.r})${p.b === B.CAMPAMENTO ? ' · campamento' : ''}`;
      HF.modal(`<h3>⛵ Enviar carga</h3>
        <p class="dim small">Origen (${c.q},${c.r}) · disponible: 💰${st.gold} 🌾${st.food} 🪵${st.wood}</p>
        <p class="dim small">Solo aparecen colonias sin conexión terrestre: si hay camino, usa la red vial.</p>
        <label>Puerto de destino</label>
        <select id="ckDst">${dests.map(p => `<option value="${p.i}">${pn(p)}</option>`).join('')}</select>
        <label>Recurso</label>
        <div style="display:flex;gap:6px;margin:6px 0">
          <button type="button" class="ck-res" data-res="gold" style="flex:1;padding:8px;border:2px solid #fbbf24;background:#3a3a6e;color:#fff;border-radius:5px;cursor:pointer;font-weight:700">💰 Oro (${st.gold})</button>
          <button type="button" class="ck-res" data-res="food" style="flex:1 1 0;min-width:0;padding:8px 2px;font-size:0.85em;white-space:nowrap;border:2px solid #444;background:#24243e;color:#fff;border-radius:5px;cursor:pointer;font-weight:700">🌾 Comida (${st.food})</button>
          <button type="button" class="ck-res" data-res="wood" style="flex:1 1 0;min-width:0;padding:8px 2px;font-size:0.85em;white-space:nowrap;border:2px solid #444;background:#24243e;color:#fff;border-radius:5px;cursor:pointer;font-weight:700">🪵 Madera (${st.wood})</button>
        </div>
        <label>Cantidad (máx. 50)</label>
        <input id="ckQty" type="number" min="1" max="50" value="50">
        <div class="row"><button id="ckGo" class="pri grow">Zarpar</button><button id="ckX">Cancelar</button></div>`, m => {
        let ckResSel = 'gold';
        m.querySelectorAll('.ck-res').forEach(b => {
          b.onclick = function () {
            m.querySelectorAll('.ck-res').forEach(x => {
              x.style.borderColor = '#444';
              x.style.background = '#24243e';
            });
            this.style.borderColor = '#fbbf24';
            this.style.background = '#3a3a6e';
            ckResSel = this.dataset.res;
          };
        });
        m.querySelector('#ckX').onclick = HF.closeModal;
        m.querySelector('#ckGo').onclick = () => {
          const dst = +m.querySelector('#ckDst').value;
          const room = g.online && HF.online.room && HF.online.room();
          if (Number(room && room.setup_json && room.setup_json.turns_version) === 5) {
            const action = { k: 'cargo', from: fromIdx, to: dst,
              resource: ckResSel, quantity: +m.querySelector('#ckQty').value };
            HF.closeModal();
            sendOnlineAction(action);
            return;
          }
          const r = HF.sendCargo(g, fromIdx, dst, ckResSel, +m.querySelector('#ckQty').value);
          HF.closeModal();
          if (!r.ok) { HF.sfx('error'); return HF.toast(r.msg); }
          if (HF.banter) HF.banter.noteDiscovery(g, 'cargoSent');
          HF.sfx('good');
          const dest = g.cells[dst] && g.cells[dst].city;
          HF.toast(`⛵ ${r.qty} rumbo a ${dest || 'el puerto'}`);
          refresh(); renderInfo(fromIdx);
        };
      });
    }

    // Panel de gestión de veteranos: unidades con XP ≥ 75, tirada de D3,
// opciones de trade-off (subir un atributo / bajar otro) y ascenso de nivel.
// Abre al inicio de turno si hay veteranos elegibles.
    // Criterio de elegibilidad de veteranos: XP >= 75 (umbral configurable).
    // Con XP en [75, 100) solo "sale" si el dado de 3 caras da 3;
    // con XP >= 100 siempre sale.
    HF.eligibleVeterans = function (g, playerId) {
      const V = HF.CFG.veterancy || {};
      const threshold = V.veteranThreshold != null ? V.veteranThreshold : 75;
      const out = [];
      for (const c of g.cells) {
        if (!c || !c.u || c.u.owner !== playerId) continue;
        const xp = c.u.xp || 0;
        if (xp < threshold) continue;
        if (xp >= 100 || Math.floor(Math.random() * 3) + 1 === 3) out.push(c.i);
      }
      return out;
    };

    function veteranModal(g, playerId, cellIds) {
      const P = playerId;
      const V = HF.CFG.veterancy || { veteranThreshold: 75, minStat: 1 };
      const ids = cellIds || (HF.eligibleVeterans ? HF.eligibleVeterans(g, P) : HF.checkVeterans(g, P));
      if (!ids || !ids.length) return;
      const rows = [];
      for (const ci of ids) {
        const c = g.cells[ci], u = c && c.u;
        if (!u) continue;
        if (!u.vet) u.vet = { atk: 0, def: 0, mv: 0 };
        const st = HF.unitStats(g, u.type, u.tier, u.owner);
        const atkVal = (st.atk || 0) + (u.vet.atk || 0);
        const defVal = (st.def || 0) + (u.vet.def || 0);
        const mvVal  = (st.move || 0) + (u.vet.mv || 0);
        const canPromote = u.tier < 4 && !(u.type === 'ENG' && HF.CFG.engineer && HF.CFG.engineer.singleTier);
        const unitName = u.name || HF.UNITS[u.type]?.name || u.type;
        rows.push({ ci, u, atkVal, defVal, mvVal, canPromote, unitName });
      }
      if (!rows.length) return;

      const ATTRS = [
        { key: 'atk', label: 'Ataque', icon: '⚔️' },
        { key: 'def', label: 'Defensa', icon: '🛡️' },
        { key: 'mv',  label: 'Movimiento', icon: '🥾' }
      ];

      // Estado de elección por unidad: { up: key|null, down: key|null, tier: boolean }
      const choices = new Map(); // ci -> { up, down, tier }

      // Calcula stats base según tipo y tier
      function baseStats(u) {
        const D = HF.UNITS[u.type] || {};
        const t = Math.max(1, Math.min(4, u.tier | 0));
        let ba, bd, bm;
        if (u.type === 'ENG') {
          ba = HF.CFG.engineer ? HF.CFG.engineer.attack : 0;
          bd = HF.CFG.engineer ? HF.CFG.engineer.defense : 1;
          bm = HF.CFG.engineer ? HF.CFG.engineer.move : 1;
        } else if (u.type === 'INF') {
          const elite = t >= HF.CFG.doctrine.pretorianTier;
          ba = elite ? HF.CFG.doctrine.pretorianAtk : t;
          bd = elite ? HF.CFG.doctrine.pretorianDef : t;
          bm = D.move;
        } else {
          ba = (D.atk || 0) + t - 1;
          bd = (D.def || 0) + t - 1;
          bm = D.move;
        }
        return { ba, bd, bm };
      }

      // Calcula preview de stats efectivos dado una elección
      function calcPreview(r, ch) {
        const s = baseStats(r.u);
        const v = r.u.vet || { atk: 0, def: 0, mv: 0 };
        let atk = s.ba + v.atk;
        let def = s.bd + v.def;
        let mv  = s.bm + v.mv;
        const min = V.minStat || 1;
        if (ch.tier) {
          const nt = Math.max(1, Math.min(4, (r.u.tier + 1) | 0));
          let nBa, nBd, nBm;
          if (r.u.type === 'ENG') {
            nBa = HF.CFG.engineer ? HF.CFG.engineer.attack : 0;
            nBd = HF.CFG.engineer ? HF.CFG.engineer.defense : 1;
            nBm = HF.CFG.engineer ? HF.CFG.engineer.move : 1;
          } else if (r.u.type === 'INF') {
            const elite = nt >= HF.CFG.doctrine.pretorianTier;
            nBa = elite ? HF.CFG.doctrine.pretorianAtk : nt;
            nBd = elite ? HF.CFG.doctrine.pretorianDef : nt;
            nBm = s.bm;
          } else {
            nBa = (s.ba - (r.u.tier - 1)) + nt - 1;
            nBd = (s.bd - (r.u.tier - 1)) + nt - 1;
            nBm = s.bm;
          }
          atk = nBa + 1; def = nBd + 1; mv = nBm + 1;
        } else {
          if (ch.up === 'atk') atk += 1;
          if (ch.up === 'def') def += 1;
          if (ch.up === 'mv')  mv  += 1;
          if (ch.down === 'atk') atk -= 1;
          if (ch.down === 'def') def -= 1;
          if (ch.down === 'mv')  mv  -= 1;
        }
        return { atk, def, mv, ok: atk >= min && def >= min && mv >= min };
      }

      // Construir HTML de una tarjeta individual (sin listeners internos)
      function buildCardHTML(r) {
        const u = r.u;
        const D = HF.UNITS[u.type] || {};
        const s = baseStats(u);
        const curAtk = s.ba + (u.vet.atk || 0);
        const curDef = s.bd + (u.vet.def || 0);
        const curMv  = s.bm + (u.vet.mv || 0);
        const min = V.minStat || 1;
        const ch = choices.get(r.ci) || { up: null, down: null, tier: false };
        const prev = calcPreview(r, ch);

        function canDown(key) {
          let tAtk = curAtk, tDef = curDef, tMv = curMv;
          if (key === 'atk') tAtk -= 1;
          if (key === 'def') tDef -= 1;
          if (key === 'mv')  tMv -= 1;
          if (ch.up === 'atk') tAtk += 1;
          if (ch.up === 'def') tDef += 1;
          if (ch.up === 'mv')  tMv += 1;
          return tAtk >= min && tDef >= min && tMv >= min;
        }

        const attrsHtml = ATTRS.map(a => {
          const key = a.key;
          const cur = key === 'atk' ? curAtk : key === 'def' ? curDef : curMv;
          const isUp = ch.up === key;
          const isDown = ch.down === key;
          const downOk = canDown(key);
          return `
            <div class="attr-group" data-attr="${key}" style="display:flex;flex-direction:column;gap:4px;min-width:70px">
              <div style="font-size:0.75em;color:#666;text-transform:uppercase">${a.label}</div>
              <div style="display:flex;gap:4px">
                <button type="button" class="vet-btn" data-act="up-${key}" style="flex:1;padding:6px;border:2px solid ${isUp ? '#fbbf24' : '#444'};background:${isUp ? '#3a3a6e' : '#24243e'};color:#fff;border-radius:5px;cursor:pointer;font-weight:700;font-size:0.85em">+1</button>
                <span class="vet-val" style="color:#888">${cur}</span>
                <button type="button" class="vet-btn" data-act="down-${key}" ${!downOk ? 'disabled' : ''} style="flex:1;padding:6px;border:2px solid ${isDown ? '#fbbf24' : (downOk ? '#444' : '#666')};background:${isDown ? '#3a3a6e' : '#24243e'};color:#fff;border-radius:5px;cursor:${downOk ? 'pointer' : 'not-allowed'};font-weight:700;font-size:0.85em;opacity:${downOk ? 1 : 0.5}">−1</button>
              </div>
            </div>
          `;
        }).join('');

        const collapsedByDefault = rows.length > 2;
        const toggleIcon = collapsedByDefault ? '▶' : '▼';
        const bodyStyle = collapsedByDefault ? 'display:none' : '';

        return `<div class="veteran-card" data-ci="${r.ci}" style="border:1px solid #444;border-radius:8px;padding:8px;margin-bottom:8px;background:#1a1a2e">
          <!-- Cabecera compacta (siempre visible, clic para expandir/colapsar) -->
          <div class="vet-header" data-act="toggle-${r.ci}" data-ci="${r.ci}" style="display:flex;align-items:center;gap:6px;margin-bottom:6px;cursor:pointer;width:100%;text-align:left;padding:6px 8px;border-radius:6px;background:#1e1e38">
            <div style="flex:1;min-width:0">
              <div style="display:flex;justify-content:space-between;align-items:baseline">
                <b style="font-size:1em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${r.unitName}</b>
                <span class="vet-xp" style="font-size:0.78em;color:#888">XP ${u.xp}</span>
              </div>
              <div style="display:flex;gap:5px;font-size:0.82em;color:#ccc;white-space:nowrap">
                <span>${D.icon || ''} N${u.tier} · ${u.type}</span>
                <span class="vet-stats" style="font-weight:700">⚔️${curAtk} 🛡️${curDef} 🥾${curMv}</span>
              </div>
            </div>
            <span class="vet-toggle-icon" data-act="toggle-${r.ci}" data-ci="${r.ci}" style="padding:2px 6px;border:1px solid #555;border-radius:4px;background:#24243e;color:#fff;cursor:pointer;font-size:0.8em">${toggleIcon}</span>
          </div>
          <!-- Cuerpo colapsable -->
          <div class="vet-body${collapsedByDefault ? ' vet-collapsed' : ''}" style="margin-top:6px;padding-top:6px;border-top:1px solid #333${collapsedByDefault ? ';display:none' : ''}">
            <!-- Vista previa stats finales -->
            <div class="veteran-card-preview" style="margin-bottom:6px;padding:6px;background:#24243e;border-radius:5px;border:1px solid ${prev.ok ? '#4ade80' : '#ef4444'}">
              <span style="font-size:0.75em;color:#888;margin-right:6px">Vista previa:</span>
              <span class="prev-atk" style="color:${prev.atk < curAtk ? '#ef4444' : prev.atk > curAtk ? '#4ade80' : '#fff'}">⚔️${prev.atk}</span>
              <span class="prev-def" style="color:${prev.def < curDef ? '#ef4444' : prev.def > curDef ? '#4ade80' : '#fff'}">🛡️${prev.def}</span>
              <span class="prev-mv" style="color:${prev.mv < curMv ? '#ef4444' : prev.mv > curMv ? '#4ade80' : '#fff'}">🥾${prev.mv}</span>
              ${!prev.ok ? ' <span style="color:#ef4444;font-size:0.75em">⚠ algún atributo < 1</span>' : ''}
            </div>
            <!-- Controles +1 / -1 por atributo -->
            <div style="margin-bottom:6px">
              <div style="font-size:0.75em;color:#888;margin-bottom:4px">Modificar atributos (+1 / −1):</div>
              <div style="display:flex;gap:4px;flex-wrap:wrap">${attrsHtml}</div>
            </div>
            <!-- Subir de nivel -->
            <div style="margin-bottom:6px">
              <button type="button" class="vet-tier-btn" data-act="tier" ${!r.canPromote ? 'disabled' : ''} style="width:100%;padding:7px;border:2px solid ${r.canPromote ? (ch.tier ? '#fbbf24' : '#b45309') : '#444'};background:${ch.tier ? '#3a3a6e' : '#24243e'};color:${r.canPromote ? '#fbbf24' : '#666'};border-radius:5px;cursor:pointer;font-weight:700;font-size:0.85em">
                ${r.canPromote ? (ch.tier ? '✔' : '⭐') + ' Nivel ' + (u.tier + 1) + ' (XP=0)' : '⭐ Nivel máximo'}
              </button>
            </div>
            <!-- Nombre personalizado (plegado tras acción secundaria) -->
            <div style="margin-bottom:0">
              <button type="button" class="vet-name-btn" data-act="name-${r.ci}" style="width:100%;padding:6px;border:1px solid #555;border-radius:5px;background:#24243e;color:#fff;cursor:pointer;font-size:0.85em;text-align:left">✏️ Renombrar unidad</button>
              <div class="vet-name-wrap" style="display:none;margin-top:5px">
                <input class="veteran-name" type="text" maxlength="24" value="${HF.esc(u.name || '')}" placeholder="Nombre personalizado de la unidad..." style="width:100%;padding:5px;border-radius:4px;border:1px solid #555;background:#24243e;color:#fff;font-size:0.85em">
              </div>
            </div>
          </div>
        </div>`;
      }

      // Renderizar todas las tarjetas (solo HTML, listeners se asignan una vez al contenedor)
      function renderCards(container) {
        container.innerHTML = rows.map(r => buildCardHTML(r)).join('');
      }

      // Actualizar solo los estados visuales de una tarjeta sin re-crear el HTML
      function updateCardUI(card, r) {
        const ci = +card.dataset.ci;
        const u = r.u;
        const D = HF.UNITS[u.type] || {};
        const s = baseStats(u);
        const curAtk = s.ba + (u.vet.atk || 0);
        const curDef = s.bd + (u.vet.def || 0);
        const curMv  = s.bm + (u.vet.mv || 0);
        const min = V.minStat || 1;
        const ch = choices.get(ci) || { up: null, down: null, tier: false };
        const prev = calcPreview(r, ch);

        function canDown(key) {
          let tAtk = curAtk, tDef = curDef, tMv = curMv;
          if (key === 'atk') tAtk -= 1;
          if (key === 'def') tDef -= 1;
          if (key === 'mv')  tMv -= 1;
          if (ch.up === 'atk') tAtk += 1;
          if (ch.up === 'def') tDef += 1;
          if (ch.up === 'mv')  tMv += 1;
          return tAtk >= min && tDef >= min && tMv >= min;
        }

        // Actualizar XP
        const xpEl = card.querySelector('.vet-xp');
        if (xpEl) xpEl.textContent = 'XP: ' + u.xp;

        // Actualizar preview
        const previewEl = card.querySelector('.veteran-card-preview');
        if (previewEl) {
          previewEl.style.borderColor = prev.ok ? '#4ade80' : '#ef4444';
          const pa = previewEl.querySelector('.prev-atk');
          const pd = previewEl.querySelector('.prev-def');
          const pm = previewEl.querySelector('.prev-mv');
          if (pa) pa.textContent = '⚔️' + prev.atk; pa.style.color = prev.atk < curAtk ? '#ef4444' : prev.atk > curAtk ? '#4ade80' : '#fff';
          if (pd) pd.textContent = '🛡️' + prev.def; pd.style.color = prev.def < curDef ? '#ef4444' : prev.def > curDef ? '#4ade80' : '#fff';
          if (pm) pm.textContent = '🥾' + prev.mv; pm.style.color = prev.mv < curMv ? '#ef4444' : prev.mv > curMv ? '#4ade80' : '#fff';
        }

        // Actualizar botones de atributos
        ATTRS.forEach(a => {
          const key = a.key;
          const group = card.querySelector(`.attr-group[data-attr="${key}"]`);
          if (!group) return;
          const upBtn = group.querySelector(`[data-act="up-${key}"]`);
          const downBtn = group.querySelector(`[data-act="down-${key}"]`);
          const valSpan = group.querySelector('.vet-val');
          const cur = key === 'atk' ? curAtk : key === 'def' ? curDef : curMv;
          const isUp = ch.up === key;
          const isDown = ch.down === key;
          const downOk = canDown(key);

          if (upBtn) {
            upBtn.style.borderColor = isUp ? '#fbbf24' : '#444';
            upBtn.style.background = isUp ? '#3a3a6e' : '#24243e';
          }
          if (downBtn) {
            downBtn.disabled = !downOk;
            downBtn.style.borderColor = isDown ? '#fbbf24' : (downOk ? '#444' : '#666');
            downBtn.style.background = isDown ? '#3a3a6e' : '#24243e';
            downBtn.style.opacity = downOk ? 1 : 0.5;
            downBtn.style.cursor = downOk ? 'pointer' : 'not-allowed';
          }
          if (valSpan) valSpan.textContent = cur;
        });

        // Actualizar botón tier
        const tierBtn = card.querySelector('.vet-tier-btn');
        if (tierBtn) {
          tierBtn.disabled = !r.canPromote;
          if (!r.canPromote) {
            tierBtn.textContent = '⭐ Nivel máximo alcanzado';
            tierBtn.style.color = '#666';
            tierBtn.style.borderColor = '#444';
            tierBtn.style.background = '#24243e';
          } else {
            tierBtn.textContent = (ch.tier ? '✔' : '⭐') + ' Subir a Nivel ' + (u.tier + 1) + ' (Reinicia XP)';
            tierBtn.style.color = '#fbbf24';
            tierBtn.style.borderColor = ch.tier ? '#fbbf24' : '#b45309';
            tierBtn.style.background = ch.tier ? '#3a3a6e' : '#24243e';
          }
        }
      }

      const html = `<div style="display:flex;flex-direction:column;height:100%">
        <h3 style="margin:0 0 6px 0;font-size:1.15em">⭐ Gestión de veteranos — Turno ${g.turn}</h3>
        <div class="small" style="margin:0 0 8px 0;color:#bbb;font-size:0.85em">Elige qué subir (+1) y qué bajar (−1) por unidad, o asciende de nivel. Ningún atributo puede quedar por debajo de 1.</div>
        <div id="vet-scroll" style="flex:1;overflow-y:auto;overflow-x:hidden;padding-right:6px">
          <div id="vet-cards-container"></div>
        </div>
        <div id="vet-bar" style="position:sticky;bottom:0;left:0;right:0;display:flex;gap:8px;justify-content:flex-end;padding:10px 12px;background:rgba(26,26,46,0.97);border-top:1px solid #444;z-index:10;backdrop-filter:blur(6px)">
          <button id="vetPostpone" style="padding:8px 16px;border-radius:6px;border:1px solid #555;background:#24243e;color:#fff;cursor:pointer;font-size:0.9em">Posponer</button>
          <button id="vetApply" style="padding:8px 20px;border-radius:6px;border:none;background:#fbbf24;color:#1a1a2e;cursor:pointer;font-weight:700;font-size:0.9em">Aplicar</button>
        </div>
      </div>`;
      HF.modal(html, m => {
        const container = m.querySelector('#vet-cards-container');
        const applyBtn = m.querySelector('#vetApply');
        const postponeBtn = m.querySelector('#vetPostpone');
        postponeBtn.onclick = () => HF.closeModal();

        renderCards(container);

        // Un único event listener de delegación: maneja toggle, nombre, atributos y tier.
        container.addEventListener('click', function (e) {
          // Toggle colapsar/expandir (cabecera de la tarjeta o ícono ▶/▼)
          const toggleBtn = e.target.closest('.vet-header, .vet-toggle-icon');
          if (toggleBtn) {
            e.preventDefault();
            e.stopPropagation();
            const card = toggleBtn.closest('.veteran-card');
            if (!card) return;
            const body = card.querySelector('.vet-body');
            const toggleIcon = card.querySelector('.vet-toggle-icon');
            const collapsed = body.classList.toggle('vet-collapsed');
            body.style.display = collapsed ? 'none' : '';
            if (toggleIcon) toggleIcon.textContent = collapsed ? '▶' : '▼';
            return;
          }
          // Mostrar / ocultar campo de renombrado
          const nameBtn = e.target.closest('.vet-name-btn');
          if (nameBtn) {
            e.preventDefault();
            e.stopPropagation();
            const card = nameBtn.closest('.veteran-card');
            if (!card) return;
            const wrap = card.querySelector('.vet-name-wrap');
            const shown = wrap.style.display === '';
            wrap.style.display = shown ? 'none' : '';
            nameBtn.textContent = shown ? '✏️ Renombrar unidad' : '✕ Ocultar';
            return;
          }
          // Botones de atributo (+1/-1) y subir de nivel
          const btn = e.target.closest('.vet-btn, .vet-tier-btn');
          if (!btn) return;
          const card = btn.closest('.veteran-card');
          if (!card) return;
          const ci = +card.dataset.ci;
          const r = rows.find(x => x.ci === ci); if (!r) return;
          const act = btn.dataset.act;
          let ch = choices.get(ci) || { up: null, down: null, tier: false };

          if (act === 'tier') {
            if (!r.canPromote) return;
            ch = { up: null, down: null, tier: !ch.tier };
          } else if (act.startsWith('up-')) {
            const key = act.replace('up-', '');
            ch.tier = false;
            ch.up = (ch.up === key) ? null : key;
            if (ch.down === key) ch.down = null;
          } else if (act.startsWith('down-')) {
            const key = act.replace('down-', '');
            ch.tier = false;
            ch.down = (ch.down === key) ? null : key;
            if (ch.up === key) ch.up = null;
          }
          choices.set(ci, ch);
          updateCardUI(card, r);
        }, true);

        applyBtn.onclick = () => {
          for (const card of container.querySelectorAll('.veteran-card')) {
            const ci = +card.dataset.ci;
            const r = rows.find(x => x.ci === ci); if (!r) continue;
            const u = r.u;
            const ch = choices.get(ci) || { up: null, down: null, tier: false };

            // Guardar nombre personalizado
            const nameInput = card.querySelector('.veteran-name');
            if (nameInput) HF.setVeteranName(g, ci, nameInput.value);

            if (ch.tier) {
              // --- Subir de Tier ---
              if (r.canPromote) {
                u.tier += 1;
                u.xp = 0;
                const D = HF.UNITS[u.type] || {};
                const t = Math.max(1, Math.min(4, u.tier | 0));
                if (u.type !== 'ENG') {
                  u.at = (D.atk || 0) + t - 1;
                  u.def = (D.def || 0) + t - 1;
                  if (u.type === 'CAB' && g.f && g.f[u.owner] && g.f[u.owner].KNIGHTLY_ORDER) {
                    u.def = D.defKnight + t - 1;
                  }
                }
                u.mv = D.move || 0;
                if (u.type === 'ENG' && HF.CFG.engineer) {
                  u.at = HF.CFG.engineer.attack || 0;
                  u.def = HF.CFG.engineer.defense || 1;
                  u.mv = HF.CFG.engineer.move || 1;
                }
              }
            } else if (ch.up || ch.down) {
              // --- Trade-off libre (+1 / -1) ---
              u.vet = u.vet || { atk: 0, def: 0, mv: 0 };
              const st = HF.unitStats(g, u.type, u.tier, u.owner);
              const curAtk = (st.atk || 0) + (u.vet.atk || 0);
              const curDef = (st.def || 0) + (u.vet.def || 0);
              const curMv  = (st.move || 0) + (u.vet.mv || 0);
              const min = V.minStat || 1;

              let nextAtk = curAtk, nextDef = curDef, nextMv = curMv;
              if (ch.up === 'atk') nextAtk += 1;
              if (ch.up === 'def') nextDef += 1;
              if (ch.up === 'mv')  nextMv += 1;
              if (ch.down === 'atk') nextAtk -= 1;
              if (ch.down === 'def') nextDef -= 1;
              if (ch.down === 'mv')  nextMv -= 1;

              if (nextAtk >= min && nextDef >= min && nextMv >= min) {
                if (ch.up === 'atk') u.vet.atk += 1;
                if (ch.up === 'def') u.vet.def += 1;
                if (ch.up === 'mv')  u.vet.mv  += 1;
                if (ch.down === 'atk') u.vet.atk -= 1;
                if (ch.down === 'def') u.vet.def -= 1;
                if (ch.down === 'mv')  u.vet.mv  -= 1;
                u.xp = 0;
              }
            }
          }
          HF.closeModal();
          if (typeof refresh === 'function') refresh();
          else if (typeof draw === 'function') draw();
          HF.sfx('good');
        };
      });
    }
    // Exponer para que engine.js (startTurn) pueda invocar el modal de veteranos al iniciar turno.
    HF.veteranModal = veteranModal;

    // Detalle de recursos: un grid legible de conceptos (filas) contra recursos
    // (columnas: oro, trigo y madera). Dos bloques paralelos —Ingresos y
    // Gastos— con la misma cabecera, y el balance neto al cierre.
    //
    // No hay columna «Total»: sumar oro + trigo + madera en un solo número no
    // significa nada y era una de las razones por las que la pantalla anterior
    // no se entendía. Los gastos se muestran en negativo para que el balance se
    // lea como una resta. La columna del recurso pulsado queda resaltada.
    function showResourceDetail(resKey, totalFaction) {
      // Un fallo al calcular el desglose no puede quedarse en silencio: antes
      // cualquier excepción dejaba el clic sin pantalla y sin aviso.
      try { return resourceDetailModal(resKey, totalFaction) === true; }
      catch (err) {
        console.error('[detalle de recursos]', err);
        HF.toast(HF.lang() === 'en' ? 'The resource detail could not be opened' : 'No se pudo abrir el detalle de recursos', 2600);
        return false;
      }
    }
    function resourceDetailModal(resKey, totalFaction = false) {
      const f = g.f[P];
      if (!f) return;
      let prov = null;
      if (!totalFaction) {
        const fc = st.focus >= 0 ? g.cells[st.focus] : null;
        const provs = HF.provinces(g, f);
        prov = fc && (fc.o === P || (fc.u && fc.u.owner === P)) && provs.length > 1 ? HF.provOf(g, f, fc) : null;
        if (prov != null && prov < 0) prov = null;
      }

      const bd = HF.resourceBreakdown(g, f, prov);
      if (!bd) return;

      const RES = [
        { key: 'gold', label: HF.t('RES_GOLD'), ico: RES_ICO.gold },
        { key: 'food', label: HF.t('RES_TRIGO'), ico: RES_ICO.food },
        { key: 'wood', label: HF.t('RES_MADERA'), ico: RES_ICO.wood }
      ];
      const focus = RES.some(r => r.key === resKey) ? resKey : 'gold';
      const focusRes = RES.find(r => r.key === focus);
      const scope = totalFaction ? HF.t('TOTAL_FACTION')
        : (prov != null ? HF.t('PROVINCE') + ' ' + prov : HF.t('TOTAL_FACTION'));

      // Números enteros; cualquier valor raro cae a 0 en vez de imprimir NaN.
      const n = v => { const x = Number(v); return isFinite(x) ? Math.round(x) : 0; };
      const zero = '<span class="rd-zero">—</span>';
      const gain = v => { const x = n(v); return x === 0 ? zero : `<span class="pos">+${x}</span>`; };
      const loss = v => { const x = n(v); return x === 0 ? zero : `<span class="neg">−${Math.abs(x)}</span>`; };
      const net = v => { const x = n(v); return x === 0 ? zero : `<span class="${x > 0 ? 'pos' : 'neg'}"><b>${x > 0 ? '+' : '−'}${Math.abs(x)}</b></span>`; };

      const colCls = key => key === focus ? ' rd-col-focus' : '';
      const head = RES.map(r => `<th class="rd-col${colCls(r.key)}"><img class="res-ico" src="${r.ico}" alt="" draggable="false"> ${r.label}</th>`).join('');
      const cells = (fn, vals) => RES.map(r => `<td class="rd-num${colCls(r.key)}">${fn(vals ? vals[r.key] : 0)}</td>`).join('');
      const row = (label, vals) => `<tr><td class="rd-concept">${label}</td>${cells(gain, vals)}</tr>`;
      const costRow = (label, vals) => `<tr><td class="rd-concept">${label}</td>${cells(loss, vals)}</tr>`;
      const noteRow = txt => `<tr class="rd-note"><td colspan="4">${txt}</td></tr>`;

      const TERRAIN_IDX = { LLANO: 0, COLINA: 1, MONTANA: 2, RIO: 3, MAR: 4 };
      const terrainName = k => (TERRAIN_IDX[k] != null && HF.TNAME[TERRAIN_IDX[k]]) || k;
      const doctrineName = tag => {
        if (HF.DOCT) for (const id in HF.DOCT) if (HF.DOCT[id].tag === tag) return HF.DOCT[id].name || tag;
        return tag;
      };
      const unitLabel = key => {
        const parts = String(key).split(' ');
        const u = HF.UNITS && HF.UNITS[parts[0]];
        return (u ? u.name : parts[0]) + (parts[1] ? ' ' + parts[1] : '');
      };
      const times = c => c ? ` <small class="rd-x">×${c}</small>` : '';

      // ---- Ingresos ----
      let incomeRows = '';
      for (const [k, v] of Object.entries(bd.income.terrain.detail || {})) {
        if (!v || (!n(v.gold) && !n(v.food) && !n(v.wood))) continue;
        incomeRows += row('🗺️ ' + terrainName(k), v);
      }
      for (const [k, v] of Object.entries(bd.income.resources.detail || {})) {
        if (!v || (!n(v.gold) && !n(v.food) && !n(v.wood))) continue;
        incomeRows += row('💎 ' + HF.t('RES_' + k) + times(v.count), v);
      }
      for (const [k, v] of Object.entries(bd.income.buildings.detail || {})) {
        if (!v || (!n(v.gold) && !n(v.food))) continue;
        incomeRows += row('🏗️ ' + k + times(v.count), v);
      }
      for (const [k, v] of Object.entries(bd.income.doctrines.detail || {})) {
        if (!v || (!n(v.gold) && !n(v.food) && !n(v.wood))) continue;
        incomeRows += row('📜 ' + doctrineName(k), v);
      }
      const car = bd.income.caravans.detail || {};
      if (car.land || car.sea) {
        const legs = [];
        if (car.land) legs.push(HF.t('TRADE_LAND') + ' ×' + car.land);
        if (car.sea) legs.push(HF.t('TRADE_SEA') + ' ×' + car.sea);
        incomeRows += noteRow('🛣️ ' + legs.join(' · ') + ' — ' + HF.t('TRADE_NOTE'));
      }
      if (!incomeRows) incomeRows = noteRow(HF.t('RD_NO_INCOME'));

      // ---- Gastos ----
      let expenseRows = '';
      for (const [k, v] of Object.entries(bd.expenses.units.detail || {})) {
        if (!v || (!n(v.gold) && !n(v.food))) continue;
        expenseRows += costRow('⚔️ ' + unitLabel(k) + times(v.count), v);
      }
      if (n(bd.expenses.loans.gold) > 0) {
        const loanDetail = (bd.expenses.loans.detail || {})['Préstamo'] || {};
        const turns = loanDetail.turns || 0;
        expenseRows += costRow('💳 ' + HF.t('LOAN_PAYMENT') + (turns ? ' · ' + turns + ' ' + HF.t('TURNS_LEFT') : ''), bd.expenses.loans);
      }
      if (!expenseRows) expenseRows = noteRow(HF.t('RD_NO_EXPENSE'));

      const deficit = RES.some(r => n(bd.net[r.key]) < 0);
      const sk = HF.stockFor(g, f, prov) || { gold: 0, food: 0, wood: 0 };

      const html = `<h3><img class="modal-ico" src="assets/ui/stats.webp" alt="" draggable="false"> ${HF.t('RD_TITLE')} · ${focusRes.label}</h3>
        <div class="rd-sub">
          <span class="rd-chip">${HF.esc(scope)}</span>
          <span class="rd-chip">${HF.t('RESERVES')}: <b>${n(sk.gold)}</b> ${RES[0].label} · <b>${n(sk.food)}</b> ${RES[1].label} · <b>${n(sk.wood)}</b> ${RES[2].label}</span>
        </div>
        <div class="res-table-wrapper">
          <table class="res-matrix rd-grid">
            <thead><tr><th class="rd-concept">${HF.t('CONCEPT')}</th>${head}</tr></thead>
            <tbody>
              <tr class="rd-section rd-income"><td colspan="4">${HF.t('INCOME_SECTION')}</td></tr>
              ${incomeRows}
              <tr class="rd-total"><td class="rd-concept">${HF.t('TOTAL_INCOME')}</td>${cells(gain, bd.income.total)}</tr>
              <tr class="rd-section rd-expense"><td colspan="4">${HF.t('EXPENSE_SECTION')}</td></tr>
              ${expenseRows}
              <tr class="rd-total"><td class="rd-concept">${HF.t('TOTAL_EXPENSES')}</td>${cells(loss, bd.expenses.total)}</tr>
              <tr class="rd-net"><td class="rd-concept">${HF.t('NET_SECTION')}</td>${cells(net, bd.net)}</tr>
            </tbody>
          </table>
        </div>
        <div class="rd-status ${deficit ? 'bad' : 'good'}">${deficit ? '⚠️ ' + HF.t('DEFICIT_WARNING') : '✅ ' + HF.t('SURPLUS_OK')}</div>
        <br><button id="resClose" class="pri" style="width:100%">${HF.t('CLOSE')}</button>`;

      HF.modal(html, m => { const b = m.querySelector('#resClose'); if (b) b.onclick = HF.closeModal; });
      return true;
    }

    // Barks diegéticos: 40% al tocar una unidad propia.
    const BARK = {
      INF: ['¡Firmes!', 'Listos para el avance.', 'Por la civilización.'],
      ENG: ['Puente listo.', 'La montaña no nos detiene.', 'Abriendo camino.'],
      ARC: ['Ojo avizor.', 'Cuerda tensada.', 'Diviso la vanguardia.'],
      CAB: ['Al galope.', 'No podrán seguirnos.', 'La estepa nos llama.'],
      SIE: ['Pólvora seca.', 'Ajustando alzas.', 'Los muros caerán.'],
      BAR: ['Viento en popa.', 'Costas a la vista.', 'Profundidad segura.']
    };
    const pickBark = a => a[Math.floor(Math.random() * a.length)];
    function bark(c) {
      const u = c && c.u;
      if (!u || u.owner !== P || g.over) return;
      const now = performance.now();
      if (st.barkAt && now - st.barkAt < 2500) return;
      if (Math.random() > HF.CFG.barks.chance) return;
      let txt, kind = 'info';
      if (!c.sup || g.f[P].deficit) {
        txt = pickBark(['Las raciones se acaban...', '¡Líneas cortadas!', 'Necesitamos provisiones.']);
        kind = 'bad';
      } else if ((u.type === 'INF' || u.type === 'ENG') && HF.hasTag(g.f[P], 'TESTUDO_SHIELD') && Math.random() < .45) {
        txt = '¡Cierren filas!';
      } else {
        txt = pickBark(BARK[u.type] || BARK.INF);
      }
      st.barkAt = now;
      st.bubbles.push({ i: c.i, txt, kind, life: HF.CFG.barks.life, born: performance.now() });
      if (st.bubbles.length > 6) st.bubbles.shift();
      pumpEvents();
    }

    // acciones alternativas sobre la misma casilla (mover/atacar vs. trampa/incendiar/sobornar)
    function chooseAction(from, to, o) {
      const D = HF.CFG.doctrine, RES = { gold: 'oro', food: 'comida', wood: 'madera' };
      const BC = (HF.CFG.engineer && HF.CFG.engineer.bridge && HF.CFG.engineer.bridge.cost) || {};
      const lbl = {
        atk: '⚔ Atacar', move: '➡ Mover', chop: '🪓 Talar', fuse: '🔷 Fusionar', shoot: '🏹 Disparar', siege: '💣 Asediar', board: '⚓ Embarcar',
        raid: '💰 Asaltar comercio',
        trap: `🪤 Colocar trampa (${costIcon('gold')}${D.caltropCost.gold})`, fire: '🔥 Incendiar bosque',
        takeover: `Sobornar (${costIcon('gold')}${D.takeoverCost.gold})`, pack_camp: '⛺ Empacar campamento', wonder: `🏛 Erigir pirámide (${costIcon('gold')}${D.wonderCost.gold})`,
        bridge: `🌉 ${HF.t('BRIDGE_BUILD')} (${costIcon('wood')}${HF.CFG.engineer.bridge.cost.wood} ${costIcon('gold')}${HF.CFG.engineer.bridge.cost.gold})`,
        unbridge: `💥 ${HF.t('BRIDGE_DEMOLISH')}`
      };
      const label = x => x.k === 'raid' && x.loot
        ? `${lbl.raid} (+${x.loot} ${RES[x.res] || 'oro'})`
        : (lbl[x.k] || x.k);
      const all = [o].concat(o.alt || []);
      HF.modal(`<h3>Elige acción</h3><div class="grid3" style="grid-template-columns:1fr">${all.map((x, k) => `<button data-k="${k}" class="pri" style="width:100%">${label(x)}</button>`).join('')}</div><br><button id="x" style="width:100%">Cancelar</button>`, m => {
        m.querySelectorAll('[data-k]').forEach(b => b.onclick = () => { const x = all[+b.dataset.k]; HF.closeModal(); act(from, to, x.k); });
        m.querySelector('#x').onclick = HF.closeModal;
      });
    }

    async function sendOnlineAction(action) {
      st.busy = true;
      try {
        const result = await HF.online.submit(action);
        HF.toast(result.ok ? (result.pending ? 'Acción enviada; esperando validación' : (HF.lang() === 'en' ? 'Action sent' : 'Acción enviada'))
          : (result.msg || 'No se pudo enviar la acción'));
      } catch (e) {
        console.error('[online] enviar acción', e);
        HF.toast('No se pudo enviar la acción');
      } finally {
        st.busy = false;
      }
    }

    async function addHostActionTime(room) {
      if (!room || room.game_phase !== 'TURN_BASED') return;
      st.busy = true;
      try {
        const result = await HF.online.hostActionTime(room.turn_started_at);
        if (!result.ok) HF.toast(result.msg || 'No se pudo añadir tiempo al reloj');
      } catch (e) {
        console.error('[online] ampliar reloj', e);
        HF.toast('No se pudo añadir tiempo al reloj');
      } finally {
        st.busy = false;
      }
    }

    function act(from, to, kind) {
      if (st.busy) return;
      // En partida en red el invitado envía la acción al anfitrión; el estado
      // local se actualiza cuando llega el snapshot.
      if (g.online) {
        const room = HF.online.room && HF.online.room();
        if (room && room.game_phase === 'TURN_BASED' && room.active_player !== HF.online.playerId()) {
          HF.toast(HF.lang() === 'en' ? 'Not your turn' : 'No es tu turno'); return;
        }
        if (!g.online.host || Number(room && room.setup_json && room.setup_json.turns_version) === 5) {
          sendOnlineAction({ k: 'act', from, to, kind: kind || undefined });
          // No hacemos return: la acción también se aplica localmente para que
          // el jugador vea el resultado al instante (UI optimista). El anfitrión
          // valida en segundo plano; si rechaza, el snapshot lo corrige.
        }
        g.cur = P;
      }
      const target = g.cells[to], uBefore = g.cells[from] && g.cells[from].u;
      const beforeSup = g.cells.map(c => !!(c && c.sup));
      const wasCap = !!(target && target.cap), wasBastion = !!(target && target.b === B.BASTION);
      const r = HF.act(g, from, to, kind);
      if (!r.ok) {
        if (wasBastion && (kind === 'atk' || kind === 'siege')) board.burst('stone', to, 7);
        HF.sfx('error'); HF.vibrate(50); HF.toast(r.msg); return;
      }
      if (g.online) {
        HF.online.dirty(g);
        addHostActionTime(HF.online.room());
      }
      HF.sfx(r.kind === 'atk' ? 'good' : r.kind === 'raid' ? 'star' : 'click');
      // salto parabólico del soldado al moverse, talar o conquistar
      if (uBefore && !r.shot && (r.kind === 'move' || r.kind === 'chop' || (r.kind === 'atk' && g.cells[to].u))) board.hopTo(from, to, uBefore);
      if (r.kind === 'raid' && r.movedTo != null && r.movedTo !== from) board.hopTo(from, r.movedTo, uBefore);
      if (r.kind === 'chop') board.burst('wood', to, 4);
      if (r.kind === 'raid') {
        board.burst('ember', to, 7); board.shake(60, 1);
        const RES = { gold: 'oro', food: 'comida', wood: 'madera' };
        HF.toast(`💰 ${HF.lang() === 'en' ? 'Loot' : 'Botín'}: +${r.loot} ${RES[r.res] || 'oro'}`);
      }
      if (wasBastion && (r.kind === 'atk' || r.kind === 'siege')) board.burst('stone', to, 7);
      if (r.kind === 'siege') { board.shake(80, 2); board.burst('stone', to, 8); }
      if (r.kind === 'atk' && (wasCap || wasBastion)) board.shake(80, 2);
      const newlyIsolated = [];
      g.cells.forEach((c, i) => { if (c && c.o >= 0 && !c.sup && beforeSup[i]) newlyIsolated.push(i); });
      if (newlyIsolated.length) board.pulseCells(newlyIsolated);
      // Banter: duelo/rencilla al quedar adyacente y pánico si se cortó el suministro.
      if (HF.banter) {
        const moved = g.cells[to] && g.cells[to].u;
        if (moved && (r.kind === 'move' || r.kind === 'atk' || r.kind === 'chop')) {
          for (const j of HF.nbs(g, to)) {
            const n = g.cells[j];
            if (n && n.u && HF.banter.triggerAdjacent(g, to, j)) break;
          }
        }
        if (newlyIsolated.length) HF.banter.triggerSupplyPanic(g, newlyIsolated[0]);
      }
      // el disparo parto no avanza: la unidad sigue en la casilla de origen y puede retirarse
      const u = g.cells[to].u || (r.shot ? g.cells[from].u : null);
      const at = r.shot ? from : to;
      if (r.kind === 'fuse' && g.cells[to].u) {
        // La fusión deja seleccionada la unidad resultante para que la ficha
        // muestre al instante su nivel y su mantenimiento nuevos (antes se
        // quedaba el texto de la unidad de origen, ya desaparecida).
        select(to); renderInfo(to);
      } else if (u && u.owner === P && HF.ready(u)) { select(at); renderInfo(at); }
      else clearSel();
      pumpEvents(); refresh(); afterAction();
      // Tutorial: notificar acción del jugador
      if (HF.tutorialSugerencias && HF.tutorialSugerencias.onPlayerAction) {
        HF.tutorialSugerencias.onPlayerAction(g, r.kind, { from, to, cellIdx: to });
      }
    }
    function afterAction() { if (g.over && !g.online) showEnd(); }

    function tap(i) {

  console.log("🔍 FUNCION TAP EJECUTADA");
      hideTip();
      if (st.busy || g.over) return;
      if (HF.banter) { HF.banter.resetIdle(g); if (HF.banter.isTalking(i)) HF.banter.silence(i); }
      const c = g.cells[i];
      if (st.pending) {
        if (st.pending.cells.has(i)) {
          const p = st.pending, tier = p.tier || 1;
          if (g.online) {
            const room = HF.online.room && HF.online.room();
            if (room && room.game_phase === 'TURN_BASED' && room.active_player !== HF.online.playerId()) {
              HF.toast(HF.lang() === 'en' ? 'Not your turn' : 'No es tu turno'); return;
            }
            if (!g.online.host || Number(room && room.setup_json && room.setup_json.turns_version) === 5) {
              sendOnlineAction(p.kind === 'unit' ? { k: 'recruit', type: p.item, i, tier } : { k: 'build', b: p.item, i });
              st.pending = null; closeDrawer();
              refresh(); return;
            }
            g.cur = P;
          }
          const r = p.kind === 'unit' ? HF.recruit(g, p.item, i, undefined, tier) : HF.build(g, p.item, i);
          if (r.ok && g.online) {
            HF.online.dirty(g);
            addHostActionTime(HF.online.room());
          }
          st.focus = i;
          if (!r.ok) { HF.sfx('error'); HF.vibrate(50); HF.toast(r.msg); } else { HF.sfx('good'); }
          if (p.kind === 'unit') p.cells = new Set(HF.recruitCells(g, p.item, tier)); else p.cells = new Set(HF.buildCells(g, p.item));
          if (!p.cells.size) { st.pending = null; closeDrawer(); }
          refresh(); drawerRender(); return;
        }
        HF.vibrate(50); HF.sfx('error'); st.pending = null; refresh(); return;
      }
      // Voz del edificio al tocarlo (una vez por turno y con probabilidad).
      if (HF.banter && c.b && c.b !== B.ARBOL) HF.banter.triggerBuildingBanter(g, i);
      if (st.sel >= 0 && st.opts.has(i)) {
        const o = st.opts.get(i);
        if (o.alt && o.alt.length) { chooseAction(st.sel, i, o); return; }
        act(st.sel, i);
        return;
      }
      if (c.u && c.u.owner === P && HF.ready(c.u) && st.sel !== i) {
        select(i); bark(c); renderInfo(i, ` · alcance ${st.opts.size} acciones`); refresh(); return;
      }
      if (st.sel >= 0 && !st.opts.has(i) && i !== st.sel) HF.vibrate(30);
      clearSel(); st.focus = i; renderInfo(i); refresh();
    }
    board.h.onTap = tap;
    board.h.onDragStart = i => {
      if (st.busy || g.over || st.pending) return false;
      if (HF.banter) { HF.banter.resetIdle(g); if (HF.banter.isTalking(i)) HF.banter.silence(i); }
      const c = g.cells[i];
      if (c && c.u && c.u.owner === P && HF.ready(c.u)) { if (st.sel !== i) { select(i); bark(c); renderInfo(i, ` · alcance ${st.opts.size} acciones`); refresh(); } return true; }
      return false;
    };
    board.h.onDrop = (from, to) => { if (st.sel === from && st.opts.has(to)) act(from, to); else { HF.vibrate(50); HF.sfx('error'); refresh(); } };
    // Cualquier toque, arrastre o zoom reinicia el temporizador de inactividad.
    const banterTouch = () => { if (HF.banter) HF.banter.resetIdle(g); };
    el.addEventListener('pointerdown', banterTouch);
    el.addEventListener('wheel', banterTouch, { passive: true });
    // Clic en el tablero: borra las burbujas de tutorial persistentes
    // y avanza al siguiente paso del tutorial (un clic = un paso).
    el.addEventListener('click', () => {
      if (typeof HF.clearTutorialBubbles === 'function') HF.clearTutorialBubbles();
      if (typeof HF._tutorialForceAdvance === 'function') HF._tutorialForceAdvance();
    });

    // ----- ficha emergente (hover/tap) de edificios y unidades -----
    const tip = q('#tip');
    let tipTimer = 0;
    const TIER_ROMAN = ['I', 'II', 'III', 'IV'];
    const costTxt = c => Object.keys(RES_ICO).filter(k => c[k]).map(k => costIcon(k) + c[k]).join(' ') || '—';
    function hideTip() { clearTimeout(tipTimer); tip.classList.add('hidden'); }
    function showTip(el, html) {
      if (!html) return hideTip();
      tip.innerHTML = html;
      tip.classList.remove('hidden');
      const r = el.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
      const left = Math.max(8, Math.min(r.left + (r.width - w) / 2, innerWidth - w - 8));
      let top = r.top - h - 8;
      if (top < 8) top = Math.min(innerHeight - h - 8, r.bottom + 8);
      tip.style.left = left + 'px';
      tip.style.top = top + 'px';
    }
    function bindTip(el, html) {
      const fn = typeof html === 'function' ? html : () => html;
      el.addEventListener('mouseenter', () => showTip(el, fn()));
      el.addEventListener('mouseleave', hideTip);
      el.addEventListener('focus', () => showTip(el, fn()));
      el.addEventListener('blur', hideTip);
      el.addEventListener('touchstart', () => {
        showTip(el, fn());
        clearTimeout(tipTimer);
        tipTimer = setTimeout(hideTip, 5200);
      }, { passive: true });
    }
    function buildTip(b) {
      const s = HF.buildStats(b), rows = [];
      rows.push(`<b>${HF.BICON[b]} ${HF.BNAME[b]}</b>`);
      rows.push(`Coste: ${costTxt(s.cost)}`);
      const prod = [s.gold ? `${costIcon('gold')}+${s.gold}` : '', s.food ? `${costIcon('food')}+${s.food}` : ''].filter(Boolean).join(' · ');
      if (prod) rows.push(`Produce: ${prod} /turno`);
      if (s.resBonus) rows.push(`Si la casilla tiene recurso: +${s.resBonus} de ese recurso /turno`);
      if (s.def) rows.push(`Defensa de la casilla: 🛡 +${s.def}`);
      if (b === B.CAMINO) rows.push('Red vial: el paso entre construcciones cuesta 0,25 PA. No produce ni defiende.');
      else if (s.road) rows.push('Red vial: conecta la red de caminos (0,25 PA por paso).');
      if (b >= B.CAMPAMENTO) rows.push(`Nivel ${s.level}/5 de asentamiento`);
      return rows.join('<br>');
    }
    function unitTip(type, tier) {
      const D = HF.UNITS[type], E = HF.CFG.engineer;
      const single = type === 'ENG' && E && E.singleTier;
      const t = single ? 1 : (tier || 1);
      const s = HF.unitStats(g, type, t, 0);
      const k = Math.min(t, 3) - 1, cost = HF.recruitCost(g, g.f[P], type, t), rows = [];
      rows.push(`<b>${D.icon} ${D.name}${single ? ' · ' + HF.t('ENG_SINGLE_TIER') : ' ' + (TIER_ROMAN[t - 1] || 'N' + t)}</b>`);
      rows.push(`⚔ Ataque <b>${s.atk}</b> · 🛡 Defensa <b>${s.def}</b> · 👣 Movimiento <b>${s.move}</b> PA`);
      if (s.atkRange > 0) rows.push(`🎯 Alcance ${s.atkRange}${s.shoot ? ` · 🏹 Disparo ${s.shoot}` : ''}`);
      rows.push(`Coste: ${costTxt(cost)} · Mantenimiento: ${costIcon('food')}${D.up[k]}${D.upGold[k] ? ` ${costIcon('gold')}${D.upGold[k]}` : ''}/turno`);
      rows.push(`Se recluta en: ${D.from.map(b => HF.BNAME[b]).join(', ')}`);
      if (type === 'INF') rows.push('En colina +1 🛡; en montaña +2 🛡');
      if (type === 'ENG') {
        rows.push('🌉 Construye puentes sobre río o montaña: el paso queda abierto para todos');
        rows.push(`🎒 ${HF.t('SUPPLY_CARGO')}: ${E ? E.supplyTurns : 3} turnos incomunicado`);
        rows.push('No ataca ni conquista territorio. Requiere escolta');
        if (E) rows.push(`Puente: ${costTxt(E.bridge.cost)} · lo destruyen ingenieros o asedio`);
      }
      if (type === 'ARC') rows.push(`Desde colina el disparo sube a ${D.shootHill}`);
      if (type === 'CAB') rows.push(`Carga: +${HF.CFG.combat.chargeBonus} ⚔ en llano y en línea recta`);
      if (type === 'SIE') rows.push('Asedia edificios y degrada defensas a distancia');
      if (type === 'BAR') rows.push('Naval: transporta 1 unidad de tierra');
      rows.push('<span class="dim">1 PA = 1 casilla de campo o 4 casillas por red vial continua</span>');
      return rows.join('<br>');
    }

    // ----- cajones -----
    function closeDrawer() { hideTip(); st.drawer = null; q('#drawer').classList.add('hidden'); }
    function drawerRender() {
      const d = q('#drawer'), f = g.f[P];
      if (!st.drawer) { d.classList.add('hidden'); return; }
      d.classList.remove('hidden');
      const cs = c => Object.entries(c).map(([k, v]) => costIcon(k) + v).join(' ');
      const afford = c => HF.affordAny(g, f, c);
      if (st.drawer === 'build') {
        const bs = [B.CAMINO, B.CAMPAMENTO, B.PUEBLO, B.BASTION, B.CIUDAD];
        d.innerHTML = bs.map(b => { const c = HF.buildCost(g, f, b); return `<button data-b="${b}" class="${st.pending && st.pending.item === b ? 'sel' : ''}" style="${afford(c) ? '' : 'opacity:.5'}">${HF.art.html('build', b, HF.BICON[b])} ${HF.BNAME[b]}<small>${cs(c)}</small></button>`; }).join('');
        d.querySelectorAll('button[data-b]').forEach(b => {
          const item = +b.dataset.b;
          bindTip(b, () => buildTip(item));
          b.onclick = () => {
            // En red, las celdas se calculan con la facción local, no con g.cur.
            const keepCur = g.cur; if (g.online) g.cur = P;
            const cells = new Set(HF.buildCells(g, item)), cost = HF.buildCost(g, f, item);
            if (g.online) g.cur = keepCur;
            if (!afford(cost)) { HF.sfx('error'); HF.vibrate(50); return HF.toast('Recursos insuficientes'); }
            if (!cells.size) { HF.sfx('error'); HF.vibrate(50); return HF.toast('Ninguna provincia con casillas válidas puede pagarlo'); }
            clearSel(); st.pending = { kind: 'build', item, cells }; HF.sfx('click');
            info('Toca una casilla verde'); drawerRender(); refresh();
          };
        });
        return;
      }
      // Reclutamiento directo: I / II / III (1x, 2x, 3x coste)
      const pend = st.pending && st.pending.kind === 'unit' ? st.pending : null;
      d.innerHTML = Object.keys(HF.UNITS).map(t => {
        const U = HF.UNITS[t] || {};
        // Una tarjeta con problemas (icono, coste) no puede vaciar el cajón:
        // se pinta igualmente con el emoji y el nombre.
        try {
          const p = pend && pend.item === t ? pend : null;
          const single = t === 'ENG' && HF.CFG.engineer && HF.CFG.engineer.singleTier;
          const tier = single ? 1 : (p ? (p.tier || 1) : 1);
          const c = HF.recruitCost(g, f, t, tier);
          const pill = single
            ? `<div class="tierpill single">${HF.t('ENG_SINGLE_TIER')}</div>`
            : `<div class="tierpill">${[1, 2, 3].map(k => `<button data-u="${t}" data-tier="${k}" class="${p && (p.tier || 1) === k ? 'sel' : ''}">${['I', 'II', 'III'][k - 1]}</button>`).join('')}</div>`;
          return `<div class="ucard"><button data-u="${t}" class="${p ? 'sel' : ''}" style="${afford(c) ? '' : 'opacity:.5'}">${HF.art.html('unit', t, U.icon)} ${U.name}<small>${cs(c)}</small></button>${pill}</div>`;
        } catch (e) {
          console.error('[drawer] no se pudo pintar la unidad ' + t, e);
          return `<div class="ucard"><button data-u="${t}">${U.icon || '❔'} ${U.name || t}</button></div>`;
        }
      }).join('');
      d.querySelectorAll('button[data-u]').forEach(b => {
        const type = b.dataset.u, explicit = !!b.dataset.tier;
        bindTip(b, () => unitTip(type, explicit ? +b.dataset.tier : (pend && pend.item === type ? (pend.tier || 1) : 1)));
        b.onclick = () => {
          const single = type === 'ENG' && HF.CFG.engineer && HF.CFG.engineer.singleTier;
          let tier = single ? 1 : (explicit ? +b.dataset.tier : 1);
          if (!explicit && !single) {
            const now = performance.now();
            if (st.lastPick && st.lastPick.type === type && now - st.lastPick.t < 420) tier = Math.min(3, (st.lastPick.tier || 1) + 1);
            st.lastPick = { type, tier, t: now };
          } else st.lastPick = { type, tier, t: performance.now() };
          const cost = HF.recruitCost(g, f, type, tier);
          const keepCur = g.cur; if (g.online) g.cur = P;
          const cells = new Set(HF.recruitCells(g, type, tier));
          if (g.online) g.cur = keepCur;
          if (!afford(cost)) { HF.sfx('error'); HF.vibrate(50); return HF.toast('Recursos insuficientes'); }
          if (!cells.size) { HF.sfx('error'); HF.vibrate(50); return HF.toast('Ninguna provincia con casillas válidas puede pagarlo'); }
          clearSel(); st.pending = { kind: 'unit', item: type, tier, cells }; HF.sfx('click');
          info(`Toca una casilla verde · ${HF.UNITS[type].name} ${['I', 'II', 'III'][tier - 1]}`);
          drawerRender(); refresh();
        };
      });
    }
    function toggleDrawer(k) {
      if (st.drawer === k) { closeDrawer(); st.pending = null; refresh(); return; }
      hideTip(); clearSel(); st.pending = null; st.drawer = k; drawerRender(); refresh();
    }
    q('#bBuild').onclick = () => toggleDrawer('build');
    q('#bRec').onclick = () => toggleDrawer('unit');
    // Modos de vista del mapa: normal -> combate/táctico -> político -> recursos.
    // Con "Simbología militar" activada (Ajustes), la vista de combate se
    // sustituye por la táctica OTAN (fichas procedurales en board.js).
    const VIEWS = HF.gameViews();
    const viewHTML = v => /^assets\//.test(v.icon)
      ? `<img class="view-ico" src="${v.icon}" alt="" draggable="false">`
      : `<span class="view-emoji" style="font-size:17px;line-height:1">${v.icon}</span>`;
    let viewIdx = 0;
    q('#bView').onclick = () => {
      viewIdx = (viewIdx + 1) % VIEWS.length;
      if (HF.banter) HF.banter.noteDiscovery(g, 'mapViewsChanged');
      const v = VIEWS[viewIdx];
      board.viewMode = v.key;
      q('#bView').innerHTML = `${viewHTML(v)}<small>${v.name}</small>`;
      HF.sfx('click');
      const tactical = v.key === 'combat' || v.key === 'nato';
      const tip = v.key === 'nato'
        ? (HF.lang() === 'en' ? 'NATO view · symbol, tier and terrain defense' : 'Vista táctica OTAN · símbolo, escalón y defensa del terreno')
        : v.key === 'combat'
          ? (HF.lang() === 'en' ? 'Combat view · tap a unit to see its defense' : 'Vista: Combate · toca una unidad para ver su defensa')
          : (HF.lang() === 'en' ? 'View: ' : 'Vista: ') + v.name;
      HF.toast(tip, tactical ? 2600 : 1500);
      if (tactical) {
        if (st.sel >= 0) renderInfo(st.sel);
        else info(v.key === 'nato'
          ? (HF.lang() === 'en' ? '🎖️ NATO · symbol, tier (I/II/III) and defense by terrain' : '🎖️ OTAN · símbolo, escalón (I/II/III) y defensa por terreno')
          : (HF.lang() === 'en' ? '⚔️ Combat · tap a unit to see tier and defense breakdown' : '⚔️ Combate · toca una unidad para ver nivel y desglose de defensa'));
      } else if (st.sel < 0) info(goalText(g));
      board.draw();
    };
    q('#bUndo').onclick = () => {
      const room = g.online && HF.online && HF.online.room();
      if (room && Number((room.setup_json || {}).turns_version) === 5) return;
      if (HF.undo(g)) { HF.sfx('click'); clearSel(); st.pending = null; refresh(); drawerRender(); }
    };
    q('#bNext').onclick = () => { nextIdleUnit(g); };

    // ----- turnos -----
    function save() {
      if (g.over) return;
      if (HF.replays) HF.replays.flush(g);
      const ok = HF.store.atomicSave('savegame_active', HF.serialize(g));
      if (ok === false) {
        HF.toast(HF.lang() === 'en' ? 'Could not save: storage is full.' : 'No se pudo guardar: almacenamiento lleno.', 3000);
        return;
      }
      // Marca para que un F5 sepa que el jugador estaba DENTRO de la partida.
      HF.store.set('session_in_game', true);
    }
    // El puente de plataforma (js/platform.js) guarda por aquí antes de que el
    // sistema suspenda o cierre el proceso.
    HF.requestSave = save;
    q('#bEnd').onclick = async () => {
      if (st.busy || g.over) return;
      if (g.online) {
        // En red no se cierra el turno local: en simultáneo cada jugador marca
        // "listo"; en turnos individuales se entrega el turno.
        const room = HF.online.room && HF.online.room();
        if (room && room.game_phase === 'TURN_BASED') {
          if (room.active_player !== HF.online.playerId()) { HF.toast(HF.lang() === 'en' ? 'Wait for your turn' : 'Espera tu turno'); return; }
          const result = await HF.online.endTurn();
          if (!result.ok) { HF.toast(result.msg || 'No se pudo entregar el turno'); return; }
          if (HF.banter) HF.banter.noteDiscovery(g, 'turnEnded');
          HF.toast(HF.lang() === 'en' ? 'Turn ended' : 'Turno entregado', 1500);
        } else {
          const result = await HF.online.ready();
          if (!result.ok) { HF.toast(result.msg || 'No se pudo confirmar el turno'); return; }
          HF.toast(HF.lang() === 'en' ? '✅ Ready — waiting for the others' : '✅ Listo — esperando a los demás', 1500);
        }
        return;
      }
      st.busy = true; clearSel(); st.pending = null; closeDrawer(); refresh();
      HF.toast('⏳ Turno de los rivales…', 1500);
      setTimeout(() => {
        try { HF.endTurn(g, HF.aiPlay); } catch (e) { console.error(e); HF.toast('Error de IA: ' + e.message); }
        st.busy = false; pumpEvents();
        if (g.over) { refresh(); return showEnd(); }
        save(); refresh();
        const idle = g.cells.filter(c => c && c.u && c.u.owner === P && HF.ready(c.u)).length;
        info(`Turno ${g.turn} · ${idle} unidades listas · ${goalText(g)}`);
        // Tutorial: notificar cambio de turno
        if (HF.tutorialSugerencias && HF.tutorialSugerencias.onTurnChange) {
          HF.tutorialSugerencias.onTurnChange(g);
        }
      }, 40);
    };
    const onHide = () => { if (document.visibilityState === 'hidden' && cur && cur.g === g) save(); };
    document.addEventListener('visibilitychange', onHide); G.addEventListener('pagehide', save);
    HF.onLeave = () => {
      // Salir al Hub de forma deliberada desactiva la reanudación automática.
      try { HF.store.del('session_in_game'); } catch (e) { }
      if (g._onlineStop) { try { g._onlineStop(); } catch (e) { } g._onlineStop = null; }
      if (g._clockStop) { try { g._clockStop(); } catch (e) { } g._clockStop = null; }
      if (discoveryTimer) { clearInterval(discoveryTimer); discoveryTimer = null; }
      if (HF.banter) HF.banter.stop();
      HF.bubbleAt = null;
      HF.requestSave = null;
      G.gameEngine = null;
      board.dispose(); if (HF.bgm) HF.bgm.stop(); document.removeEventListener('visibilitychange', onHide); G.removeEventListener('pagehide', save); cur = null;
    };
    // Partida en red: sincronización con la sala (anfitrión autoritativo).
    if (g.online && HF.online && HF.online.bind) {
      g._setSeat = seat => { P = seat; };
      g._onlineStop = HF.online.bind(g, refresh);
      console.info('[online] asiento', P + 1, g.online.host ? 'anfitrión' : 'invitado', 'jugador', HF.online.playerId());
      // Reloj del jugador activo.
      let clockId = 0;
      const tickClock = () => {
        const el = q('#clock'); if (!el) return;
        const room = HF.online.room && HF.online.room();
        if (!room) { el.textContent = ''; return; }
        const v5 = Number(room.setup_json && room.setup_json.turns_version) === 5;
        if (v5 && room.game_phase === 'SIMULTANEOUS') {
          const me = HF.online.me(room);
          const remaining = HF.online.timeLeft(room, HF.online.playerId());
          el.textContent = me && me.is_ready ? 'Turno terminado' :
            (remaining == null ? 'Reloj no disponible' : 'Tu turno · ⏱' + HF.online.fmtTime(remaining));
          return;
        }
        if (room.game_phase !== 'TURN_BASED') { el.textContent = ''; return; }
        const act = (room.players_data || []).find(p => p.player_id === room.active_player);
        const mine = act && act.player_id === HF.online.playerId();
        el.textContent = (mine ? 'Tu turno · ' : 'Turno rival · ') + '⏱' + HF.online.fmtTime(act ? HF.online.timeLeft(room, act.player_id) : null);
      };
      clockId = setInterval(tickClock, 1000); tickClock();
      g._clockStop = () => clearInterval(clockId);
    }

    // ----- menús -----
    // Marcador por tarjetas: identidad, capital, recursos (+neto), ejército y
    // territorio. Cada tarjeta se expande al tocarla para ver el desglose.
    // Ventana de convoyes: lista los visibles con dueño, ruta y botín, y
    // centra el mapa al pulsarlos. Refuerza el bucle de caza comercial.
    function caravanModal() {
      const me = P;
      const list = (g.caravans || []).filter(c => {
        if (!c || c.dead) return false;
        const cell = g.cells[c.path[c.pos]];
        if (!cell) return false;
        if (c.owner === me) return true;
        if (c.owner === -1) return g.fog === 'NONE' || (g.fogMap && g.fogMap[cell.i] >= 1);
        return HF.visible(g, cell.i);
      });
      if (!list.length) { HF.sfx('error'); return HF.toast(HF.lang() === 'en' ? 'No convoys in sight' : 'No hay convoyes a la vista'); }
      const rows = list.map((c, k) => {
        const cell = g.cells[c.path[c.pos]];
        const who = c.owner === -1 ? 'Mercado neutral' : (g.f[c.owner] ? HF.esc(g.f[c.owner].name) : 'Rival');
        const kind = c.kind === 'sea' ? 'Urca mercante' : c.kind === 'cargo' ? 'Urca de carga' : 'Carreta';
        const loot = c.kind === 'cargo'
          ? (({ gold: '💰', food: '🌾', wood: '🪵' }[c.cargo.res] || '📦') + c.cargo.qty)
          : ('💰' + Math.max(0, c.gold | 0));
        const a = g.cells[c.a], b = g.cells[c.b];
        const route = ((a && a.city) || '?') + ' → ' + ((b && b.city) || '?');
        return `<button class="node" data-car="${k}" style="margin:5px 0;text-align:left">
          <b>${c.kind === 'sea' ? '⛵' : '🐫'} ${kind}</b> · ${who} · ${loot}
          <div class="t dim small">${HF.esc(route)} · casilla (${cell.q},${cell.r})${c.owner === me ? ' · propio' : ' · saqueable'}</div>
        </button>`;
      }).join('');
      HF.modal(`<h3>🐫 Convoyes a la vista</h3>
        <div class="dim small">Los convoyes ocupan su hexágono: hay que asaltarlos para despejarlo. El mercado neutral nunca se bloquea.</div>
        <div style="max-height:52vh;overflow:auto">${rows}</div>
        <button id="carClose" class="pri" style="width:100%;margin-top:8px">Cerrar</button>`, m => {
        m.querySelector('#carClose').onclick = HF.closeModal;
        m.querySelectorAll('[data-car]').forEach(b => b.onclick = () => {
          const c = list[+b.dataset.car];
          if (c && c.path[c.pos] != null) { HF.closeModal(); board.centerOn(c.path[c.pos]); }
        });
      });
    }

    function scoreboard() {
      const stats = g.f.map((f, idx) => Object.assign(HF.factionSummary(g, f), { idx }, { inflacion: (f.inflacion != null ? f.inflacion : 0) }));
      const maxPower = Math.max(1, ...stats.map(s => s.power));
      const f = g.f[P];
      const trs = HF.tradeRoutes(g, f);
      const trL = trs.filter(r => r.kind === 'land').length, trS = trs.filter(r => r.kind === 'sea').length;
      const totalUpGold = HF.upkeepOf(g, f, 'upGold', null), totalUpFood = HF.upkeepOf(g, f, 'up', null);
      const vis = (g.caravans || []).filter(c => {
        if (!c || c.dead) return false;
        const cell = g.cells[c.path[c.pos]];
        if (!cell) return false;
        if (c.owner === P) return true;
        if (c.owner === -1) return g.fog === 'NONE' || (g.fogMap && g.fogMap[cell.i] >= 1);
        return HF.visible(g, cell.i);
      });
      const lootable = vis.filter(c => c.owner !== P).length;
      const card = s => {
        const f = s.f, mine = s.idx === 0;
        const capTxt = !s.alive ? 'Eliminado' : !s.cap ? 'Sin capital' : s.threat ? 'En peligro' : 'Segura';
        const capCls = !s.alive || !s.cap ? 'bad' : s.threat ? 'warn' : 'safe';
        const net = (v, unit) => `<b>${s.stock[unit]}</b><i class="sc-net ${v >= 0 ? 'pos' : 'neg'}">${fmt(v)}</i>`;
        const tags = [];
        if (!s.alive) tags.push(['bad', '☠ Eliminado']);
        if (s.threat) tags.push(['bad', '🏰 Capital amenazada']);
        if (s.alive && s.netFood < 0) tags.push(['bad', '¡Déficit de trigo!']);
        if (s.alive && s.netGold < 0) tags.push(['warn', '¡Déficit de oro!']);
        const structs = [
          ['🏕️', s.camps], ['🏘️', s.towns], ['🛡️', s.bastions], ['🏙️', s.cities], ['🛤️', s.roads]
        ].filter(x => x[1] > 0).map(x => `<span title="${x[1]}">${x[0]}${x[1]}</span>`).join(' ');
        const detail = Object.keys(HF.UNITS).map(t => s.byType[t] ? `${HF.UNITS[t].icon} ${HF.UNITS[t].name}: <b>${s.byType[t]}</b>` : '').filter(Boolean).join(' · ') || 'Sin tropas';
        return `<div class="score-card ${mine ? 'me' : ''} ${s.alive ? '' : 'dead'}" data-sc="${s.idx}" style="border-left-color:${f.color}">
          <div class="sc-head">${HF.crestHTML(f.crest, 24)}<b>${HF.esc(f.name)}</b>${mine ? '<span class="sc-you">Tú</span>' : ''}<span class="sc-cap ${capCls}">🏰 ${capTxt}</span></div>
          <div class="sc-row"><span>🪙 Oro</span>${net(s.netGold, 'gold')}</div>
          <div class="sc-row"><span>🌾 Trigo</span>${net(s.netFood, 'food')}</div>
          <div class="sc-row"><span>🪵 Madera</span>${net(s.netWood, 'wood')}</div>
          <div class="sc-row"><span>⚔️ Tropas</span><b>${s.units}</b><i class="sc-net dim">${s.units === 1 ? 'activa' : 'activas'}</i></div>
          <div class="sc-row"><span>📉 Mantenimiento</span><b>−${s.pv.upkeepGold + s.loan} oro · −${s.pv.upkeep} trigo</b></div>
          <div class="sc-row"><span>📍 Hexágonos</span><b>${s.cells}</b></div>
          <div class="sc-row"><span class="lbl">${structs || '<span class="dim">Sin estructuras</span>'}</span></div>
          <div class="sc-bar"><i style="width:${Math.round(s.power / maxPower * 100)}%;background:${f.color}"></i></div>
          ${tags.map(t => `<span class="sc-tag ${t[0]}">${t[1]}</span>`).join('')}
          <div class="sc-detail">
            <div><b>Detalle del ejército</b><br>${detail}</div>
            <div style="margin-top:4px"><b>Infraestructura</b><br>🛤️ Caminos ${s.roads} · 🏕️ Campamentos ${s.camps} · 🏘️ Pueblos ${s.towns} · 🛡️ Bastiones ${s.bastions} · 🏙️ Ciudades ${s.cities}</div>
            <div style="margin-top:4px"><b>Capital</b>: ${s.cap ? `${capTxt} (${s.cap.q},${s.cap.r})` : 'sin capital'}${s.loan ? ` · 💳 deuda ${s.loan}/turno` : ''}</div>
          </div>
        </div>`;
      };
      HF.modal(`<div class="score-top"><h3><img class="modal-ico" src="assets/ui/codex.webp" alt="" draggable="false"> Marcador · Turno ${g.turn}</h3><button id="scClose" aria-label="Cerrar">✕</button></div>
        <div class="dim small" style="margin:-4px 0 6px">🎯 ${goalText(g)}${g.online ? ` · 🌐 Asiento ${P + 1} (${g.online.host ? 'anfitrión' : 'invitado'})` : ''}</div>
        <div class="score-summary" style="margin:8px 0;padding:8px;background:rgba(245,185,66,.08);border-radius:12px;border:1px solid var(--line)">
          <div style="font-size:12px;color:var(--dim);margin-bottom:4px"><b>📊 Resumen facción ${HF.esc(f.name)}</b></div>
          <div style="display:flex;gap:12px;flex-wrap:wrap;font-size:12px">
            <span>💰 Mantenimiento: −${totalUpGold} oro · −${totalUpFood} trigo/turno</span>
            ${trL ? `<span>🛣 Rutas terrestres: ${trL}</span>` : ''}
            ${trS ? `<span>⛵ Rutas marítimas: ${trS}</span>` : ''}
            ${vis.length ? `<span>🐫 Convoyes: ${vis.length}${lootable ? ` · ⚔${lootable} saqueables` : ''}</span>` : ''}
          </div>
        </div>
        <div class="score-grid">${stats.map(card).join('')}</div>
        <div class="dim small" style="margin-top:6px">Toca una tarjeta para ver el desglose completo.</div>`, m => {
        m.querySelector('#scClose').onclick = HF.closeModal;
        m.querySelectorAll('[data-sc]').forEach(el => el.onclick = () => el.classList.toggle('open'));
      });
    }
    q('#board').onclick = () => {
      if (HF.banter) HF.banter.noteDiscovery(g, 'resourcesViewed');
      scoreboard();
    };
    // DIPLOMACIA: el panel se abre como modal propio. Antes se inyectaba en
    // #info, que tiene pointer-events:none (botones muertos) y se repinta en
    // cada clic sobre el mapa, así que la pantalla "desaparecía".
    q('#bDiplomacy')?.addEventListener('click', () => {
      if (HF.DiplomacyUI) {
        HF.DiplomacyUI.open(g, P);
        if (HF.banter) HF.banter.noteDiscovery(g, 'diplomacyOpened');
      }
    });
    q('#menu').onclick = () => HF.modal(`<h3>${HF.t('GAME_MENU')}</h3><div class="dim small">🎯 ${goalText(g)}</div><br>
      <div class="grid3" style="grid-template-columns:1fr"><button id="r" class="pri">${HF.t('GAME_CONTINUE')}</button><button id="c">${HF.t('GAME_CENTER')}</button><button id="w">${HF.t('GAME_CODEX')}</button><button id="sm">🔗 Enlace del mapa</button><button id="rp">🎬 Compartir partida</button><button id="s">${HF.t('GAME_SAVE_EXIT')}</button><button id="a">${HF.t('GAME_ABANDON')}</button></div>`, m => {
      m.querySelector('#r').onclick = HF.closeModal;
      m.querySelector('#c').onclick = () => { board.fit(); HF.closeModal(); };
      m.querySelector('#w').onclick = () => { HF.closeModal(); HF.go('help'); };
      const sm = m.querySelector('#sm');
      if (sm) sm.onclick = () => { HF.closeModal(); HF.shareMapLink(g); };
      m.querySelector('#rp').onclick = () => { HF.closeModal(); if (HF.replays) HF.replays.share(g.replayId, g); };
      m.querySelector('#s').onclick = () => { save(); HF.go('hub'); };
      m.querySelector('#a').onclick = () => { if (confirm(HF.lang() === 'en' ? 'Surrender the game? Progress will be lost.' : '¿Abandonar la partida? Se perderá el progreso.')) { HF.store.del('savegame_active'); HF.go('hub'); } };
    });

    function showEnd(onlineResult) {
      const original = cur.g;
      const g = onlineResult ? Object.assign({}, original, {
        over: Object.assign({}, original.over || {}, onlineResult, {
          elapsedMs: original.over && original.over.elapsedMs != null
            ? original.over.elapsedMs : Math.max(0, Date.now() - original.startedAt)
        })
      }) : original;
      if (!g.online) {
        HF.store.del('savegame_active');
        HF.store.del('session_in_game');
        if (HF.replays) HF.replays.finish(g);
      }
      if (HF.bgm) HF.bgm.stop();
      const res = g.online ? {} : (HF.recordResult(g) || {});
      const won = g.over.won;
      HF.sfx(won ? 'win' : 'lose');
      const s = g.stat, m = g.meta || {};
      const me = g.f[P];
      const surplus = (me.gold || 0) + (me.food || 0) + (me.wood || 0);
      const score = HF.calculateScore(g);
      const mapKey = HF.cloud && HF.cloud.getMapKey ? HF.cloud.getMapKey(g) : 'local';
      // Envío en segundo plano: el jugador ve el resultado sin esperar a la red.
      let mapScoreSent = null;
      if (!g.online && HF.cloud && HF.cloud.submitMapScore && !g._mapScoreSent) {
        g._mapScoreSent = true;
        const scorePayload = {
          map_key: mapKey,
          player_id: HF.cloud.playerId(),
          tribe_name: me.name || (HF.genTribeName ? HF.genTribeName() : 'Mi Tribu'),
          crest: HF.normalizeCrest(me.crest),
          color_hex: me.color || '#3b82f6',
          turns: g.turn,
          score: score,
          surplus: surplus,
          won: !!won,
          // Hechos de la partida: el servidor recalcula la puntuación con ellos
          // (js/cloud.js → fn_hf_submit_map_score). Si no cuadran, se rechaza.
          kills: s.kills || 0,
          lost: s.lost || 0,
          deserts: s.deserts || 0
        };
        HF.store.set('last_score_payload', scorePayload);
        mapScoreSent = HF.cloud.submitMapScore(scorePayload).then(r => {
          // Si o servidor rexeita a marca, o xogador debe sabelo: se non, o
          // ranking dirá que non aparece e parecerá que a partida non contou.
          if (r && r.ok) {
            HF.store.del('last_score_payload');
            HF.store.del('last_score_error');
          } else {
            HF.store.set('last_score_error', {
              at: Date.now(),
              msg: (r && r.msg) || '',
              status: (r && r.status) || 0,
              offline: !!(r && r.offline),
              timeout: !!(r && r.timeout)
            });
            HF.toast('Ranking: ' + ((r && r.msg) || 'no se pudo enviar la marca'), 3600);
          }
          // Guardar la repetición de la mejor marca para que el Top se pueda ver.
          if (won && r && r.ok && !r.skipped && HF.replays && HF.replays.saveCode && HF.cloud.submitReplayCode) {
            HF.replays.saveCode(g).then(code => {
              if (code && code.length <= 60000) return HF.cloud.submitReplayCode(mapKey, HF.cloud.playerId(), code);
            }).catch(() => { });
          }
          return r;
        }).catch(e => {
          HF.store.set('last_score_error', {
            at: Date.now(), msg: (e && e.message) || 'error de red', status: 0, offline: true
          });
          HF.toast('Ranking: no se pudo enviar la marca', 3600);
          return null;
        });
      }
      let extra = '';
      if (g.mode === 'campaign' && won) {
        extra = `<div class="stars" style="font-size:28px;text-align:center">${'★'.repeat(res.stars)}${'☆'.repeat(3 - res.stars)}</div>
        <div class="small">★ Victoria<br>${g.turn <= m.par ? '★' : '☆'} En ≤ ${m.par} turnos<br>${res.stars === 3 || (res.stars === 2 && g.turn > m.par) ? '★' : '☆'} ${HF.CHTXT[m.challenge]}</div>`;
      }
      if (g.mode === 'daily') extra = `<div style="text-align:center;font-size:20px">${res.official ? (won ? 'Resultado oficial ' + HF.medal(g.turn) : 'Intento oficial fallido') : 'Práctica (no cuenta)'}</div>`;
      const kd = s.lost ? (s.kills / s.lost).toFixed(2) : (s.kills ? '∞' : '0.00');
      // Fase 2: por qué se ganó/perdió, en términos económicos y con datos
      // reales (ingresos finales, territorio, banca y deuda de la partida).
      let ecoCard = '';
      if (HF.economicSummary) {
        const es = HF.economicSummary(g, P), en = HF.lang && HF.lang() === 'en';
        const r = es.rival;
        const bankTxt = es.bankOps
          ? (en ? `🏦 Bank: ${es.bankOps} trades · gave 💰${es.bankGiven.gold} 🌾${es.bankGiven.food} 🪵${es.bankGiven.wood} → got 💰${es.bankGot.gold} 🌾${es.bankGot.food} 🪵${es.bankGot.wood}`
                : `🏦 Banca: ${es.bankOps} operaciones · entregaste 💰${es.bankGiven.gold} 🌾${es.bankGiven.food} 🪵${es.bankGiven.wood} → recibiste 💰${es.bankGot.gold} 🌾${es.bankGot.food} 🪵${es.bankGot.wood}`)
          : (en ? '🏦 Bank: never used — scarce resources were left unsold' : '🏦 Banca: sin usar; lo escaso quedó sin vender');
        const loanTxt = es.loansTaken
          ? (en ? `💳 Loans: ${es.loansTaken} (+${es.loanBorrowed}💰 borrowed)${es.loanActive ? ` · still owing ${es.loanActive.perTurn}/turn for ${es.loanActive.turns} turns` : ' · repaid'}`
                : `💳 Empréstitos: ${es.loansTaken} (+${es.loanBorrowed}💰 pedidos)${es.loanActive ? ` · aún debes ${es.loanActive.perTurn}/turno durante ${es.loanActive.turns} turnos` : ' · deuda saldada'}`)
          : (en ? '💳 Loans: none' : '💳 Empréstitos: ninguno');
        ecoCard = `<div class="card" style="margin-top:8px;text-align:left">
          <b>${en ? '📊 Why: the economy' : '📊 Por qué: la economía'}</b>
          <div class="small" style="margin-top:4px">${en ? 'Final income' : 'Ingresos finales'}: 💰+${es.income.gold} 🌾+${es.income.food} 🪵+${es.income.wood}/${en ? 'turn' : 'turno'} · ${en ? 'net' : 'neto'} 💰${es.net.gold >= 0 ? '+' : ''}${es.net.gold} 🌾${es.net.food >= 0 ? '+' : ''}${es.net.food}</div>
          <div class="small">📍 ${es.cells} ${en ? 'hexes' : 'hexágonos'} · 🏙️ ${es.cities} ${en ? 'cities' : 'ciudades'} · 🏘️ ${es.towns} · ⚔️ ${es.units} ${en ? 'units' : 'unidades'}${r ? ` · ${en ? 'best rival' : 'mejor rival'}: 💰+${r.income.gold} 🌾+${r.income.food} 🪵+${r.income.wood}, ${r.cells} ${en ? 'hexes' : 'hexágonos'}` : ''}</div>
          <div class="small">${bankTxt}</div>
          <div class="small">${loanTxt}</div>
          <div class="small" style="margin-top:4px"><b>${en ? 'Federati is won with resources and debt, not only with armies.' : 'Federati se gana con recursos y deuda, no solo con ejércitos.'}</b></div>
        </div>`;
      }
      const elapsed = g.over.elapsedMs != null ? g.over.elapsedMs : Math.max(0, (g.endedAt || Date.now()) - g.startedAt);
      const duration = HF.formatGameDuration(elapsed);
      HF.modal(`<h2 style="text-align:center">${won ? '🏆 ¡Victoria!' : '💀 Derrota'}</h2><div style="text-align:center" class="dim">${HF.esc(g.over.reason)} · Turno ${g.turn} · Duración total: <b>${duration}</b> ${g.over.cause ? `<span class="dim small">Causa: ${HF.esc(g.over.cause)}</span>` : ''}</div>${extra}
        ${g.online ? '<p class="dim small">Las estadísticas militares del resumen son compartidas por la partida y no se registran como puntuación individual.</p>' : ''}
        ${g.online && !original.over && g.online.host ? '<p>La partida continúa. Si sales, otro jugador deberá asumir la dirección de la sala.</p>' : ''}
        <div class="kpis">
          <div class="kpi"><span>⚔️</span><b>${kd}</b><small>Eficiencia militar</small><em>${s.kills} bajas / ${s.lost} pérdidas</em></div>
          <div class="kpi"><span>🔗</span><b>${s.cuts}</b><small>Asfixia logística</small><em>hexágonos aislados</em></div>
          <div class="kpi"><span><img class="res-kpi" src="assets/ui/wheat.webp" alt=""></span><b>${surplus}</b><small>Superávit</small><em>${costIcon('gold')}${me.gold} · ${costIcon('food')}${me.food} · ${costIcon('wood')}${me.wood}</em></div>
        </div>
        <canvas class="chart" id="ch"></canvas>
        <div class="chart-legend">${g.f.map(f => `<span><i style="background:${f.color}"></i>${HF.esc(f.name)}</span>`).join('')}</div>
        <div class="card" style="margin-top:8px">
          <div class="row"><b>🏆 Récords del Mapa</b>${g.online ? '' : `<span class="dim small">Tu puntuación: <b style="color:var(--acc)">${score.toLocaleString()} pts</b><span id="myRank"></span></span>`}</div>
          <div id="mapLB" class="dim small" style="margin-top:6px">Cargando clasificación mundial…</div>
        </div>
        <div class="dim small" style="text-align:center">Conquistadas ${s.captured} · Edificios ${s.built} · Deserciones ${s.deserts}</div>${ecoCard}<br>
        <button id="btnShareMap" class="pri" style="width:100%;margin-bottom:6px">🔗 Enlace corto del mapa</button>
        <button id="btnShareReplay" style="width:100%;margin-bottom:6px">🎬 Compartir Repetición</button>
        <div class="dim small" style="text-align:center;margin:2px 0 6px">${HF.t('FB_PROMPT')}</div>
        <button id="btnFeedback" style="width:100%;margin-bottom:6px">💬 ${HF.t('FB_CTA')}</button>
        <div class="row"><button id="menu2" class="grow">Menú</button>${g.online ? '' : g.mode === 'campaign' && won && m.idx < 29 ? '<button id="nx" class="pri grow">Siguiente ▶</button>' : '<button id="again" class="pri grow">Repetir</button>'}</div>`, mm => {
        chart(mm.querySelector('#ch'));
        // Top del mapa: se carga después del envío para que incluya la marca
        // recién registrada; el modal ya es usable mientras tanto.
        const loadLeaderboard = () => {
          HF.cloud.getMapLeaderboard(mapKey).then(rows => {
            const box = mm.querySelector('#mapLB');
            if (!box || !mm.isConnected) return;
            if (!rows || !rows.length) {
              box.innerHTML = (HF.cloud.lastOffline && HF.cloud.lastOffline())
                ? '<div class="dim small">Sin conexión para cargar el ranking.</div>'
                : '<div class="dim small">¡Eres el primero en registrar una puntuación en este mapa!</div>';
              return;
            }
            const myId = HF.cloud.playerId();
            box.innerHTML = `<table style="width:100%;font-size:12px">
              <tr><th>#</th><th>Tribu</th><th>Turnos</th><th>Puntos</th><th></th></tr>
              ${rows.map((r, i) => {
                const isMe = r.player_id === myId;
                return `<tr style="${isMe ? 'color:var(--acc);font-weight:bold' : ''}">
                  <td>${i + 1}</td>
                  <td>${HF.crestHTML(r.crest, 22)} ${HF.esc(r.tribe_name || '—')}</td>
                  <td>T${+r.turns || 0}</td>
                  <td>${(+r.score || 0).toLocaleString()}</td>
                  <td>${r.won ? `<button data-rp="${i}" title="Ver repetición" style="min-height:26px;padding:2px 7px;font-size:11px">▶</button>` : ''}</td>
                </tr>`;
              }).join('')}
            </table>`;
            box.querySelectorAll('[data-rp]').forEach(b => b.onclick = () => {
              const r = rows[+b.dataset.rp];
              if (r) HF.playCloudReplay(mapKey, r.player_id);
            });
          }).catch(() => {
            const box = mm.querySelector('#mapLB');
            if (box) box.innerHTML = '<div class="dim small">Sin conexión para cargar el ranking.</div>';
          });
        };
        const afterSend = () => {
          // Puesto del jugador (también se guarda en el historial local).
          if (!g.online && HF.cloud && HF.cloud.getMapRank) {
            HF.cloud.getMapRank(mapKey, HF.cloud.playerId()).then(rank => {
              if (!rank) return;
              const rk = mm.querySelector('#myRank');
              if (rk) rk.textContent = ' · Puesto #' + rank;
              if (g.replayId && HF.replays && HF.replays.setRank) HF.replays.setRank(g.replayId, rank);
            }).catch(() => { });
          }
          loadLeaderboard();
        };
        const lbBox = mm.querySelector('#mapLB');
        if (lbBox) {
          if (!HF.cloud || !HF.cloud.getMapLeaderboard || !HF.cloud.online) {
            lbBox.innerHTML = '<div class="dim small">Modo sin conexión · sin ranking mundial.</div>';
          } else if (mapScoreSent) {
            mapScoreSent.then(afterSend, afterSend);
          } else afterSend();
        }

        mm.querySelector('#menu2').onclick = () => HF.go(g.mode === 'campaign' ? 'campaign' : 'hub');
        const nx = mm.querySelector('#nx'), ag = mm.querySelector('#again');
        // Si el jugador encadena otra partida, la encuesta de MATCH_OVER espera
        // a que vuelva al menú; no se le planta encima del siguiente tablero.
        if (nx) nx.onclick = () => { g._skipSurvey = true; HF.startGame(HF.makeGame(HF.campaign[m.idx + 1], HF.loadTribe())); };
        if (ag) ag.onclick = () => { g._skipSurvey = true; HF.go(g.mode === 'campaign' ? 'campaign' : g.mode === 'daily' ? 'daily' : 'newgame'); };
        const fbk = mm.querySelector('#btnFeedback');
        if (fbk) fbk.onclick = () => { if (HF.feedback) HF.feedback.open({ stack: true }); };
        const shm = mm.querySelector('#btnShareMap');
        if (shm) shm.onclick = () => HF.shareMapLink(g);
        const sh = mm.querySelector('#btnShareReplay');
        if (sh) sh.onclick = () => {
          if (HF.replays && HF.replays.share) return HF.replays.share(g.replayId, g);
          HF.toast('No se pudo generar la repetición');
        };
      });
      // MATCH_OVER: se ofrece al cerrar el resumen (no encima de él) y se
      // omite si el jugador ya encadenó otra partida.
      if (HF.EventFeedbackModal) {
        HF.EventFeedbackModal.checkAndRender('MATCH_OVER', {
          delay: 900,
          waitForIdle: true,
          guard: () => !g._skipSurvey
        });
      }
    }
    function chart(cv) {
      const w = Math.max(260, cv.clientWidth || 320), h = 210, d = Math.min(2, G.devicePixelRatio || 1);
      cv.width = w * d; cv.height = h * d; cv.style.height = h + 'px';
      const x = cv.getContext('2d');
      x.setTransform(d, 0, 0, d, 0, 0);
      const tl = g.timeline, land = Math.max(1, g.cells.filter(c => c && c.t !== HF.T.MAR).length);
      const padL = 34, padR = 8, padT = 16, padB = 18, base = h - padB, top = padT;
      const bg = x.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#10243f'); bg.addColorStop(1, '#0a1424');
      x.fillStyle = bg; x.fillRect(0, 0, w, h);
      // cuadrícula de referencia
      x.font = '600 9px "Plus Jakarta Sans", sans-serif'; x.textBaseline = 'middle'; x.textAlign = 'right';
      for (const p of [0, 25, 50, 75, 100]) {
        const py = base - (base - top) * p / 100;
        x.strokeStyle = 'rgba(138,160,200,.14)'; x.lineWidth = 1;
        x.beginPath(); x.moveTo(padL, py); x.lineTo(w - padR, py); x.stroke();
        x.fillStyle = '#8aa0c8'; x.fillText(p + '%', padL - 4, py);
      }
      const tmax = tl.length > 1 ? tl[tl.length - 1].t : 1;
      x.textAlign = 'center'; x.textBaseline = 'top';
      for (let i = 0; i < 5; i++) {
        const px = padL + (w - padL - padR) * i / 4;
        x.strokeStyle = 'rgba(138,160,200,.08)';
        x.beginPath(); x.moveTo(px, top); x.lineTo(px, base); x.stroke();
        x.fillStyle = '#8aa0c8'; x.fillText('T' + Math.round(1 + (tmax - 1) * i / 4), px, base + 4);
      }
      x.fillStyle = '#8aa0c8'; x.font = '600 10px "Plus Jakarta Sans", sans-serif'; x.textAlign = 'left'; x.textBaseline = 'top';
      x.fillText('Territorio por turno', padL, 2);
      x.lineJoin = 'round'; x.lineCap = 'round';
      g.f.forEach((f, k) => {
        if (!tl.length) return;
        const pts = tl.map((t, i) => ({
          x: padL + (w - padL - padR) * (tl.length > 1 ? i / (tl.length - 1) : 0),
          y: base - (base - top) * Math.min(1, (t.terr[k] || 0) / land)
        }));
        // área translúcida bajo la curva
        x.beginPath(); x.moveTo(pts[0].x, base); x.lineTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) {
          const a = pts[i - 1], b = pts[i];
          x.quadraticCurveTo(a.x, a.y, (a.x + b.x) / 2, (a.y + b.y) / 2);
        }
        const last = pts[pts.length - 1];
        x.lineTo(last.x, last.y); x.lineTo(last.x, base); x.closePath();
        x.fillStyle = f.color; x.globalAlpha = .25; x.fill(); x.globalAlpha = 1;
        // línea suavizada
        x.beginPath(); x.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) {
          const a = pts[i - 1], b = pts[i];
          x.quadraticCurveTo(a.x, a.y, (a.x + b.x) / 2, (a.y + b.y) / 2);
        }
        x.lineTo(last.x, last.y);
        x.strokeStyle = f.color; x.lineWidth = 2; x.stroke();
        // hito de eliminación de un rival
        if (k > 0) {
          let elim = -1;
          for (let i = 1; i < tl.length; i++) if ((tl[i].terr[k] || 0) === 0 && (tl[i - 1].terr[k] || 0) > 0) { elim = i; break; }
          if (elim >= 0) {
            const p = pts[elim];
            x.beginPath(); x.arc(p.x, p.y, 3, 0, Math.PI * 2); x.fillStyle = f.color; x.fill();
            x.font = '11px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'bottom';
            x.fillText('💀', p.x, p.y - 3);
            x.textAlign = 'left'; x.textBaseline = 'top'; x.font = '600 10px "Plus Jakarta Sans", sans-serif';
          }
        }
      });
    }

    refresh();
    board.startView();
    // Prólogo cinematográfico: solo la primera vez (configurable en Ajustes).
    // Se omite en el tutorial de primer contacto (_tutorial).
    if (!g._tutorial && HF.introCrawl) HF.introCrawl(g);
    if (g.turn === 1 && g.mode !== 'skirmish' || g.mode === 'daily') {
      const m = g.meta || {};
      HF.modal(`<h3>${HF.esc(m.name || 'Desafío')}</h3><p>${goalText(g)}</p>${m.par ? `<div class="dim small">★ en ≤ ${m.par} turnos · ★ ${HF.CHTXT[m.challenge]}</div>` : ''}<br><button class="pri" id="x" style="width:100%">¡Vamos!</button>`, mm => mm.querySelector('#x').onclick = HF.closeModal);
    }
    const capi = g.cells.findIndex(c => c && c.o === P && c.cap);
    if (capi >= 0) board.centerOn(capi);
    info(`${goalText(g)}`);
    if (g.over) showEnd();
  };

  // ---------------------------------------------------------------------------
  // Enlace corto del mapa: federati.org/?seed=XXXXXXXXX
  // Una escaramuza es determinista (semilla + tamaño + bioma + facciones +
  // niebla + dificultad), así que 9 caracteres reproducen el mapa idéntico.
  // ---------------------------------------------------------------------------
  HF.shareMapLink = function (g) {
    if (!HF.links) return HF.toast('Enlaces no disponibles');
    if (!g) return;

    if (g.mode !== 'skirmish') {
      // Campaña y diario se identifican por su nivel/fecha; los mapas de la
      // comunidad llevan casillas editadas que una semilla no puede reproducir.
      return HF.toast(g.mode === 'online'
        ? 'Las partidas en línea se comparten desde su sala'
        : 'Solo las escaramuzas se comparten con enlace de semilla');
    }

    const short = HF.links.urlFromGame(g);
    if (!short) {
      if (HF.askShareBase) HF.askShareBase(() => HF.shareMapLink(g));
      return HF.toast('Configura la dirección pública para compartir enlaces');
    }

    const copy = (txt) => {
      const done = () => HF.toast('Enlace copiado', 2400);
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(txt).then(done).catch(() => { });
          return;
        }
      } catch (e) { }
      HF.toast('Copia el enlace del cuadro', 2400);
    };

    HF.modal(`<h3>🔗 Enlace del mapa</h3>
      <div class="dim small">9 caracteres. Quien lo abra jugará exactamente esta escaramucha.</div>
      <textarea readonly id="mapUrl" style="min-height:52px;margin-top:8px">${HF.esc(short)}</textarea>
      <div class="dim small" style="margin-top:4px">Semilla ${HF.esc(String(g.seed))} · ${HF.SIZES[HF.links.fromGame(g).size].name} · ${HF.BIOMES[g.biome].name}</div>
      <div class="row" style="margin-top:8px"><button id="cpMap" class="pri grow">Copiar enlace</button><button id="xMap">Cerrar</button></div>`, m => {
      const cp = m.querySelector('#cpMap');
      if (cp) cp.onclick = () => copy(short);
      m.querySelector('#xMap').onclick = HF.closeModal;
    });
  };

  // Guarda el nombre personal de un veterano (u.name). Vacío -> null.
  HF.setVeteranName = function (g, cellId, nuevoNombre) {
    const u = g.cells[cellId] && g.cells[cellId].u;
    if (!u) return;
    const txt = String(nuevoNombre || '').trim();
    u.name = (txt === '') ? null : txt.slice(0, 24);
  };
})(window);
