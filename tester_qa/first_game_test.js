'use strict';
// Primera partida ganable (acuario): inflación reducida solo en esa partida.
const fs=require('fs'),path=require('path'),vm=require('vm');
const HF={};const sandbox={console:{log:()=>{},warn:()=>{},error:console.error},HF,window:null};
sandbox.window=sandbox;vm.createContext(sandbox);
for(const f of ['util.js','config.js','data.js','mapgen.js','names.js','engine.js','inflation.js'])
  vm.runInContext(fs.readFileSync(path.join(__dirname,'..','js',f),'utf8'),sandbox);
HF.updateFog=()=>{};
let fail=0;const ok=(c,m)=>{console.log((c?'ok   ':'FAIL ')+m);if(!c)fail++;};
// Sin campos: balance general intacto
const full={id:0,inflacion:0.75};
ok(Math.abs(HF.multCoste(full,'unidades')-1.75)<1e-9,'sin inflCap: coste x1.75 (tope general 0.75)');
ok(Math.abs(HF.multProd(full)-0.25)<1e-9,'sin inflScale: producción x0.25 (tope general 0.75)');
// Primera partida: tope 0.25, pesos 0.5
const first={id:0,inflacion:0.75,inflCap:0.25,inflScale:0.5,metricaInflacion:{ratioInflacion:1}};
ok(Math.abs(HF.multCoste(first,'unidades')-1.125)<1e-9,'primera partida: coste x1.125');
ok(Math.abs(HF.multProd(first)-0.875)<1e-9,'primera partida: producción x0.875');
const I=HF.actualizarI_t(first);
ok(I<=0.25,'actualizarI_t respeta el tope 0.25 ('+I+')');
// Configuración de primer contacto en screens.js
const screens=fs.readFileSync(path.join(__dirname,'..','js','screens.js'),'utf8');
ok(/R: 7/.test(screens)&&/fog: 'EXPLORED'/.test(screens),'primer contacto R7 + semiexplorado');
ok(/goal: \{ type: 'conquer' \}/.test(screens),'se gana conquistando al enemigo');
ok(!/type: 'territory', n: 40/.test(screens),'sin objetivo de territorio en primera partida');
ok(/f\.inflCap = 0\.15; f\.inflScale = 0\.35/.test(screens),'inflación reducida aplicada a ambas facciones');
ok(/game\.f\[0\]\.gold \+= 40/.test(screens),'ventaja inicial solo en primera partida');
if(fail){console.error(fail+' fallos');process.exit(1);}
console.log('first_game_test OK');
