// Música y Ambiente: solo suena uno de cada tipo a la vez (crossfade). Efecto: siempre encima.
const TYPES = {
  musica:   {label:'Música',   short:'MUS', color:'#3d7bff', icon:'i-music'},
  ambiente: {label:'Ambiente', short:'AMB', color:'#1fb565', icon:'i-wind'},
  efecto:   {label:'Efecto',   short:'FX',  color:'#ff6a13', icon:'i-zap'}
};
const files = new Map();     // nombre de archivo -> {name, token, path} (lo registra el proceso principal)
const api = window.sonidin;
const PITCH_URL = new URL('pitch.js', document.currentScript.src).href;   // procesador de cambio de tono
const audioURL = f => f.url || '/audio/' + f.token;   // web: blob del navegador · escritorio: servidor local
const players = new Map();   // id cue -> reproductor activo
const tails = new Set();     // efectos relanzados: la versión anterior que se está apagando con su fade out
let cues = [];               // {id,name,file,vol,fadeIn,fadeOut,loop,type,start,end,dur,tab,pitch,swap}
let tabs = [{id:1, name:'General'}], curTab = 1, tabUid = 2;
let sel = 0, editId = null, editMode = false, ctx = null, uid = 1;
const TOUCH_DELAY = 50;      // ms de espera en pantallas táctiles: si el dedo se desliza, es scroll y no suena

const $ = s => document.querySelector(s);
const fmt = t => !isFinite(t) ? '—' : Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0');
const fmt1 = t => !isFinite(t) ? '—' : Math.floor(t/60)+':'+(t%60).toFixed(1).padStart(4,'0');
const byId = id => cues.find(x=>x.id===id);
const ico = (id, cls='') => `<svg class="i ${cls}"><use href="#${id}"/></svg>`;
// región recortada: inicio y fin efectivos
const tStart = c => Math.max(0, +c.start || 0);
const tEnd = c => (c.end && isFinite(c.dur)) ? Math.min(c.end, c.dur) : (c.end || c.dur);
const isTrimmed = c => tStart(c) > 0 || (c.end && isFinite(c.dur) && c.end < c.dur - 0.01);

function audioCtx(){ if(!ctx) ctx = new (window.AudioContext||window.webkitAudioContext)(); if(ctx.state==='suspended') ctx.resume(); return ctx; }

/* ---------- tono e inversión L/R ---------- */
const MAX_PITCH = 12;        // semitonos hacia cada lado
const PITCH_TAIL = 100;      // ms: el cambio de tono entrega el audio ~70 ms después; no cortarle el final
const clampPitch = v => Math.max(-MAX_PITCH, Math.min(MAX_PITCH, Math.round(+v || 0)));
const pitchTxt = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v);
let pitchState = '', pitchLoad = null;   // '' sin cargar · 'ok' · 'fail'
function loadPitch(){
  return pitchLoad ||= Promise.resolve().then(()=>audioCtx().audioWorklet.addModule(PITCH_URL))
    .then(()=>{ pitchState = 'ok'; }, e=>{ pitchState = 'fail'; console.warn('cambio de tono', e); });
}
// entrada -> [L/R cruzados] -> [cambio de tono] -> volumen. Se puede rearmar mientras suena.
function route(c, p){
  p.in.disconnect(); p.split?.disconnect(); p.merge?.disconnect(); p.shift?.disconnect();
  let n = p.in;
  if(c.swap){
    p.split ||= ctx.createChannelSplitter(2); p.merge ||= ctx.createChannelMerger(2);
    n.connect(p.split); p.split.connect(p.merge, 0, 1); p.split.connect(p.merge, 1, 0); n = p.merge;
  }
  if((c.pitch || p.shift) && pitchState === 'ok'){   // si ya estaba puesto y vuelve a 0, se deja para no dar un salto
    p.shift ||= new AudioWorkletNode(ctx, 'pitch-shifter', {outputChannelCount:[2]});
    p.shift.parameters.get('ratio').value = 2 ** (c.pitch/12);
    n.connect(p.shift); n = p.shift;
  }
  n.connect(p.gain);
}
function dispose(p){
  clearTimeout(p.endT); p.kill(); p.in.disconnect(); p.gain.disconnect();
  if(p.shift){ p.shift.disconnect(); p.shift.port.postMessage('end'); }
}

/* ---------- carga de archivos ---------- */
// res = {files:[{name,token,path}], show:{cues}|null} — viene del proceso principal
// addRest: además del show, crear pads para los audios sueltos que no están en él
function ingest(res, addRest = true){
  if(!res) return;
  if(res.show){
    stopAll(true);
    setTabs(res.show.tabs, res.show.curTab);
    cues = (res.show.cues||[]).filter(c=>c && c.file).map(c=>newCue(c.file,c)); sel = 0; editId = null;
  }
  for(const f of res.files||[]) files.set(f.name, f);
  if(addRest){
    const used = new Set(cues.map(c=>c.file));
    [...files.keys()].filter(n=>!used.has(n)).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}))
      .forEach(n => cues.push(newCue(n)));
  }
  cues.forEach(probeDuration);
  if(cues.some(c=>c.pitch)) loadPitch();         // dejarlo listo antes del primer toque
  render();
}
function newCue(file, o={}){
  return {id:uid++, name:o.name ?? file.replace(/\.[^.]+$/,''), file, path:o.path || '', vol:o.vol ?? 1, fadeIn:o.fadeIn ?? 0,
          fadeOut:o.fadeOut ?? 1, loop:!!o.loop, start:+o.start||0, end:+o.end||0, type:TYPES[o.type] ? o.type : 'musica', dur:NaN,
          pitch:clampPitch(o.pitch), swap:!!o.swap,
          tab: tabs.some(t=>t.id===o.tab) ? o.tab : (o.tab != null ? tabs[0].id : curTab)};
}
// pestañas de un show (los shows viejos no tienen: todo va a "General")
function setTabs(list, cur){
  list = (Array.isArray(list) ? list : []).filter(t=>t && Number.isFinite(+t.id))
           .map(t=>({id:+t.id, name:String(t.name || 'Pestaña').slice(0,40)}));
  tabs = list.length ? list : [{id:1, name:'General'}];
  tabUid = Math.max(...tabs.map(t=>t.id)) + 1;
  curTab = tabs.some(t=>t.id===cur) ? cur : tabs[0].id;
}
function probeDuration(c){
  const f = files.get(c.file); if(!f || isFinite(c.dur)) return;
  const a = new Audio();
  a.preload='metadata'; a.src=audioURL(f);
  a.onloadedmetadata = ()=>{ c.dur=a.duration; a.removeAttribute('src'); updatePad(c); };
  a.onerror = ()=>{ a.removeAttribute('src'); decodeCue(c); };
}
// Plan B: decodificar el archivo completo con Web Audio (no depende del <audio> del navegador)
async function decodeCue(c){
  const f = files.get(c.file); if(!f) return false;
  try{
    const r = await fetch(audioURL(f)); if(!r.ok) throw new Error('no se pudo leer el archivo ('+r.status+')');
    c.buf = await audioCtx().decodeAudioData(await r.arrayBuffer()); c.dur = c.buf.duration; c.err = null;
  }
  catch(e){ c.err = (e && e.message) || 'no se pudo decodificar'; console.warn(c.file, e); }
  updatePad(c); return !c.err;
}

