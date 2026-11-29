const { app, BrowserWindow, ipcMain, dialog, powerSaveBlocker, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const { createServer } = require('./server');

// Extensiones de audio conocidas (incluye las variantes de MP3 que llegan de WhatsApp, navegadores, etc.)
const AUDIO_EXT = /\.(mp3|mpeg|mpg|mpga|mp2|wav|wave|m4a|m4b|mp4|aac|flac|ogg|oga|opus|webm|weba|aif|aiff)$/i;
// Lo que seguro no es audio: ni se mira
const SKIP_EXT = /\.(jpe?g|png|gif|webp|bmp|svg|ico|heic|pdf|txt|md|rtf|docx?|xlsx?|pptx?|odt|csv|zip|rar|7z|exe|dll|msi|lnk|ini|db|json|html?|css|js|xml|torrent)$/i;
const AUDIO_EXTS = ['mp3', 'mpeg', 'mpg', 'mpga', 'mp2', 'wav', 'm4a', 'm4b', 'mp4', 'aac', 'flac', 'ogg', 'oga', 'opus', 'webm', 'weba', 'aif', 'aiff'];

// Reconoce el formato por los primeros bytes del archivo, sin importar cómo se llame.
// Devuelve el tipo (mime) o null si no parece un audio que se pueda reproducir.
async function sniff(p) {
  let fh;
  try {
    fh = await fs.promises.open(p, 'r');
    const b = Buffer.alloc(12);
    const { bytesRead } = await fh.read(b, 0, 12, 0);
    if (bytesRead < 4) return null;
    const s = (i, n) => b.toString('latin1', i, i + n);
    if (s(0, 3) === 'ID3') return 'audio/mpeg';                                  // MP3 con etiquetas
    if (b[0] === 0xFF && (b[1] & 0xF6) === 0xF0) return 'audio/aac';              // AAC (ADTS)
    if (b[0] === 0xFF && (b[1] & 0xE0) === 0xE0) return 'audio/mpeg';             // MP3 sin etiquetas
    if (s(0, 4) === 'RIFF' && s(8, 4) === 'WAVE') return 'audio/wav';
    if (s(0, 4) === 'fLaC') return 'audio/flac';
    if (s(0, 4) === 'OggS') return 'audio/ogg';
    if (s(4, 4) === 'ftyp') return 'audio/mp4';                                   // m4a / mp4
    if (b[0] === 0x1A && b[1] === 0x45 && b[2] === 0xDF && b[3] === 0xA3) return 'audio/webm';
    if (s(0, 4) === 'FORM' && (s(8, 4) === 'AIFF' || s(8, 4) === 'AIFC')) return 'audio/aiff';
    return null;
  } catch { return null; }
  finally { if (fh) await fh.close().catch(() => {}); }
}
const STATE_FILE = () => path.join(app.getPath('userData'), 'state.json');

let win = null, port = 0, server = null;

// Para pruebas: SONIDIN_DATA=<carpeta> usa otra carpeta de datos y no toca el show real
if (process.env.SONIDIN_DATA) app.setPath('userData', path.resolve(process.env.SONIDIN_DATA));
if (!app.requestSingleInstanceLock()) { app.quit(); }
app.setAppUserModelId('com.sonidin3000.app');
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

/* ---------- archivos permitidos: solo los que el usuario eligió se pueden servir ---------- */
const tokenToPath = new Map(), pathToToken = new Map(), tokenToType = new Map();
let nextToken = 1;
function register(p, type) {
  p = path.resolve(p);
  let t = pathToToken.get(p);
  if (!t) { t = (nextToken++).toString(36); pathToToken.set(p, t); tokenToPath.set(t, p); }
  if (type) tokenToType.set(t, type);
  return { name: path.basename(p), token: t, path: p };
}
const exists = p => { try { return fs.statSync(p).isFile(); } catch { return false; } };

// Busca los audios de un show: por la ruta guardada, o junto al show.json, por nombre
async function resolveShow(show, dir) {
  const files = [];
  for (const c of (show && show.cues) || []) {
    if (!c || !c.file) continue;
    const tries = [c.path, dir && path.join(dir, c.file)].filter(Boolean);
    const hit = tries.find(exists);
    if (hit) { const f = register(hit, await sniff(hit)); c.path = f.path; files.push({ ...f, name: c.file }); }
  }
  return { show, files };
}

async function scan(paths) {
  const files = []; let show = null;
  async function walk(p, depth) {
    let st; try { st = await fs.promises.stat(p); } catch { return; }
    if (st.isDirectory()) {
      if (depth > 8) return;
      const names = await fs.promises.readdir(p).catch(() => []);
      for (const n of names) await walk(path.join(p, n), depth + 1);
    } else if (path.basename(p).toLowerCase() === 'show.json') {
      if (show) return;
      try {
        const r = await resolveShow(JSON.parse(await fs.promises.readFile(p, 'utf8')), path.dirname(p));
        show = r.show; files.push(...r.files);
      } catch {}
    } else if (!SKIP_EXT.test(p)) {
      // por contenido: un MP3 llamado .mpeg (o sin extensión) se reconoce igual
      const type = await sniff(p);
      if (type) files.push(register(p, type));
      else if (AUDIO_EXT.test(p)) files.push(register(p));   // extensión de audio pero formato raro: que lo intente el reproductor
    }
  }
  for (const p of paths || []) if (typeof p === 'string' && p) await walk(p, 0);
  return { files, show };
}

/* ---------- IPC ---------- */
ipcMain.handle('pick-folder', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Abrir carpeta de audios', properties: ['openDirectory'] });
  return r.canceled ? null : scan(r.filePaths);
});
ipcMain.handle('pick-files', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Agregar audios', properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Audio', extensions: AUDIO_EXTS }, { name: 'Todos los archivos', extensions: ['*'] }]
  });
  return r.canceled ? null : scan(r.filePaths);
});
ipcMain.handle('scan-paths', (_e, paths) => scan(paths));
ipcMain.handle('open-show', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Cargar show', properties: ['openFile'], filters: [{ name: 'Show', extensions: ['json'] }] });
  if (r.canceled) return null;
  try { return resolveShow(JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8')), path.dirname(r.filePaths[0])); }
  catch (e) { dialog.showErrorBox('No se pudo leer el show', e.message); return null; }
});
ipcMain.handle('save-show', async (_e, json) => {
  const r = await dialog.showSaveDialog(win, { title: 'Guardar show', defaultPath: 'show.json', filters: [{ name: 'Show', extensions: ['json'] }] });
  if (r.canceled || !r.filePath) return false;
  fs.writeFileSync(r.filePath, json);
  return true;
});
ipcMain.handle('state-load', () => {
  try { return resolveShow(JSON.parse(fs.readFileSync(STATE_FILE(), 'utf8')), null); } catch { return null; }
});
ipcMain.on('state-save', (_e, json) => {
  try { const f = STATE_FILE(); fs.writeFileSync(f + '.tmp', json); fs.renameSync(f + '.tmp', f); } catch (e) { console.warn('state-save', e); }
});
ipcMain.handle('net-info', () => server.netInfo(port));
ipcMain.on('state', (_e, s) => server.publishState(s));
ipcMain.on('tick', (_e, t) => server.publishTick(t));

const REMOTE_CMDS = new Set(['toggle', 'stopAll', 'pause', 'restart', 'stop', 'vol', 'seek']);

/* ---------- ventana ---------- */
function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 720, minHeight: 500,
    title: 'Sonidín 3000', backgroundColor: '#e6e3dc', autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, sandbox: true, nodeIntegration: false,
      autoplayPolicy: 'no-user-gesture-required',   // que un control remoto pueda disparar el primer sonido
      backgroundThrottling: false                    // que siga fino aunque la ventana esté minimizada
    }
  });
  win.loadURL(`http://127.0.0.1:${port}/app/`);

  // Si hay audio sonando, preguntar antes de cerrar
  win.webContents.on('will-prevent-unload', e => {
    const r = dialog.showMessageBoxSync(win, {
      type: 'warning', buttons: ['Salir igual', 'Cancelar'], defaultId: 1, cancelId: 1,
      title: 'Sonidín 3000', message: 'Hay audio sonando.', detail: '¿Seguro que querés cerrar?'
    });
    if (r === 0) e.preventDefault();
  });
  win.webContents.on('before-input-event', (_e, input) => {
    if (input.type === 'keyDown' && input.key === 'F12') win.webContents.toggleDevTools();
  });
  // links externos no se abren dentro de la app
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.on('closed', () => { win = null; });
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  server = createServer({
    appDir: path.join(__dirname, 'app'),
    remoteDir: path.join(__dirname, 'remote'),
    resolveToken: t => tokenToPath.has(t) ? { path: tokenToPath.get(t), type: tokenToType.get(t) } : null,
    onCommand: m => { if (win && REMOTE_CMDS.has(m.cmd)) win.webContents.send('remote-cmd', m); },
    onClients: n => { if (win) win.webContents.send('clients', n); }
  });
  try { port = await server.listen(3000); }
  catch (e) { dialog.showErrorBox('Sonidín 3000', 'No se pudo abrir el puerto de red: ' + e.message); app.quit(); return; }
  powerSaveBlocker.start('prevent-display-sleep');
  createWindow();
});

app.on('window-all-closed', () => app.quit());
