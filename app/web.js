// Versión web (navegador común, por ejemplo GitHub Pages).
// En la app de escritorio, Electron ya define window.sonidin y este archivo no hace nada.
// En el navegador lo reemplaza: selectores de archivo, guardado en el navegador y show.json como descarga.
// Lo que no existe en la web: el control remoto por red local y recordar dónde están los audios.
(() => {
  if (window.sonidin) return;

  const AUDIO_EXT = /\.(mp3|mpeg|mpg|mpga|mp2|wav|wave|m4a|m4b|mp4|aac|flac|ogg|oga|opus|webm|weba|aif|aiff)$/i;
  const SKIP_EXT = /\.(jpe?g|png|gif|webp|bmp|svg|ico|heic|pdf|txt|md|rtf|docx?|xlsx?|pptx?|odt|csv|zip|rar|7z|exe|dll|msi|lnk|ini|db|json|html?|css|js|xml|torrent)$/i;
  const STORE = 'sonidin3000-show';
  const urls = new Map();   // File -> blob URL (uno por archivo durante la sesión)

  // Reconoce el formato por los primeros bytes (un MP3 llamado .mpeg o sin extensión se carga igual)
  async function sniff(file) {
    try {
      const b = new Uint8Array(await file.slice(0, 12).arrayBuffer());
      if (b.length < 4) return null;
      const s = (i, n) => String.fromCharCode(...b.slice(i, i + n));
      if (s(0, 3) === 'ID3') return 'audio/mpeg';
      if (b[0] === 0xFF && (b[1] & 0xF6) === 0xF0) return 'audio/aac';
      if (b[0] === 0xFF && (b[1] & 0xE0) === 0xE0) return 'audio/mpeg';
      if (s(0, 4) === 'RIFF' && s(8, 4) === 'WAVE') return 'audio/wav';
      if (s(0, 4) === 'fLaC') return 'audio/flac';
      if (s(0, 4) === 'OggS') return 'audio/ogg';
      if (s(4, 4) === 'ftyp') return 'audio/mp4';
      if (b[0] === 0x1A && b[1] === 0x45 && b[2] === 0xDF && b[3] === 0xA3) return 'audio/webm';
      if (s(0, 4) === 'FORM' && (s(8, 4) === 'AIFF' || s(8, 4) === 'AIFC')) return 'audio/aiff';
    } catch {}
    return null;
  }

  // lista de File -> {files:[{name,url}], show} (mismo formato que devuelve el escritorio)
  async function scan(list) {
    const files = []; let show = null;
    for (const f of list) {
      if (f.name.toLowerCase() === 'show.json') {
        if (!show) { try { show = JSON.parse(await f.text()); } catch {} }
        continue;
      }
      if (SKIP_EXT.test(f.name)) continue;
      if ((await sniff(f)) || AUDIO_EXT.test(f.name) || (f.type || '').startsWith('audio/')) {
        if (!urls.has(f)) urls.set(f, URL.createObjectURL(f));
        files.push({ name: f.name, url: urls.get(f) });
      }
    }
    return { files, show };
  }

  // abre el selector de archivos del navegador; null si se cancela
  function pick(opts) {
    return new Promise(resolve => {
      const i = document.createElement('input');
      i.type = 'file';
      if (opts.dir) i.webkitdirectory = true;
      if (opts.multiple) i.multiple = true;
      if (opts.accept) i.accept = opts.accept;
      i.onchange = () => resolve([...i.files]);
      i.oncancel = () => resolve(null);
      i.click();
    });
  }

  // carpetas arrastradas a la ventana
  async function readEntry(entry, out) {
    if (entry.isFile) out.push(await new Promise((res, rej) => entry.file(res, rej)));
    else if (entry.isDirectory) {
      const r = entry.createReader(); let batch;
      do { batch = await new Promise((res, rej) => r.readEntries(res, rej)); for (const e of batch) await readEntry(e, out); } while (batch.length);
    }
  }

  window.sonidin = {
    web: true,
    pickFolder: async () => { const l = await pick({ dir: true, multiple: true }); return l && scan(l); },
    pickFiles: async () => { const l = await pick({ multiple: true, accept: 'audio/*,.mp3,.mpeg,.mpga,.wav,.m4a,.aac,.flac,.ogg,.opus,.webm' }); return l && scan(l); },
    fromDrop: async dt => {
      const out = [], entries = [...dt.items].map(i => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
      if (entries.length) { for (const e of entries) await readEntry(e, out); } else out.push(...dt.files);
      return scan(out);
    },
    openShow: async () => {
      const l = await pick({ accept: '.json,application/json' }); if (!l || !l[0]) return null;
      try { return { show: JSON.parse(await l[0].text()), files: [] }; }
      catch (e) { alert('No se pudo leer el show: ' + e.message); return null; }
    },
    saveShow: async json => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
      a.download = 'show.json'; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      return true;
    },
    // el navegador no puede recordar dónde estaban los audios: el show vuelve, y al abrir
    // otra vez la carpeta los pads se vuelven a enlazar por nombre de archivo
    loadState: async () => { try { const s = JSON.parse(localStorage.getItem(STORE) || 'null'); return s ? { show: s, files: [] } : null; } catch { return null; } },
    saveState: json => { try { localStorage.setItem(STORE, json); } catch {} },
    // sin control remoto en la web
    netInfo: async () => ({ port: 0, urls: [] }),
    publish() {}, tick() {}, onCommand() {}, onClients() {}
  };
})();
