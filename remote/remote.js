// Control remoto: no reproduce nada, solo muestra el estado de la PC y le manda órdenes.
const TYPES = {
  musica:   {color:'#3d7bff', icon:'i-music'},
  ambiente: {color:'#1fb565', icon:'i-wind'},
  efecto:   {color:'#ff6a13', icon:'i-zap'}
};
const $ = s => document.querySelector(s);
const ico = id => `<svg class="i"><use href="#${id}"/></svg>`;
const fmt = t => (t == null || !isFinite(t)) ? '—' : Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0');
const grid = $('#grid');

const TOUCH_DELAY = 50;   // ms: si el dedo se desliza en ese tiempo es scroll y no suena
let cues = [], allCues = [], tabs = [], playing = new Map(), times = new Map(), sig = '', tabSig = '', ws = null, plId = null;
// cada celular elige su pestaña, independiente de la PC
let curTab = (()=>{ try{ return +localStorage.getItem('sonidin-remote-tab') || null; }catch{ return null; } })();
const tabsEl = $('#tabs');

/* ---------- conexión ---------- */
function connect(){
  ws = new WebSocket(`ws://${location.host}/ws`);
  ws.onopen = ()=>setConn(true);
  ws.onmessage = e=>{
    let m; try{ m = JSON.parse(e.data); }catch{ return; }
    if(m.type === 'state') applyState(m);
    else if(m.type === 'tick'){ times = new Map((m.t||[]).map(([id,cur,dur])=>[id,{cur,dur}])); progress(); }
  };
  ws.onclose = ()=>{ setConn(false); setTimeout(connect, 1000); };
  ws.onerror = ()=>{ try{ ws.close(); }catch{} };
}
function setConn(on){
  $('#conn').classList.toggle('on', on);
  $('#conn').dataset.tip = on ? 'Conectado a la PC' : 'Sin conexión';
  $('#offline').hidden = on;
  document.body.classList.toggle('off', !on);
}
const send = o => { if(ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };

/* ---------- pads ---------- */
function applyState(s){
  allCues = s.cues || [];
  tabs = s.tabs && s.tabs.length ? s.tabs : [{id:null, name:'General'}];
  if(!tabs.some(t=>t.id===curTab)) curTab = tabs[0].id;
  cues = allCues.filter(c=>c.tab===curTab || curTab==null);
  playing = new Map((s.playing||[]).map(p=>[p.id,p]));
  const ts = JSON.stringify([curTab, tabs, allCues.map(c=>c.tab)]);
  if(ts !== tabSig){ tabSig = ts; buildTabs(); }
  const ns = JSON.stringify([curTab, cues.map(c=>[c.id,c.n,c.name,c.type,c.loop,c.trim,c.missing,c.len])]);
  if(ns !== sig){ sig = ns; buildGrid(); }
  cues.forEach(updatePad);
  tabDots();
  progress();
}
function buildTabs(){
  tabsEl.hidden = tabs.length < 2;                       // con una sola pestaña no hace falta la barra
  tabsEl.innerHTML = '';
  tabs.forEach(t=>{
    const b = document.createElement('div');
    b.className = 'tab' + (t.id===curTab ? ' on' : ''); b.dataset.id = t.id;
    b.innerHTML = `<span class="dots"></span><span class="tn"></span><span class="tc">${allCues.filter(c=>c.tab===t.id).length}</span>`;
    b.querySelector('.tn').textContent = t.name;
    b.addEventListener('click', ()=>{
      if(t.id === curTab) return;
      curTab = t.id; try{ localStorage.setItem('sonidin-remote-tab', t.id); }catch{}
      $('#main').scrollTop = 0;
      applyState({tabs, cues:allCues, playing:[...playing.values()]});
    });
    tabsEl.appendChild(b);
  });
  tabsEl.querySelector('.tab.on')?.scrollIntoView({block:'nearest', inline:'nearest'});
}
function tabDots(){
  tabsEl.querySelectorAll('.tab').forEach(b=>{
    const id = +b.dataset.id, types = [];
    playing.forEach((p,k)=>{ const c = allCues.find(x=>x.id===k); if(c && c.tab===id && !types.includes(c.type)) types.push(c.type); });
    const key = types.join(','), d = b.querySelector('.dots');
    if(d.dataset.k !== key){ d.dataset.k = key; d.innerHTML = types.map(t=>`<i style="--c:${TYPES[t].color}"></i>`).join(''); }
  });
}
// Tacto: esperar TOUCH_DELAY ms; si el dedo se desliza (o empieza el scroll) no se dispara. Al soltar antes, se dispara.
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
function buildGrid(){
  $('#empty').hidden = cues.length > 0;
  $('#empty').lastChild.textContent = allCues.length ? 'Pestaña vacía' : 'Cargá audios en la PC';
  grid.innerHTML = '';
  cues.forEach(c=>{
    const t = TYPES[c.type] || TYPES.musica;
    const el = document.createElement('div');
    el.className = 'pad' + (c.type==='efecto' ? ' fx' : ''); el.dataset.id = c.id; el.style.setProperty('--c', t.color);
    el.innerHTML = `<div class="fill"></div><span class="n">${String(c.n).padStart(2,'0')}</span>
      <span class="kill">${ico('i-stop')}</span>
      <div class="name"></div><div class="time"></div>
      <div class="bl"><span class="eq"><i></i><i></i><i></i></span><span class="lp">${c.loop?ico('i-loop'):''}</span>
      <span class="sc">${c.trim?ico('i-scissors'):''}</span><span class="tgi">${ico(t.icon)}</span></div>`;
    el.querySelector('.name').textContent = c.name;
    el.classList.toggle('missing', !!c.missing);
    el.addEventListener('pointerdown', e=>{
      if(e.button > 0) return;
      if(e.target.closest('.kill')){ e.preventDefault(); send({cmd:'stop', id:c.id}); if(navigator.vibrate) navigator.vibrate(20); return; }
      tapOrScroll(e, ()=>{
        el.classList.add('pressed'); setTimeout(()=>el.classList.remove('pressed'), 120);
        if(navigator.vibrate) navigator.vibrate(12);
        send({cmd:'toggle', id:c.id});
      });
    });
    grid.appendChild(el);
  });
}
const padEl = id => grid.querySelector(`.pad[data-id="${id}"]`);
function updatePad(c){
  const el = padEl(c.id); if(!el) return;
  const p = playing.get(c.id);
  el.classList.toggle('playing', !!p);
  el.classList.toggle('paused', !!(p && p.paused));
  if(!p){ el.querySelector('.fill').style.width = '0'; el.querySelector('.time').textContent = c.missing ? '⚠' : fmt(c.len); }
}
function progress(){
  times.forEach((t,id)=>{
    const el = padEl(id); if(!el || !playing.has(id)) return;
    el.querySelector('.fill').style.width = isFinite(t.dur) && t.dur ? (t.cur/t.dur*100)+'%' : '0';
    el.querySelector('.time').textContent = '-'+fmt(t.dur - t.cur);
  });
  updatePlayer();
}

/* ---------- barra de música ---------- */
let volDrag = false, seeking = false;
function currentMusic(){
  let id = null;
  playing.forEach((p,k)=>{ const c = cues.find(x=>x.id===k); if(c && c.type==='musica' && !p.stopping) id = k; });
  return id;
}
function updatePlayer(){
  const id = currentMusic(), bar = $('#player');
  bar.hidden = id === null; plId = id;
  if(id === null) return;
  const c = cues.find(x=>x.id===id), p = playing.get(id), t = times.get(id) || {cur:0, dur:c.len};
  $('#plName').textContent = c.name;
  if(!seeking) $('#plBar i').style.width = isFinite(t.dur) && t.dur ? (t.cur/t.dur*100)+'%' : '0';
  $('#plCur').textContent = fmt(t.cur); $('#plRem').textContent = '-'+fmt(t.dur - t.cur);
  if(!volDrag){ $('#plVol').value = c.vol; }
  bar.classList.toggle('paused', !!p.paused);
  const want = p.paused ? 'i-play' : 'i-pause', btn = $('#plPlay');
  if(btn.dataset.ic !== want){ btn.dataset.ic = want; btn.innerHTML = ico(want); }
}
$('#plPlay').onclick = ()=>send({cmd:'pause', id:plId});
$('#plRestart').onclick = ()=>send({cmd:'restart', id:plId});
$('#plStop').onclick = ()=>send({cmd:'stop', id:plId});

let volT = 0;
const vol = $('#plVol');
vol.addEventListener('pointerdown', ()=>{ volDrag = true; });
addEventListener('pointerup', ()=>{ volDrag = false; });
vol.addEventListener('input', ()=>{
  const now = Date.now(); if(now - volT < 40) return; volT = now;
  send({cmd:'vol', id:plId, value:+vol.value});
});
vol.addEventListener('change', ()=>{ send({cmd:'vol', id:plId, value:+vol.value}); volDrag = false; });

const plBar = $('#plBar'); let seekT = 0;
function seekTo(e, force){
  const r = plBar.getBoundingClientRect(), f = Math.max(0, Math.min(1, (e.clientX - r.left)/r.width));
  plBar.querySelector('i').style.width = (f*100)+'%';
  const now = Date.now(); if(!force && now - seekT < 80) return; seekT = now;
  send({cmd:'seek', id:plId, frac:f});
}
plBar.addEventListener('pointerdown', e=>{ seeking = true; plBar.setPointerCapture(e.pointerId); seekTo(e, true); });
plBar.addEventListener('pointermove', e=>{ if(seeking) seekTo(e); });
plBar.addEventListener('pointerup', e=>{ if(seeking) seekTo(e, true); seeking = false; });

/* ---------- cortar todo (mantener 1 segundo) ---------- */
const panic = $('#panic'); let panicT = null;
function panicCancel(){ clearTimeout(panicT); panic.classList.remove('hold'); }
panic.addEventListener('pointerdown', e=>{
  e.preventDefault(); panic.classList.add('hold');
  panicT = setTimeout(()=>{
    send({cmd:'stopAll', instant:true}); if(navigator.vibrate) navigator.vibrate([30,40,30]);
    panic.classList.remove('hold'); panic.classList.add('done'); setTimeout(()=>panic.classList.remove('done'),300);
  }, 1000);
});
['pointerup','pointerleave','pointercancel'].forEach(ev=>panic.addEventListener(ev, panicCancel));

/* ---------- pantalla completa ---------- */
const fullBtn = $('#fullBtn');
if(!document.fullscreenEnabled) fullBtn.hidden = true;
fullBtn.onclick = ()=>{ document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(()=>{}); };
document.addEventListener('fullscreenchange', ()=>{
  const on = !!document.fullscreenElement;
  fullBtn.innerHTML = ico(on ? 'i-min' : 'i-max'); fullBtn.classList.toggle('on', on);
});

// evitar zoom por doble toque y menú contextual al mantener apretado un pad
document.addEventListener('contextmenu', e=>{ if(e.target.closest('.pad,#panic')) e.preventDefault(); });
document.addEventListener('dblclick', e=>e.preventDefault());

setConn(false);
connect();