/* drag & drop de archivos y carpetas (el proceso principal recorre las carpetas) */
const drop = $('#drop'), main = $('#main');
['dragenter','dragover'].forEach(ev=>main.addEventListener(ev,e=>{e.preventDefault();drop.classList.add('over')}));
['dragleave','drop'].forEach(ev=>main.addEventListener(ev,e=>{e.preventDefault();drop.classList.remove('over')}));
main.addEventListener('drop', async e=>{
  if(api.fromDrop){ ingest(await api.fromDrop(e.dataTransfer)); return; }   // versión web
  const paths = [...e.dataTransfer.files].map(f=>api.pathFor(f)).filter(Boolean);
  if(paths.length) ingest(await api.scanPaths(paths));
});
$('#pickDir').onclick = async ()=>ingest(await api.pickFolder());
$('#pickFiles').onclick = async ()=>ingest(await api.pickFiles());

/* ---------- guardar / cargar show ---------- */
$('#saveShow').onclick = ()=>api.saveShow(showData(2));
$('#pickShow').onclick = async ()=>ingest(await api.openShow(), false);
$('#clearAll').onclick = ()=>{
  if(!cues.length || !confirm('¿Borrar todos los pads?')) return;
  stopAll(true); cues=[]; files.clear(); sel=0; editId=null; setTabs(); render();
};

/* ---------- reproducción ---------- */
function play(c){
  const f = files.get(c.file); if(!f || c.err){ flash(c); return; }
  // si está recortado, se usa el audio decodificado para cortar con precisión
  if(isTrimmed(c) && !c.buf){ decodeCue(c).then(ok=>ok && play(c)); return; }
  if(c.pitch && !pitchState){ loadPitch().then(()=>play(c)); return; }
  const ac = audioCtx();
  if(c.type === 'efecto') release(c); else stop(c, true);   // efecto relanzado: el disparo anterior se apaga con su fade out
  if(c.type !== 'efecto') cues.forEach(o=>{ if(o!==c && o.type===c.type) stop(o); });  // crossfade dentro del tipo
  const gain = ac.createGain(); gain.connect(ac.destination);
  gain.gain.setValueAtTime(0, ac.currentTime);
  // siempre estéreo: un archivo mono sale igual por los dos lados, también con L/R invertidos
  const input = new GainNode(ac, {channelCount:2, channelCountMode:'explicit'});
  let p;
  const ended = ()=>{
    const done = ()=>{ if(players.get(c.id)===p) cleanup(c.id); };
    if(p.shift) p.endT = setTimeout(done, PITCH_TAIL); else done();
  };
  if(c.buf){ // audio ya decodificado en memoria
    const s0 = tStart(c), e0 = tEnd(c), len = e0 - s0;
    let src = null, base = 0, pausedAt = 0;
    const kill = ()=>{ if(src){ src.onended = null; try{src.stop()}catch(e){} src.disconnect(); src = null; } };
    p = {gain, in:input, stopping:false, paused:false,
      startAt(off){
        if(p) clearTimeout(p.endT);
        kill(); off = Math.max(0, Math.min(off, len - 0.02));
        src = ac.createBufferSource(); src.buffer = c.buf; src.connect(input);
        src.loop = c.loop; src.loopStart = s0; src.loopEnd = e0;
        if(c.loop) src.start(0, s0+off); else src.start(0, s0+off, len-off);
        base = ac.currentTime - off;
        if(p) scheduleEnv(c, p);
        src.onended = ended;
      },
      kill,
      cur(){ if(p.paused || !src) return pausedAt; const e = ac.currentTime - base; return c.loop ? e % len : Math.min(e, len); },
      dur(){ return len; },
      setLoop(){ if(!p.paused) p.startAt(p.cur()); },
      pause(){ if(p.paused) return; pausedAt = p.cur(); p.paused = true; kill(); },
      resume(){ if(!p.paused) return; p.paused = false; p.startAt(pausedAt); },
      seek(x){ if(p.paused) pausedAt = Math.max(0, Math.min(x, len)); else p.startAt(x); }};
    p.startAt(0);
  } else {   // streaming desde el archivo (ideal para audios largos)
    const audio = new Audio(audioURL(f)); audio.loop = c.loop;
    ac.createMediaElementSource(audio).connect(input);
    p = {gain, in:input, stopping:false, paused:false,
      kill(){ p.dead = true; audio.pause(); audio.removeAttribute('src'); audio.load(); },
      cur(){ return audio.currentTime; },
      dur(){ return audio.duration; },
      setLoop(v){ audio.loop = v; },
      pause(){ audio.pause(); p.paused = true; },
      resume(){ audio.play(); p.paused = false; scheduleEnv(c, p); },
      seek(x){ audio.currentTime = Math.max(0, x); scheduleEnv(c, p); }};
    audio.onloadedmetadata = ()=>{ if(players.get(c.id)===p && !p.stopping) scheduleEnv(c, p); };
    audio.onended = ended;
    audio.play().catch(async e=>{
      // si lo cortaron antes de que arrancara (doble toque, cortar todo, efecto relanzado) no es un error:
      // no hay que relanzarlo por el plan B
      if(p.dead || players.get(c.id) !== p || (e && e.name === 'AbortError')) return;
      cleanup(c.id);
      if(await decodeCue(c)) play(c); else alert('No se pudo reproducir '+c.file+': '+c.err);
    });
  }
  route(c, p);
  players.set(c.id, p);
  scheduleEnv(c, p);
  updatePad(c);
}
// Volumen en el tiempo: sube durante el fade in y baja en el fade out final (si no es loop)
function scheduleEnv(c, p){
  if(!p || p.stopping || p.paused || !ctx) return;
  const g = p.gain.gain, now = ctx.currentTime, off = p.cur() || 0, len = p.dur(), v = +c.vol, fi = +c.fadeIn || 0, fo = +c.fadeOut || 0;
  const endFade = !c.loop && fo > 0 && isFinite(len);
  g.cancelScheduledValues(now);
  let v0 = (fi > 0 && off < fi) ? v*off/fi : v;
  if(endFade && off > len - fo) v0 = Math.min(v0, v*Math.max(0, len-off)/fo);
  g.setValueAtTime(v0, now);
  if(fi > 0 && off < fi) g.linearRampToValueAtTime(v, now + fi - off);
  if(endFade){ const fs = len - fo; if(off < fs) g.setValueAtTime(v, now + fs - off); g.linearRampToValueAtTime(0, now + len - off); }
}
function stop(c, instant=false){
  const p = players.get(c.id); if(!p) return;
  const fo = instant ? 0 : +c.fadeOut;
  if(fo<=0){ cleanup(c.id); return; }
  if(p.stopping) return; p.stopping = true;
  const t = ctx.currentTime, g = p.gain.gain;
  g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(0, t+fo);
  setTimeout(()=>{ if(players.get(c.id)===p) cleanup(c.id); }, fo*1000+30);
}
function cleanup(id){
  const p = players.get(id); if(!p) return;
  dispose(p);
  players.delete(id);
  const c = byId(id); if(c) updatePad(c);
}
// Suelta el reproductor actual del pad: deja de estar "sonando" y se apaga solo con su fade out,
// mientras el pad ya puede arrancar de nuevo (relanzar efectos).
function release(c){
  const p = players.get(c.id); if(!p) return;
  players.delete(c.id);
  const fo = p.paused ? 0 : +c.fadeOut || 0;
  const end = ()=>{ if(!tails.has(p)) return; tails.delete(p); dispose(p); };
  tails.add(p);
  if(fo <= 0){ end(); return; }
  p.stopping = true;
  const t = ctx.currentTime, g = p.gain.gain;
  g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(0, t+fo);
  setTimeout(end, fo*1000+30);
}
function stopAll(instant=false){
  cues.forEach(c=>stop(c,instant));
  if(instant) [...tails].forEach(p=>{ tails.delete(p); dispose(p); });
}
function toggle(c){ const p = players.get(c.id);
  if(c.type === 'efecto'){ play(c); return; }                              // efecto: cada toque lo relanza (se corta con su botón ■)
  if(p && p.paused && !p.stopping){ p.resume(); updatePad(c); return; }   // pad en pausa: sigue
  (p && !p.stopping) ? stop(c) : play(c); }

