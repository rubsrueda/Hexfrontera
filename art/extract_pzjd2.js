const fs = require('fs');
const vm = require('vm');

const replayCode = fs.readFileSync(process.env.TEMP + '\\opencode\\pzjd2_replay_code.txt', 'utf8').trim();

const sandbox = {
  console,
  Buffer,
  Uint8Array,
  ArrayBuffer,
  TextEncoder,
  TextDecoder,
  Uint32Array,
  Int32Array,
  Map,
  Set,
  WeakMap,
  WeakSet,
  JSON,
  Math,
  Date,
  RegExp,
  Error,
  TypeError,
  RangeError,
  Promise,
  URL,
  URLSearchParams,
  encodeURIComponent,
  decodeURIComponent,
  escape,
  unescape,
  parseInt,
  parseFloat,
  isNaN,
  isFinite,
  NaN,
  Infinity,
  Object,
  Array,
  String,
  Number,
  Boolean,
  Symbol
};

sandbox.globalThis = sandbox;
sandbox.self = sandbox;
sandbox.window = sandbox;

sandbox.atob = (s) => Buffer.from(s, 'base64').toString('binary');
sandbox.btoa = (s) => Buffer.from(String(s), 'binary').toString('base64');
sandbox.structuredClone = (v) => JSON.parse(JSON.stringify(v));
sandbox.performance = { now: () => Date.now() };
sandbox.requestAnimationFrame = (fn) => setTimeout(() => fn(Date.now()), 0);
sandbox.cancelAnimationFrame = (id) => clearTimeout(id);
sandbox.addEventListener = () => {};
sandbox.removeEventListener = () => {};
sandbox.dispatchEvent = () => {};
sandbox.CustomEvent = class CustomEvent { constructor(t, o) { this.type = t; this.detail = o && o.detail; } };

const noop = () => {};
const canvasCtx = () => ({
  canvas: { width: 0, height: 0 },
  clearRect: noop,
  save: noop,
  restore: noop,
  beginPath: noop,
  moveTo: noop,
  lineTo: noop,
  closePath: noop,
  stroke: noop,
  fill: noop,
  arc: noop,
  fillText: noop,
  strokeText: noop,
  measureText: () => ({ width: 0 }),
  translate: noop,
  rotate: noop,
  scale: noop,
  setTransform: noop,
  drawImage: noop,
  clip: noop,
  rect: noop,
  setLineDash: noop,
  fillRect: noop,
  strokeRect: noop,
  createLinearGradient: () => ({ addColorStop: noop }),
  createRadialGradient: () => ({ addColorStop: noop }),
  quadraticCurveTo: noop,
  bezierCurveTo: noop,
  getImageData: () => ({ data: [] }),
  putImageData: noop,
  createPattern: () => null,
  arcTo: noop,
  ellipse: noop
});

sandbox.document = {
  createElement: (t) => {
    if (t === 'canvas') return { width: 0, height: 0, style: {}, getContext: () => canvasCtx(), toDataURL: () => '' };
    return {
      style: {},
      classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
      appendChild: noop,
      removeChild: noop,
      setAttribute: noop,
      getAttribute: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: noop,
      removeEventListener: noop,
      remove: noop,
      focus: noop,
      click: noop,
      innerHTML: '',
      textContent: '',
      value: '',
      children: [],
      dataset: {},
      getBoundingClientRect: () => ({ top: 0, left: 0, width: 0, height: 0 })
    };
  },
  getElementById: () => null,
  body: { appendChild: noop, removeChild: noop, classList: { add: noop, remove: noop, toggle: noop }, style: {} },
  documentElement: { style: {}, classList: { add: noop, remove: noop } },
  querySelector: () => null,
  querySelectorAll: () => [],
  addEventListener: noop,
  removeEventListener: noop,
  createDocumentFragment: () => ({ appendChild: noop, children: [] })
};

sandbox.navigator = { userAgent: 'node', platform: 'linux', language: 'es', onLine: true };
sandbox.location = { href: 'https://federati.org/?r=PZJD2', search: '?r=PZJD2', hash: '', origin: 'https://federati.org', pathname: '/' };

const storage = () => {
  const m = {};
  return {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); },
    removeItem: (k) => { delete m[k]; },
    clear: () => { for (const k of Object.keys(m)) delete m[k]; }
  };
};
sandbox.localStorage = storage();
sandbox.sessionStorage = storage();
sandbox.matchMedia = () => ({ matches: false, addEventListener: noop, removeEventListener: noop, addListener: noop, removeListener: noop });
sandbox.Audio = class { constructor() { this.style = {}; } play() { return Promise.resolve(); } pause() {} load() {} addEventListener() {} removeEventListener() {} };
sandbox.Image = class { set src(v) { this._src = v; if (this.onload) setTimeout(() => this.onload(), 0); } };
sandbox.Blob = globalThis.Blob;
sandbox.Response = globalThis.Response;
sandbox.DecompressionStream = globalThis.DecompressionStream;
sandbox.CompressionStream = globalThis.CompressionStream;
sandbox.fetch = async () => { throw new Error('fetch disabled in replay extraction'); };
sandbox.crypto = globalThis.crypto;
sandbox.alert = noop;
sandbox.confirm = () => true;
sandbox.prompt = () => null;
sandbox.getComputedStyle = () => ({ getPropertyValue: () => '' });
sandbox.ResizeObserver = class { observe() {} disconnect() {} };
sandbox.IntersectionObserver = class { observe() {} disconnect() {} };
sandbox.MutationObserver = class { observe() {} disconnect() {} };
sandbox.HTMLElement = class {};
sandbox.Node = class {};
sandbox.Event = class { constructor(t) { this.type = t; } };

const base = 'C:/DEV/Hexfrontera/js/';
const files = ['util.js', 'config.js', 'data.js', 'names.js', 'mapgen.js', 'engine.js', 'diplomacy.js', 'diplomacy_ai.js', 'ai.js', 'replay.js'];
for (const f of files) {
  vm.runInNewContext(fs.readFileSync(base + f, 'utf8'), sandbox, { filename: f });
}

const HF = sandbox.HF;

(async () => {
  const payload = await HF.decodeReplay(replayCode);
  console.log('--- REPLAY PAYLOAD HEADER ---');
  console.log('version:', payload.v);
  console.log('setup:', JSON.stringify(payload.setup, null, 2));
  console.log('total log actions:', payload.log.length);
  console.log('first 5 actions:', JSON.stringify(payload.log.slice(0, 5)));
  console.log('last 5 actions:', JSON.stringify(payload.log.slice(-5)));

  // Try instantiating newGame
  const g = HF.newGame(Object.assign({}, payload.setup, { isReplay: true }));
  console.log('newGame successful!');
  console.log('players:', g.f.map((f, i) => ({ i, name: f.name, tribe: f.tribe, human: f.human, ctrl: f.ctrl })));
  console.log('cells: ' + g.cells.length);
  console.log('initial fog mode:', g.fog);

  for (let i = 0; i < payload.log.length; i++) {
    const act = payload.log[i];
    try {
      HF.replayApply(g, act);
    } catch (err) {
      console.error(`Error applying action #${i} ${JSON.stringify(act)}:`, err.message);
      break;
    }
  }

  console.log('Simulation finished! Over:', g.over, 'Winner:', g.winner != null ? g.f[g.winner].name : 'none', 'Final turn:', g.turn);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
