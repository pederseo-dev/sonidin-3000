// Servidor de red local: sirve la app (solo a esta PC), los audios (solo a esta PC)
// y la página de control remoto + WebSocket (a cualquier dispositivo de la red).
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const dgram = require('dgram');
const { WebSocketServer } = require('ws');
const QRCode = require('qrcode');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg', '.mpeg': 'audio/mpeg', '.mpg': 'audio/mpeg', '.mpga': 'audio/mpeg', '.mp2': 'audio/mpeg',
  '.m4b': 'audio/mp4', '.mp4': 'audio/mp4', '.weba': 'audio/webm', '.wav': 'audio/wav', '.wave': 'audio/wav', '.m4a': 'audio/mp4', '.aac': 'audio/aac',
  '.flac': 'audio/flac', '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.opus': 'audio/ogg', '.webm': 'audio/webm',
  '.aif': 'audio/aiff', '.aiff': 'audio/aiff'
};

const isLocal = req => {
  const a = req.socket.remoteAddress || '';
  return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
};

function send(res, code, text = '') {
  res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(text);
}

function serveStatic(res, dir, rel) {
  const file = path.normalize(path.join(dir, rel));
  if (!file.startsWith(dir + path.sep)) return send(res, 403);
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, 'No encontrado');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  });
}

// Audio con soporte de Range (para poder adelantar/atrasar en audios largos)
// entry = {path, type}: type es el formato detectado por contenido (manda sobre la extensión)
function serveAudio(req, res, entry) {
  if (!entry) return send(res, 404);
  const file = entry.path;
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404);
    const type = entry.type || MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    const head = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (m && (m[1] !== '' || m[2] !== '')) {
      let start, end;
      if (m[1] === '') { start = Math.max(0, st.size - +m[2]); end = st.size - 1; }
      else { start = +m[1]; end = m[2] === '' ? st.size - 1 : Math.min(+m[2], st.size - 1); }
      if (start >= st.size || start > end) {
        res.writeHead(416, { 'Content-Range': `bytes */${st.size}` });
        return res.end();
      }
      res.writeHead(206, { ...head, 'Content-Length': end - start + 1, 'Content-Range': `bytes ${start}-${end}/${st.size}` });
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(file, { start, end }).pipe(res);
    } else {
      res.writeHead(200, { ...head, 'Content-Length': st.size });
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(file).pipe(res);
    }
  });
}

// IP que el sistema usaría para salir por la red principal (la del router).
// connect() en UDP no envía ningún paquete: solo le pregunta la ruta al sistema operativo.
function primaryIp() {
  return new Promise(resolve => {
    const s = dgram.createSocket('udp4');
    const done = ip => { try { s.close(); } catch {} resolve(ip); };
    s.on('error', () => done(null));
    try { s.connect(53, '8.8.8.8', () => { try { done(s.address().address); } catch { done(null); } }); } catch { done(null); }
    setTimeout(() => done(null), 500);
  });
}

// IPs de esta PC en la red local (las más probables primero)
async function lanAddresses() {
  const main = await primaryIp();
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' && a.family !== 4) continue;
      if (a.internal || a.address.startsWith('169.254.')) continue;
      out.push({ name, ip: a.address });
    }
  }
  const virt = /vethernet|virtual|vmware|vbox|hyper-v|wsl|docker|loopback|tailscale|zerotier/i;
  const score = x => (x.ip === main ? -100 : 0) + (virt.test(x.name) ? 10 : 0) +
    (/^192\.168\.(56|99)\./.test(x.ip) ? 5 : 0) +              // rangos típicos de VirtualBox / Docker
    (/wi-?fi|wlan|wireless/i.test(x.name) ? -1 : 0) +
    (x.ip.startsWith('192.168.') ? 0 : x.ip.startsWith('10.') ? 1 : 2);
  return out.sort((a, b) => score(a) - score(b));
}

function createServer({ appDir, remoteDir, resolveToken, onCommand, onClients }) {
  let lastState = null;

  const server = http.createServer((req, res) => {
    let p;
    try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { return send(res, 400); }
    if (p.startsWith('/audio/')) return isLocal(req) ? serveAudio(req, res, resolveToken(p.slice(7))) : send(res, 403);
    if (p === '/app' ) { res.writeHead(302, { Location: '/app/' }); return res.end(); }
    if (p.startsWith('/app/')) return isLocal(req) ? serveStatic(res, appDir, p.slice(5) || 'index.html') : send(res, 403);
    if (p === '/style.css') return serveStatic(res, appDir, 'style.css');
    return serveStatic(res, remoteDir, p === '/' ? 'index.html' : p.slice(1));
  });

  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });
  // ws reenvía los errores del servidor http (ej. "puerto ocupado" mientras se prueba el siguiente).
  // Sin este listener eso tumbaba el proceso; el reintento de puerto lo maneja listen().
  wss.on('error', () => {});
  const count = () => onClients([...wss.clients].filter(c => c.readyState === 1).length);
  wss.on('connection', ws => {
    ws.alive = true;
    ws.on('pong', () => { ws.alive = true; });
    ws.on('message', data => {
      let m; try { m = JSON.parse(data); } catch { return; }
      if (m && typeof m.cmd === 'string') onCommand(m);
    });
    ws.on('close', count);
    if (lastState) ws.send(lastState);
    count();
  });
  // descartar celulares que se fueron sin avisar (wifi caído, pantalla apagada)
  const hb = setInterval(() => {
    wss.clients.forEach(ws => { if (!ws.alive) return ws.terminate(); ws.alive = false; ws.ping(); });
  }, 10000);
  server.on('close', () => clearInterval(hb));

  const broadcast = (obj, keep) => {
    const s = JSON.stringify(obj);
    if (keep) lastState = s;
    wss.clients.forEach(c => { if (c.readyState === 1) c.send(s); });
  };

  function listen(port = 3000, tries = 10) {
    return new Promise((resolve, reject) => {
      const attempt = (p, left) => {
        // listeners explícitos: si un intento falla, su "listening" no debe quedar colgado
        // (si no, al abrir el puerto siguiente respondería con el número equivocado)
        const onOk = () => { server.removeListener('error', onErr); resolve(server.address().port); };
        const onErr = err => {
          server.removeListener('listening', onOk);
          if (err.code === 'EADDRINUSE' && left > 0) attempt(p + 1, left - 1); else reject(err);
        };
        server.once('error', onErr);
        server.once('listening', onOk);
        server.listen(p, '0.0.0.0');
      };
      attempt(port, tries);
    });
  }

  async function netInfo(port) {
    const urls = [];
    for (const a of await lanAddresses()) {
      const url = `http://${a.ip}:${port}/`;
      urls.push({ ...a, url, svg: await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }) });
    }
    return { port, urls };
  }

  return {
    listen, netInfo,
    publishState: s => broadcast({ type: 'state', ...s }, true),
    publishTick: t => broadcast({ type: 'tick', t })
  };
}

module.exports = { createServer };