function flash(c){ const el=padEl(c); if(el){ el.classList.remove('err-flash'); void el.offsetWidth; el.classList.add('err-flash'); } }

/* ---------- grilla ---------- */
const grid = $('#grid'), tabsEl = $('#tabs');
const padEl = c => grid.querySelector(`.pad[data-id="${c.id}"]`);
// Tacto: esperar TOUCH_DELAY ms; si el dedo se desliza (o el navegador empieza a scrollear) no se dispara.
// Si se suelta antes del tiempo, se dispara al soltar. Con mouse o lápiz: al instante.
function tapOrScroll(e, fire){
  if(e.pointerType !== 'touch'){ fire(); return; }
  const sx = e.clientX, sy = e.clientY, id = e.pointerId;
  let done = false;
  const off = ()=>{ clearTimeout(timer); removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', cancel); };
  const go = ()=>{ if(done) return; done = true; off(); fire(); };
  const cancel = ev=>{ if(ev.pointerId !== id) return; done = true; off(); };
  const mv = ev=>{ if(ev.pointerId === id && Math.hypot(ev.clientX-sx, ev.clientY-sy) > 8) cancel(ev); };
  const up = ev=>{ if(ev.pointerId === id) go(); };
  const timer = setTimeout(go, TOUCH_DELAY);
  addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', cancel);
}
const tabCues = () => cues.filter(c=>c.tab===curTab);
function render(){
  const list = tabCues();
  drop.hidden = !!list.length;
  grid.innerHTML = '';
  list.forEach((c,i)=>{
    const el = document.createElement('div');
    el.className = 'pad'; el.dataset.id = c.id;
    el.innerHTML = `<div class="fill"></div><span class="n">${String(i+1).padStart(2,'0')}</span><span class="led"></span>
      <span class="pen">${ico('i-pen')}</span><span class="kill" title="Cortar">${ico('i-stop')}</span>
      <div class="name"></div><div class="time"></div>
      <div class="bl"><span class="tg"></span><span class="eq"><i></i><i></i><i></i></span><span class="lp"></span><span class="sc"></span><span class="sw"></span><span class="pt"></span><span class="tgi"></span></div>`;
    el.addEventListener('pointerdown', e=>{
      if(e.button>0) return;
      if(editMode){ startDrag(e, el, c); return; }     // modo edición: tocar = config, arrastrar = mover
      if(e.target.closest('.kill')){ e.stopPropagation(); stop(c); return; }   // ■ del efecto: cortar con su fade out
      tapOrScroll(e, ()=>{
        el.classList.add('pressed'); setTimeout(()=>el.classList.remove('pressed'),120);
        toggle(c);
      });
    });
    grid.appendChild(el); updatePad(c);
  });
  renderTabs(); refreshMarks(); fillEditor();
}
function updatePad(c){
  tabDots();
  const el = padEl(c); if(!el) return;
  const p = players.get(c.id), t = TYPES[c.type];
  el.classList.toggle('fx', c.type === 'efecto');
  if(el.dataset.type !== c.type){
    el.dataset.type = c.type;
    el.style.setProperty('--c', t.color);
    el.querySelector('.tg').textContent = t.short;
    el.querySelector('.tgi').innerHTML = ico(t.icon);
  }
  el.classList.toggle('playing', !!p);
  el.classList.toggle('paused', !!(p && p.paused));
  el.classList.toggle('missing', !files.has(c.file) || !!c.err);
  el.querySelector('.name').textContent = c.name;
  el.querySelector('.lp').innerHTML = c.loop ? ico('i-loop') : '';
  el.querySelector('.sc').innerHTML = isTrimmed(c) ? ico('i-scissors') : '';
  el.querySelector('.sw').innerHTML = c.swap ? ico('i-swap') : '';
  el.querySelector('.pt').textContent = c.pitch ? pitchTxt(c.pitch) : '';
  const tm = el.querySelector('.time');
  tm.title = c.err || '';
  if(!files.has(c.file)) tm.textContent = '⚠';
  else if(c.err) tm.textContent = '⚠';
  else if(!p){ tm.textContent = fmt(tEnd(c) - tStart(c)); el.querySelector('.fill').style.width = '0'; }
  if(c.id===editId) $('#ePrev').innerHTML = ico(p ? 'i-stop' : 'i-play');
}
function refreshMarks(){ cues.forEach(c=>{ const el=padEl(c); if(el) el.classList.toggle('editing', c.id===editId); }); }

/* ---------- arrastrar para reordenar ---------- */
function startDrag(e, el, c){
  const sx = e.clientX, sy = e.clientY; let ghost = null, dx = 0, dy = 0;
  const move = ev=>{
    if(!ghost){
      if(Math.hypot(ev.clientX-sx, ev.clientY-sy) < 8) return;
      const r = el.getBoundingClientRect(); dx = sx-r.left; dy = sy-r.top;
      ghost = el.cloneNode(true); ghost.classList.add('ghost'); ghost.classList.remove('editing');
      Object.assign(ghost.style, {width:r.width+'px', height:r.height+'px'});
      document.body.appendChild(ghost); el.classList.add('placeholder');
    }
    ev.preventDefault();
    ghost.style.left = (ev.clientX-dx)+'px'; ghost.style.top = (ev.clientY-dy)+'px';
    const hit = document.elementFromPoint(ev.clientX, ev.clientY);
    const tab = hit?.closest('.tab');                                 // soltar sobre una pestaña = mover ahí
    document.querySelectorAll('#tabs .tab.target').forEach(t=>{ if(t!==tab) t.classList.remove('target'); });
    if(tab && +tab.dataset.id !== curTab) tab.classList.add('target');
    const over = hit?.closest('.pad');
    if(over && over!==el && over.parentNode===grid){
      const list = [...grid.children], a = list.indexOf(el), b = list.indexOf(over);
      grid.insertBefore(el, a<b ? over.nextSibling : over);
    }
    const m = $('#main').getBoundingClientRect();                     // auto-scroll en los bordes
    if(ev.clientY > m.bottom-40) $('#main').scrollTop += 12; else if(ev.clientY < m.top+40) $('#main').scrollTop -= 12;
  };
  const up = ()=>{
    removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
    if(!ghost){ openEditor(c.id); return; }
    ghost.remove(); el.classList.remove('placeholder');
    const target = document.querySelector('#tabs .tab.target');
    if(target){
      target.classList.remove('target');
      c.tab = +target.dataset.id;                                     // va al final de esa pestaña
      cues = cues.filter(x=>x!==c).concat(c);
      if(editId===c.id) editId = null;
      render();
      const t = document.querySelector(`#tabs .tab[data-id="${c.tab}"]`);
      if(t){ t.classList.add('got'); setTimeout(()=>t.classList.remove('got'), 500); }
      return;
    }
    // reordenar solo dentro de la pestaña actual, sin tocar el orden de las demás
    const inTab = [...grid.children].map(x=>byId(+x.dataset.id));
    let k = 0; cues = cues.map(x=> x.tab===curTab ? inTab[k++] : x);
    render();
  };
  addEventListener('pointermove', move, {passive:false}); addEventListener('pointerup', up); addEventListener('pointercancel', up);
}

/* ---------- pestañas ---------- */
function renderTabs(){
  tabsEl.innerHTML = '';
  tabs.forEach(t=>{
    const b = document.createElement('div');
    b.className = 'tab' + (t.id===curTab ? ' on' : ''); b.dataset.id = t.id;
    const n = cues.filter(c=>c.tab===t.id).length;
    b.innerHTML = `<span class="dots"></span><span class="tn"></span><span class="tc">${n}</span>` +
                  (tabs.length > 1 ? `<span class="tx" title="Borrar pestaña">${ico('i-x')}</span>` : '');
    b.querySelector('.tn').textContent = t.name;
    b.addEventListener('click', e=>{
      if(e.target.closest('.tx')){ if(editMode) deleteTab(t.id); return; }
      if(t.id !== curTab){ curTab = t.id; editId = null; render(); main.scrollTop = 0; return; }
      if(editMode) renameTab(b, t);                                  // modo edición: tocar la pestaña abierta = renombrar
    });
    tabsEl.appendChild(b);
  });
  const add = document.createElement('button');
  add.className = 'tab-add'; add.dataset.tip = 'Nueva pestaña'; add.innerHTML = ico('i-plus');
  add.onclick = ()=>{
    const t = {id:tabUid++, name:'Pestaña '+(tabs.length+1)};
    tabs.push(t); curTab = t.id; editId = null; render(); main.scrollTop = 0;
    if(editMode) renameTab(tabsEl.querySelector(`.tab[data-id="${t.id}"]`), t);
  };
  tabsEl.appendChild(add);
  tabDots();
  tabsEl.querySelector('.tab.on')?.scrollIntoView({block:'nearest', inline:'nearest'});
}
// puntitos de color en cada pestaña con lo que está sonando adentro
function tabDots(){
  tabsEl.querySelectorAll('.tab').forEach(b=>{
    const id = +b.dataset.id, types = [];
    players.forEach((p,k)=>{ const c = byId(k); if(c && c.tab===id && !types.includes(c.type)) types.push(c.type); });
    const key = types.join(','), d = b.querySelector('.dots');
    if(d.dataset.k !== key){ d.dataset.k = key; d.innerHTML = types.map(t=>`<i style="--c:${TYPES[t].color}"></i>`).join(''); }
  });
}
function renameTab(b, t){
  const tn = b && b.querySelector('.tn'); if(!tn) return;
  const inp = document.createElement('input');
  inp.className = 'tn-in'; inp.value = t.name; inp.maxLength = 40; inp.spellcheck = false;
  tn.replaceWith(inp); inp.focus(); inp.select();
  let cancel = false;
  inp.addEventListener('keydown', e=>{
    if(e.key==='Enter') inp.blur();
    if(e.key==='Escape'){ cancel = true; e.stopPropagation(); inp.blur(); }   // Esc acá solo cancela el nombre
  });
  inp.addEventListener('blur', ()=>{ if(!cancel && inp.value.trim()) t.name = inp.value.trim(); renderTabs(); });
  ['click','pointerdown'].forEach(ev=>inp.addEventListener(ev, e=>e.stopPropagation()));
}
function deleteTab(id){
  if(tabs.length < 2) return;
  const t = tabs.find(x=>x.id===id), mine = cues.filter(c=>c.tab===id);
  const rest = tabs.filter(x=>x.id!==id), dest = rest[0];
  if(mine.length && !confirm(`La pestaña "${t.name}" tiene ${mine.length} pad${mine.length>1?'s':''}.\nSe van a pasar a "${dest.name}".\n\n¿Borrar la pestaña?`)) return;
  mine.forEach(c=>{ c.tab = dest.id; });
  tabs = rest;
  if(curTab===id){ curTab = dest.id; editId = null; }
  render();
}

/* ---------- modo edición ---------- */
function setEditMode(on){
  editMode = on;
  document.body.classList.toggle('edit', on);
  $('#editMode').classList.toggle('on', on);
  if(!on) openEditor(null);
}
$('#editMode').onclick = ()=>setEditMode(!editMode);

/* ---------- editor ---------- */
const tyWrap = $('#eTypes');
Object.entries(TYPES).forEach(([k,t])=>{
  const b = document.createElement('button'); b.className='ib sm ty led'; b.style.setProperty('--tc',t.color); b.dataset.t=k;
  b.dataset.tip = t.label; b.innerHTML = ico(t.icon);
  b.onclick = ()=>{ const c=byId(editId); if(c){ c.type=k; updatePad(c); fillEditor(); } };
  tyWrap.appendChild(b);
});
function openEditor(id){
  editId = id; fillEditor(); refreshMarks();
  const c = byId(id);
  if(c && !c.buf && files.has(c.file) && !c.err) decodeCue(c).then(()=>{ if(editId===c.id) fillEditor(); });
}
function fillEditor(){
  const c = byId(editId);
  $('#editor').hidden = !c; if(!c){ editId = null; return; }
  $('#editor').style.setProperty('--ec', TYPES[c.type].color);
  $('#eName').value = c.name; $('#eFile').textContent = c.file; $('#eFile').title = c.file;
  $('#eVol').value = c.vol; volUI(c);
  $('#eLoop').classList.toggle('on', c.loop);
  $('#eSwap').classList.toggle('on', c.swap);
  $('#ePitch').textContent = pitchTxt(c.pitch);
  $('#ePrev').innerHTML = ico(players.has(c.id) ? 'i-stop' : 'i-play');
  tyWrap.querySelectorAll('.ty').forEach(b=>b.classList.toggle('on', b.dataset.t===c.type));
  trimUI(c); hfFill();
}
document.querySelectorAll('.step[data-k]').forEach(b=>b.onclick = ()=>{
  const c = byId(editId); if(!c) return;
  c[b.dataset.k] = Math.max(0, Math.min(30, Math.round(((+c[b.dataset.k]||0) + +b.dataset.d)*10)/10));
  trimUI(c); scheduleEnv(c, players.get(c.id));
});
function volUI(c){ $('#eVolTxt').textContent = Math.round(c.vol*100)+'%'; $('#eVol').style.setProperty('--p', (c.vol/1.5*100)+'%'); }
$('#eName').oninput = e=>{ const c=byId(editId); c.name=e.target.value; updatePad(c); };
$('#eVol').oninput = e=>{ const c=byId(editId); c.vol=+e.target.value; volUI(c);
  scheduleEnv(c, players.get(c.id)); };
$('#eLoop').onclick = ()=>{ const c=byId(editId); c.loop=!c.loop; const p=players.get(c.id); if(p) p.setLoop(c.loop); updatePad(c); fillEditor(); };
$('#eSwap').onclick = ()=>{ const c=byId(editId); if(!c) return; c.swap=!c.swap; const p=players.get(c.id); if(p) route(c,p); updatePad(c); fillEditor(); };
document.querySelectorAll('.step[data-pitch]').forEach(b=>b.onclick = async ()=>{
  const c = byId(editId); if(!c) return;
  c.pitch = clampPitch(c.pitch + +b.dataset.pitch); updatePad(c); fillEditor();
  await loadPitch();
  if(pitchState === 'fail'){ c.pitch = 0; updatePad(c); fillEditor(); alert('No se pudo activar el cambio de tono en este equipo.'); return; }
  const p = players.get(c.id); if(p) route(c, p);
});
$('#ePrev').onclick = ()=>{ const c=byId(editId); if(!c) return; const p = players.get(c.id); (p && !p.stopping) ? stop(c) : play(c); };
$('#eClose').onclick = ()=>openEditor(null);
$('#eDel').onclick = ()=>{
  const i = cues.findIndex(x=>x.id===editId); if(i<0) return;
  const c = cues[i]; stop(c,true); cues.splice(i,1);
  if(!cues.some(x=>x.file===c.file)) files.delete(c.file);
  editId = null; render();
};


function hfFill(){ document.querySelectorAll('.hf input').forEach(i=>i.style.setProperty('--p', ((i.value-i.min)/(i.max-i.min)*100)+'%')); }
document.querySelectorAll('.hf input').forEach(i=>i.addEventListener('input', hfFill));

/* ---------- recorte con forma de onda ---------- */
const wave = $('#wave');
function peaks(c, n){
  if(c.peaks && c.peaks.length===n) return c.peaks;
  const b = c.buf, chs = [...Array(b.numberOfChannels).keys()].map(i=>b.getChannelData(i));
  const step = Math.max(1, Math.floor(b.length/n)), out = new Float32Array(n);
  for(let i=0;i<n;i++){
    let m = 0; const s = i*step, e = Math.min(b.length, s+step);
    for(const d of chs) for(let j=s;j<e;j+=4){ const v = Math.abs(d[j]); if(v>m) m=v; }
    out[i] = m;
  }
  return c.peaks = out;
}
function drawWave(c){
  const dpr = devicePixelRatio||1, w = wave.clientWidth, h = wave.clientHeight;
  if(!w) return;
  if(wave.width !== w*dpr){ wave.width = w*dpr; wave.height = h*dpr; }
  const g = wave.getContext('2d'); g.setTransform(dpr,0,0,dpr,0,0); g.clearRect(0,0,w,h);
  const col = TYPES[c.type].color;
  if(!c.buf){ g.fillStyle='#8d897f'; g.font='600 12px system-ui'; g.textAlign='center'; g.fillText(c.err?'⚠':'…', w/2, h/2+4); return; }
  const d = c.dur, x0 = tStart(c)/d*w, x1 = tEnd(c)/d*w, pk = peaks(c, Math.floor(w));
  for(let x=0;x<pk.length;x++){
    const a = Math.min(1, pk[x]*1.1)*(h/2-4), inside = x>=x0 && x<=x1;
    g.fillStyle = inside ? col : '#4a4b46';
    g.fillRect(x, h/2-a, 1, Math.max(1,a*2));
  }
  g.fillStyle = '#0000004d'; g.fillRect(0,0,x0,h); g.fillRect(x1,0,w-x1,h);
  // fades: se oscurece lo que queda "por encima" de la rampa
  const fi = fadeX(c, w), fiX = x0 + fi.in, foX = x1 - fi.out;
  g.fillStyle = '#1c1d1bc0';
  g.beginPath(); g.moveTo(x0,0); g.lineTo(fiX,0); g.lineTo(x0,h); g.closePath(); g.fill();
  g.beginPath(); g.moveTo(foX,0); g.lineTo(x1,0); g.lineTo(x1,h); g.closePath(); g.fill();
  g.strokeStyle = '#eeeae0'; g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(x0,h); g.lineTo(fiX,0); g.moveTo(foX,0); g.lineTo(x1,h); g.stroke();
  for(const x of [fiX, foX]){                    // manijas de fade (arriba)
    g.fillStyle = col; g.fillRect(x-6, 0, 12, 12);
    g.strokeStyle = '#eeeae0'; g.lineWidth = 1.5; g.strokeRect(x-6+.75, .75, 10.5, 10.5);
  }
  for(const x of [x0,x1]){                       // manijas de recorte (medio)
    g.fillStyle = '#eeeae0'; g.fillRect(x-1,0,2,h);
    g.beginPath(); g.arc(x, h/2, 8, 0, Math.PI*2); g.fill();
    g.fillStyle = '#1c1d1b'; g.fillRect(x-1,h/2-4,2,8);
  }
  const p = players.get(c.id);                   // cabezal de reproducción
  if(p && c.buf){ const x = (tStart(c)+p.cur())/d*w; g.fillStyle='#ffffff'; g.fillRect(x-1,0,2,h); }
}
function fadeX(c, w){ const k = w / c.dur, len = tEnd(c) - tStart(c);
  const fin = Math.min(+c.fadeIn||0, len), fout = Math.min(+c.fadeOut||0, Math.max(0, len - fin));
  return {in: fin*k, out: fout*k}; }
function trimUI(c){
  const s = tStart(c), e = tEnd(c);
  $('#eTrimTxt').innerHTML = `${fmt1(s)} → ${fmt1(e)}<br><b>${fmt1(e-s)}</b>`;
  $('#eIn').textContent = (+c.fadeIn).toFixed(1)+'s'; $('#eOut').textContent = (+c.fadeOut).toFixed(1)+'s';
  drawWave(c);
}
let drag = null;
wave.addEventListener('pointerdown', e=>{
  const c = byId(editId); if(!c || !c.buf) return;
  const r = wave.getBoundingClientRect(), x = e.clientX-r.left, y = e.clientY-r.top;
  if(y < r.height*0.35){                         // franja de arriba: manijas de fade
    const f = fadeX(c, r.width), fiX = tStart(c)/c.dur*r.width + f.in, foX = tEnd(c)/c.dur*r.width - f.out;
    drag = Math.abs(x-fiX) <= Math.abs(x-foX) ? 'fin' : 'fout';
  } else {
    const t = x/r.width*c.dur;
    drag = Math.abs(t-tStart(c)) < Math.abs(t-tEnd(c)) ? 'start' : 'end';
  }
  wave.setPointerCapture(e.pointerId); moveHandle(e);
});
wave.addEventListener('pointermove', e=>{ if(drag) moveHandle(e); });
wave.addEventListener('pointerup', ()=>{ drag = null; });
function moveHandle(e){
  const c = byId(editId), r = wave.getBoundingClientRect();
  const t = Math.max(0, Math.min(c.dur, (e.clientX-r.left)/r.width*c.dur));
  const len = tEnd(c) - tStart(c), r1 = v => Math.round(v*10)/10;
  if(drag==='start') c.start = Math.min(t, tEnd(c)-0.1);
  else if(drag==='end') c.end = Math.max(t, tStart(c)+0.1);
  else if(drag==='fin') c.fadeIn = r1(Math.max(0, Math.min(t - tStart(c), len - (+c.fadeOut||0))));
  else if(drag==='fout') c.fadeOut = r1(Math.max(0, Math.min(tEnd(c) - t, len - (+c.fadeIn||0))));
  trimUI(c); updatePad(c);
  if(drag==='fin' || drag==='fout') scheduleEnv(c, players.get(c.id));
}
// quitar silencios del inicio y del final (umbral ≈ -46 dB)
$('#eAuto').onclick = ()=>{
  const c = byId(editId); if(!c || !c.buf) return;
  const b = c.buf, chs = [...Array(b.numberOfChannels).keys()].map(i=>b.getChannelData(i)), th = 0.005;
  const loud = i => chs.some(d=>Math.abs(d[i])>th);
  let s = 0, e = b.length-1;
  while(s<e && !loud(s)) s++;
  while(e>s && !loud(e)) e--;
  const pad = 0.05*b.sampleRate;                 // dejar 50 ms de aire
  c.start = Math.max(0,(s-pad)/b.sampleRate); c.end = Math.min(c.dur,(e+pad)/b.sampleRate);
  trimUI(c); updatePad(c);
};
$('#eTrimReset').onclick = ()=>{ const c = byId(editId); if(!c) return; c.start = 0; c.end = 0; c.fadeIn = 0; c.fadeOut = 0; trimUI(c); updatePad(c); };
addEventListener('resize', ()=>{ const c = byId(editId); if(c) drawWave(c); });

drop.onclick = ()=>$('#pickDir').click();

/* ---------- barra de música (la que está sonando ahora) ---------- */
let plId = null;
function currentMusic(){
  let id = null;
  players.forEach((p,k)=>{ const c = byId(k); if(c && c.type==='musica' && !p.stopping) id = k; });
  return id;
}
function updatePlayer(){
  const id = currentMusic(), bar = $('#player');
  bar.hidden = id===null;
  if(id===null){ plId = null; return; }
  const c = byId(id), p = players.get(id), cur = p.cur(), d = p.dur();
  if(plId !== id){ plId = id; $('#plVol').value = c.vol; $('#plVol').style.setProperty('--p', (c.vol/1.5*100)+'%'); }
  $('#plName').textContent = c.name;
  $('#plBar i').style.width = isFinite(d) ? (cur/d*100)+'%' : '0';
  $('#plCur').textContent = fmt(cur); $('#plRem').textContent = '-'+fmt(d-cur);
  bar.classList.toggle('paused', p.paused);
  const want = p.paused ? 'i-play' : 'i-pause', btn = $('#plPlay');
  if(btn.dataset.ic !== want){ btn.dataset.ic = want; btn.innerHTML = ico(want); }
}
$('#plPlay').onclick = ()=>{ const p = players.get(plId); if(!p) return; p.paused ? p.resume() : p.pause(); updatePad(byId(plId)); };
$('#plRestart').onclick = ()=>{ const p = players.get(plId); if(p) p.seek(0); };
$('#plStop').onclick = ()=>{ const c = byId(plId); if(c){ const p = players.get(c.id); if(p && p.paused){ cleanup(c.id); } else stop(c); } };
$('#plVol').oninput = e=>{
  const c = byId(plId); if(!c) return; c.vol = +e.target.value; e.target.style.setProperty('--p', (c.vol/1.5*100)+'%');
  scheduleEnv(c, players.get(c.id));
  if(c.id===editId) fillEditor();
};
const plBar = $('#plBar'); let seeking = false;
function seekTo(e){ const p = players.get(plId); if(!p) return; const r = plBar.getBoundingClientRect();
  p.seek(Math.max(0, Math.min(1, (e.clientX-r.left)/r.width)) * p.dur()); }
plBar.addEventListener('pointerdown', e=>{ seeking = true; plBar.setPointerCapture(e.pointerId); seekTo(e); });
plBar.addEventListener('pointermove', e=>{ if(seeking) seekTo(e); });
plBar.addEventListener('pointerup', ()=>{ seeking = false; });

/* ---------- progreso ---------- */
(function tick(){
  players.forEach((p,id)=>{
    const el = grid.querySelector(`.pad[data-id="${id}"]`); if(!el) return;
    const cur = p.cur(), d = p.dur();
    el.querySelector('.fill').style.width = isFinite(d) ? (cur/d*100)+'%' : '0';
    el.querySelector('.time').textContent = '-'+fmt(d-cur);
    if(id===editId) drawWave(byId(id));
  });
  updatePlayer();
  requestAnimationFrame(tick);
})();

/* ---------- teclado (Esc = fade out de todo, como seguridad) ---------- */
document.addEventListener('keydown', e=>{
  if(e.key==='Escape'){ e.preventDefault(); e.target.blur(); $('#netModal').hidden = true; stopAll(e.shiftKey); }
  if(e.key==='Enter' && e.target.id==='eName') e.target.blur();
});
document.addEventListener('mouseup', e=>{ if(e.target.closest('button,label')) setTimeout(()=>{ const a = document.activeElement; if(a && !(a.tagName === 'INPUT' && a.type === 'text')) a.blur?.(); },0); });
window.addEventListener('beforeunload', e=>{ if(players.size){ e.preventDefault(); e.returnValue=''; } });

/* ---------- pantalla completa ---------- */
const fullBtn = $('#fullBtn');
if(!document.fullscreenEnabled) fullBtn.hidden = true;
fullBtn.onclick = ()=>{ document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(()=>{}); };
document.addEventListener('fullscreenchange', ()=>{
  const on = !!document.fullscreenElement;
  fullBtn.innerHTML = ico(on ? 'i-min' : 'i-max'); fullBtn.classList.toggle('on', on); fullBtn.dataset.tip = on ? 'Salir de pantalla completa' : 'Pantalla completa';
});

/* ---------- cortar todo (mantener 1 segundo) ---------- */
const panic = $('#panic'); let panicT = null;
function panicCancel(){ clearTimeout(panicT); panic.classList.remove('hold'); }
panic.addEventListener('pointerdown', e=>{
  e.preventDefault(); panic.classList.add('hold');
  panicT = setTimeout(()=>{ stopAll(true); panic.classList.remove('hold'); panic.classList.add('done'); setTimeout(()=>panic.classList.remove('done'),300); }, 1000);
});
['pointerup','pointerleave','pointercancel'].forEach(ev=>panic.addEventListener(ev, panicCancel));

/* ---------- que la pantalla no se apague ---------- */
let wakeLock = null;
async function keepAwake(){
  try{ if('wakeLock' in navigator && !wakeLock && document.visibilityState==='visible'){
    wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', ()=>{ wakeLock = null; }); } }catch(e){}
}
document.addEventListener('pointerdown', keepAwake);
document.addEventListener('visibilitychange', keepAwake);
keepAwake();

/* ---------- guardado automático (en disco, con las rutas reales de los audios) ---------- */
let lastSaved = '';
function showData(indent){
  return JSON.stringify({version:5, curTab, tabs, cues:cues.map(({name,file,vol,fadeIn,fadeOut,loop,type,start,end,path,tab,pitch,swap})=>
    ({name,file,path:(files.get(file)||{}).path || path || '',vol,fadeIn,fadeOut,loop,type,start,end,tab,pitch,swap}))}, null, indent);
}
setInterval(()=>{ const d = showData(); if(d !== lastSaved){ api.saveState(d); lastSaved = d; } }, 1500);
addEventListener('pagehide', ()=>api.saveState(showData()));
render();
api.loadState().then(r=>{
  if(r && r.show && !cues.length && tabs.length === 1){ ingest(r, false); }
  lastSaved = showData();
});

/* ---------- control remoto: publicar el estado y recibir órdenes ---------- */
function remoteState(){
  const num = new Map();
  return {
    tabs,
    cues: cues.map(c=>{ const n = (num.get(c.tab) || 0) + 1; num.set(c.tab, n);
      return {id:c.id, n, tab:c.tab, name:c.name, type:c.type, loop:c.loop, trim:!!isTrimmed(c), vol:c.vol,
              len:tEnd(c)-tStart(c), missing:!files.has(c.file) || !!c.err}; }),
    playing: [...players].map(([id,p])=>({id, paused:!!p.paused, stopping:!!p.stopping}))
  };
}
let lastPub = '', hadPlayers = false;
setInterval(()=>{
  const s = remoteState(), j = JSON.stringify(s);
  if(j !== lastPub){ lastPub = j; api.publish(s); }
  if(players.size || hadPlayers){ api.tick([...players].map(([id,p])=>[id, p.cur(), p.dur()])); hadPlayers = players.size > 0; }
}, 100);

function pressFx(c){ const el = padEl(c); if(el){ el.classList.add('pressed'); setTimeout(()=>el.classList.remove('pressed'),120); } }
api.onCommand(m=>{
  const c = m.id != null ? byId(m.id) : null, p = c && players.get(c.id);
  switch(m.cmd){
    case 'toggle':  if(c){ pressFx(c); toggle(c); } break;
    case 'stopAll': stopAll(!!m.instant); break;
    case 'pause':   if(p && !p.stopping){ p.paused ? p.resume() : p.pause(); updatePad(c); } break;
    case 'restart': if(p) p.seek(0); break;
    case 'stop':    if(p){ p.paused ? cleanup(c.id) : stop(c); } break;
    case 'seek':    if(p && isFinite(p.dur())) p.seek(Math.max(0, Math.min(1, +m.frac || 0)) * p.dur()); break;
    case 'vol':
      if(!c) break;
      c.vol = Math.max(0, Math.min(1.5, +m.value || 0));
      scheduleEnv(c, p);
      if(c.id===editId) fillEditor();
      if(c.id===plId){ $('#plVol').value = c.vol; $('#plVol').style.setProperty('--p', (c.vol/1.5*100)+'%'); }
      break;
  }
});

/* ---------- modal con el QR ---------- */
// Versión web: no hay control remoto (no hay servidor local). En su lugar se ofrece la app para Windows.
const RELEASES = 'https://github.com/pederseo-dev/sonidin-3000/releases/latest';
if(api.web){
  $('#getApp').href = RELEASES; $('#getApp').hidden = false;
  const dl = $('#dropApp a'); dl.href = RELEASES; dl.addEventListener('click', e=>e.stopPropagation());   // no abrir el selector de carpeta
  $('#dropApp').hidden = false;
  $('#netModal').classList.add('web');
  $('#net').dataset.tip = 'Control remoto (app para Windows)';
}
function showWebRemote(){
  $('#netModal').hidden = false;
  $('#nmQr').innerHTML = `<div class="nm-web">${ico('i-phone')}<b>El control remoto está en la app para Windows</b>
    <span>Se instala en la PC conectada a los parlantes. Con el celular se escanea un QR y los pads se manejan desde cualquier lugar de la sala, sin internet.</span>
    <a class="nm-dl" href="${RELEASES}" target="_blank" rel="noopener">${ico('i-desk')} Descargar para Windows</a></div>`;
  $('#nmUrl').hidden = true; $('#nmIfs').innerHTML = ''; $('#nmCnt').textContent = '';
  $('#nmFoot').textContent = 'Gratis · código abierto';
}
let netInfo = null, netSel = 0, clients = 0;
function drawNet(){
  const u = netInfo && netInfo.urls[netSel];
  $('#nmQr').innerHTML = u ? u.svg : 'No se encontró ninguna red.<br>Conectá esta PC a un wifi o router.';
  $('#nmUrl').textContent = u ? u.url.replace(/\/$/,'') : '—';
  $('#nmIfs').innerHTML = '';
  if(netInfo && netInfo.urls.length > 1) netInfo.urls.forEach((x,i)=>{
    const b = document.createElement('button'); b.textContent = x.name + ' · ' + x.ip; b.className = i===netSel ? 'on' : '';
    b.onclick = ()=>{ netSel = i; drawNet(); }; $('#nmIfs').appendChild(b);
  });
  $('#nmCnt').textContent = clients === 1 ? '1 conectado' : clients + ' conectados';
}
$('#net').onclick = async ()=>{ if(api.web){ showWebRemote(); return; } $('#netModal').hidden = false; netInfo = await api.netInfo(); netSel = Math.min(netSel, Math.max(0, netInfo.urls.length-1)); drawNet(); };
$('#nmClose').onclick = ()=>{ $('#netModal').hidden = true; };
$('#netModal').addEventListener('pointerdown', e=>{ if(e.target.id==='netModal') $('#netModal').hidden = true; });
api.onClients(n=>{
  clients = n;
  $('#net').classList.toggle('live', n > 0);
  $('#netCnt').textContent = n || '';
  $('#net').dataset.tip = n ? `Control remoto · ${n} conectado${n>1?'s':''}` : 'Control remoto';
  if(!$('#netModal').hidden) drawNet();
});
