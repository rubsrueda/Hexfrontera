/* ===========================================================================
 * links.js — Enlaces cortos de mapa (Federati)
 * ---------------------------------------------------------------------------
 * Una partida de escaramuza es determinista: con estos datos se reconstruye el
 * mapa idéntico sin base de datos.
 *
 *     semilla (30 bits) + tamaño (3) + bioma (4) + facciones (5) + niebla (3)
 *     + dificultad (3)  =  ~40 bits
 *
 * Se empaqueta con radix mixto, se le añade una firma de 5 bits (detecta ~97%
 * de las erratas) y se escribe en Base32 estilo Crockford (sin I, L, O, U para
 * no confundirlas con 1, 1, 0, V). Resultado: 9 caracteres.
 *
 *     https://federati.org/?seed=7K2M9QXAB
 *
 * Sin red, sin filas en la nube y sin códigos de 400 caracteres.
 * =========================================================================== */
(function (G) {
  var HF = G.HF = G.HF || {};

  // Crockford Base32: sin I, L, O, U.
  var ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  var BASE = ALPHABET.length;            // 32
  var CHARS = 9;                         // 45 bits
  var PAYLOAD_BITS = 40;
  var SEED_BITS = 30;
  var SEED_MAX = Math.pow(2, SEED_BITS); // 1 073 741 824

  var FOG = ['FULL', 'EXPLORED', 'NONE'];
  var DIFF = ['easy', 'normal', 'hard'];

  // Índices estables a partir de las claves de configuración (orden de CFG).
  function sizeKeys() { return Object.keys(HF.SIZES || { small: 1, medium: 1, large: 1 }); }
  function biomeKeys() { return Object.keys(HF.BIOMES || { plains: 1, forest: 1, archipelago: 1, mountains: 1 }); }
  function idxOf(list, value, dflt) {
    var i = list.indexOf(value);
    return i < 0 ? (dflt || 0) : i;
  }
  function clamped(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  // ---------- firma de 5 bits (CRC-5, detecta erratas) ----------
  // Polinomio x^5 + x^2 + 1 (0x05) sobre los 40 bits del payload, MSB primero.
  // Un carácter del token son 5 bits contiguos, así que cualquier errata de un
  // carácter es una ráfaga de longitud <= 5 y el CRC la detecta siempre.
  function signature(payload) {
    var crc = 0x1F;                       // init todo a 1
    for (var i = PAYLOAD_BITS - 1; i >= 0; i--) {
      var bit = Math.floor(payload / Math.pow(2, i)) % 2;
      var top = (crc >> 4) & 1;
      crc = (crc << 1) & 0x1F;
      if (top ^ bit) crc ^= 0x05;
    }
    return crc & 0x1F;
  }

  // ---------- codificación ----------
  /** Empaqueta una spec de partida en 40 bits. */
  function pack(spec) {
    spec = spec || {};
    var seed = (Number(spec.seed) >>> 0) % SEED_MAX;
    var v = seed;
    v = v * 3 + idxOf(sizeKeys(), spec.size);                 // 3 tamaños
    v = v * 4 + idxOf(biomeKeys(), spec.biome);               // 4 biomas
    v = v * 5 + clamped((Number(spec.n) | 0) - 2, 0, 4);      // 2..6 facciones
    v = v * 3 + idxOf(FOG, spec.fog);                         // 3 nieblas
    v = v * 3 + idxOf(DIFF, spec.difficulty);                 // 3 dificultades
    return v;
  }

  /** Desempaqueta 40 bits en una spec. */
  function unpack(v) {
    var diffI = v % 3; v = (v - diffI) / 3;
    var fogI = v % 3; v = (v - fogI) / 3;
    var nI = v % 5; v = (v - nI) / 5;
    var biomeI = v % 4; v = (v - biomeI) / 4;
    var sizeI = v % 3; v = (v - sizeI) / 3;
    var seed = v;
    var sk = sizeKeys(), bk = biomeKeys();
    return {
      seed: seed >>> 0,
      size: sk[sizeI] || 'small',
      biome: bk[biomeI] || 'plains',
      n: nI + 2,
      fog: FOG[fogI] || 'FULL',
      difficulty: DIFF[diffI] || 'normal'
    };
  }

  /** Spec → token de 9 caracteres. */
  function encode(spec) {
    var payload = pack(spec);
    var value = payload + signature(payload) * Math.pow(2, PAYLOAD_BITS);
    var out = '';
    for (var i = 0; i < CHARS; i++) {
      out += ALPHABET.charAt(value % BASE);
      value = Math.floor(value / BASE);
    }
    return out;
  }

  /** Normaliza lo que escribe el usuario: mayúsculas y alias I/L→1, O→0. */
  function normalize(token) {
    return String(token || '')
      .toUpperCase()
      .replace(/[\s\-_]/g, '')
      .replace(/[IL]/g, '1')
      .replace(/O/g, '0')
      .replace(/U/g, 'V');
  }

  /** Token → spec, o null si no es válido (longitud, alfabeto o firma). */
  function decode(token) {
    var t = normalize(token);
    if (t.length !== CHARS) return null;
    var value = 0;
    for (var i = CHARS - 1; i >= 0; i--) {
      var d = ALPHABET.indexOf(t.charAt(i));
      if (d < 0) return null;
      value = value * BASE + d;
    }
    var payload = value % Math.pow(2, PAYLOAD_BITS);
    var sig = Math.floor(value / Math.pow(2, PAYLOAD_BITS));
    if (sig !== signature(payload)) return null;
    return unpack(payload);
  }

  /** Token a partir de una partida viva (g). */
  function fromGame(g) {
    if (!g) return null;
    var sizes = sizeKeys(), size = 'medium';
    for (var i = 0; i < sizes.length; i++) {
      if (HF.SIZES[sizes[i]].R === g.R) { size = sizes[i]; break; }
    }
    return {
      seed: g.seed >>> 0,
      size: size,
      biome: g.biome,
      n: (g.f && g.f.length) || 2,
      fog: g.fog,
      difficulty: g.difficulty
    };
  }

  /** URL corta lista para compartir. Devuelve '' si no hay dominio público. */
  function url(spec) {
    var token = encode(spec);
    if (HF.shareUrl) return HF.shareUrl('seed', token);
    var base = HF.shareBase ? HF.shareBase() : '';
    return base ? base + '?seed=' + token : '';
  }
  function urlFromGame(g) {
    var spec = fromGame(g);
    return spec ? url(spec) : '';
  }

  /** ¿La URL actual trae un enlace de semilla? Devuelve la spec o null. */
  function fromUrl() {
    var loc = G.location || {};
    var search = String(loc.search || '');
    var hash = String(loc.hash || '');
    var m = /[?&](?:seed|s)=([A-Za-z0-9_-]{6,20})/.exec(search) ||
            /^#(?:seed|s)=([A-Za-z0-9_-]{6,20})$/.exec(hash);
    if (!m) return null;
    return decode(m[1]);
  }

  // ---------------------------------------------------------------------------
  // Enlaces cortos de mapas del editor: federati.org/?m=X9K2A
  // El código se resuelve contra la nube (sql/short_links.sql).
  // ---------------------------------------------------------------------------
  function shortMapFromUrl() {
    var loc = G.location || {};
    var search = String(loc.search || '');
    var hash = String(loc.hash || '');
    var m = /[?&](?:m|mapa)=([A-Za-z0-9]{4,10})/.exec(search) ||
            /^#(?:m|mapa)=([A-Za-z0-9]{4,10})$/.exec(hash);
    return m ? normalize(m[1]) : null;
  }
  function shortMapUrl(code) {
    var c = normalize(code);
    if (!c) return '';
    if (HF.shareUrl) return HF.shareUrl('m', c);
    var base = HF.shareBase ? HF.shareBase() : '';
    return base ? base + '?m=' + c : '';
  }

  // ---------------------------------------------------------------------------
  // Enlaces cortos de repetición: federati.org/?r=X9K2A
  // El código de la repetición completa se guarda en la nube y se resuelve al
  // abrirlo (misma tabla/RPC que los mapas del editor).
  // ---------------------------------------------------------------------------
  function shortReplayFromUrl() {
    var loc = G.location || {};
    var search = String(loc.search || '');
    var hash = String(loc.hash || '');
    var m = /[?&](?:r|rep)=([A-Za-z0-9]{4,10})/.exec(search) ||
            /^#(?:r|rep)=([A-Za-z0-9]{4,10})$/.exec(hash);
    return m ? normalize(m[1]) : null;
  }
  function shortReplayUrl(code) {
    var c = normalize(code);
    if (!c) return '';
    if (HF.shareUrl) return HF.shareUrl('r', c);
    var base = HF.shareBase ? HF.shareBase() : '';
    return base ? base + '?r=' + c : '';
  }

  // ---------------------------------------------------------------------------
  // Enlace simétrico de partida: federati.org/?p=X9K2A  (repetición)
  //                              federati.org/?p=X9K2A&jugar=1  (mapa desde cero)
  // Mismo código base (el corto que guarda la partida completa en la nube);
  // equivocarse al compartir se corrige añadiendo o quitando &jugar=1.
  // Compatibilidad: ?r=X9K2A sigue siendo repetición y ?r=X9K2A&jugar=1
  // también juega el mapa; ?seed=… sigue siendo mapa sin repetición.
  // ---------------------------------------------------------------------------
  function playFlag(search, hash) {
    return /[?&](?:jugar|play)=1(?:&|$)/.test(search) || /[?&]modo=(?:mapa|jugar)(?:&|$)/.test(search) ||
           /[&#](?:jugar|play)=1(?:&|$)/.test(hash);
  }
  function partidaFromUrl() {
    var loc = G.location || {};
    var search = String(loc.search || ''), hash = String(loc.hash || '');
    var m = /[?&](?:p|partida)=([A-Za-z0-9]{4,10})/.exec(search) ||
            /^#(?:p|partida)=([A-Za-z0-9]{4,10})/.exec(hash);
    if (m) return { code: normalize(m[1]), play: playFlag(search, hash) };
    var r = shortReplayFromUrl();
    if (r && playFlag(search, hash)) return { code: r, play: true };
    return null;
  }
  function partidaUrl(code, play) {
    var c = normalize(code);
    if (!c) return '';
    var base = HF.shareBase ? HF.shareBase() : '';
    if (!base) return '';
    return base + '?p=' + c + (play ? '&jugar=1' : '');
  }
  // Convierte un enlace de un modelo al otro tocando solo el parámetro.
  function togglePartidaUrl(url) {
    var u = String(url || '');
    if (/[?&](?:jugar|play)=1/.test(u)) return u.replace(/&(?:jugar|play)=1/, '').replace(/\?(?:jugar|play)=1&/, '?');
    if (/[?&](?:p|partida|r|rep)=[A-Za-z0-9]{4,10}/.test(u)) return u + (u.indexOf('?') >= 0 ? '&jugar=1' : '?jugar=1');
    return u;
  }

  // Reto por enlace: federati.org/?c=TOKEN (10 chars)
  // spec de semilla (40 bits) + turnos objetivo 1..15 (4 bits) + firma.
  // Objetivo: conquistar una capital rival en <= turnos.
  function encodeChallenge(spec, turns) {
    var payload = pack(spec) * 16 + clamped((Number(turns)|0)-1, 0, 14);
    var value = payload + signature(payload % Math.pow(2,PAYLOAD_BITS)) * Math.pow(2, 44);
    var out='';
    for (var i=0;i<10;i++){ out+=ALPHABET.charAt(value%BASE); value=Math.floor(value/BASE); }
    return out;
  }
  function decodeChallenge(token) {
    var t=normalize(token); if(t.length!==10) return null;
    var value=0;
    for(var i=9;i>=0;i--){var d=ALPHABET.indexOf(t.charAt(i)); if(d<0)return null; value=value*BASE+d;}
    var payload=value%Math.pow(2,44), sig=Math.floor(value/Math.pow(2,44));
    if(sig!==signature(payload%Math.pow(2,PAYLOAD_BITS))) return null;
    var turns=(payload%16)+1, spec=unpack(Math.floor(payload/16));
    spec.turns=turns; spec.goal={type:'capital', n:turns};
    return spec;
  }
  function challengeUrl(spec, turns){
    var token=encodeChallenge(spec,turns);
    if(HF.shareUrl) return HF.shareUrl('c',token);
    var base=HF.shareBase?HF.shareBase():'';
    return base?base+'?c='+token:'';
  }
  function challengeFromUrl(){
    var loc=G.location||{}, search=String(loc.search||''), hash=String(loc.hash||'');
    var m=/[?&](?:c|reto)=([A-Za-z0-9_-]{6,20})/.exec(search)||/^#(?:c|reto)=([A-Za-z0-9_-]{6,20})$/.exec(hash);
    return m?decodeChallenge(m[1]):null;
  }

  HF.links = {
    ALPHABET: ALPHABET,
    CHARS: CHARS,
    encode: encode,
    decode: decode,
    pack: pack,
    unpack: unpack,
    normalize: normalize,
    fromGame: fromGame,
    url: url,
    urlFromGame: urlFromGame,
    fromUrl: fromUrl,
    shortMapFromUrl: shortMapFromUrl,
    shortMapUrl: shortMapUrl,
    shortReplayFromUrl: shortReplayFromUrl,
    shortReplayUrl: shortReplayUrl,
    partidaFromUrl: partidaFromUrl,
    partidaUrl: partidaUrl,
    togglePartidaUrl: togglePartidaUrl,
    signature: signature,
    encodeChallenge: encodeChallenge,
    decodeChallenge: decodeChallenge,
    challengeUrl: challengeUrl,
    challengeFromUrl: challengeFromUrl
  };
})(window);
