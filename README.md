<p align="center">
  <img src="docs/icono.png" width="96" alt="Sonidín 3000">
</p>

<h1 align="center">Sonidín 3000</h1>

<p align="center">
  Botonera de sonidos para shows en vivo, para Windows.<br>
  La PC reproduce el audio y cualquier celular de la red local la controla escaneando un QR.<br>
  <b>Funciona sin internet.</b>
</p>

<p align="center">
  <a href="https://sonidin3000.pederseo.com/"><b>▶ Probar la versión web</b></a> ·
  <a href="https://github.com/pederseo-dev/sonidin-3000/releases"><b>⬇ Descargar para Windows</b></a>
</p>

<p align="center">
  <img src="docs/escritorio.png" alt="Sonidín 3000 en la PC" width="760">
</p>

---

## ¿Qué es?

Sonidín 3000 sirve para lanzar música, ambientes y efectos en obras de teatro, eventos, radio o
cualquier show. Cada audio es un **pad**: lo tocas y suena. La PC conectada a los parlantes es la
única que reproduce. Desde el celular manejas lo mismo, aunque estés lejos de la consola.

## Funciones

- **Tres tipos de pad**
  - 🎵 **Música**: suena una a la vez. Si lanzas otra, hace crossfade.
  - 🌬️ **Ambiente**: también uno a la vez, independiente de la música.
  - ⚡ **Efecto**: suena encima de todo. Cada toque lo relanza desde el principio y el botón ■ del pad lo corta.
- **Pestañas** para agrupar los pads por escena: se crean con **+** y en modo edición se renombran, se borran y reciben pads arrastrándolos encima.
- **Editor por pad**: nombre, tipo, volumen, fade in/out, loop, recorte sobre la forma de onda y quitar los silencios del inicio y del final con un clic.
- **Cambio de tono**: sube o baja hasta 12 semitonos sin cambiar la velocidad, incluso mientras suena. Útil en karaoke cuando la canción quedó muy alta o muy baja.
- **Invertir L/R**: cruza los canales izquierdo y derecho de un pad. Útil cuando una secuencia viene con la pista y el click del lado equivocado.
- **Barra de música** con pausa, volver al inicio, detener con fade, volumen y adelantar o atrasar.
- **Botón de pánico**: mantenerlo apretado un segundo corta todo. **Esc** baja todo con fade y **Shift+Esc** corta en seco.
- **Guardado automático**: al reabrir la app vuelve el show con sus audios. También se puede guardar un `show.json` y llevarlo a otra PC junto con los audios.
- **Reconoce los audios por su contenido**: un MP3 que llega como `.mpeg` (típico de WhatsApp) o sin extensión se carga igual.
- **Pensado para pantallas táctiles**: si deslizas el dedo para scrollear, no dispara sonidos sin querer.

### Control remoto por QR

<img src="docs/remoto.png" alt="Control remoto en el celular" width="260" align="right">

1. Toca el botón del celular, arriba a la derecha.
2. Escanea el QR con un celular conectado **al mismo wifi** que la PC.
3. Listo: puedes tocar pads, usar la barra de música, cambiar de pestaña y cortar todo.

- Cada celular navega sus pestañas por su cuenta.
- Puedes conectar varios celulares a la vez.
- Si se corta el wifi, el audio **no** se corta y el celular se reconecta solo.
- No necesita internet ni instalar nada en el celular: es una página web que sirve la propia PC.

<br clear="right">

### Formatos

MP3, WAV, M4A/MP4 (AAC), AAC, FLAC, OGG/Opus, WebM y AIFF, sin importar la extensión del archivo.

## Instalación

Descarga el instalador desde la sección **Releases** del repositorio:

| Archivo | Para qué |
|---|---|
| `Sonidin-3000-Setup-x.y.z.exe` | **Recomendado.** Instala la app, crea los accesos directos y configura el firewall para que los celulares se conecten sin avisos. |
| `Sonidin-3000-Portable-x.y.z.exe` | Abre sin instalar y no necesita permisos de administrador. Tarda un poco más en arrancar y Windows puede pedir permiso de firewall. |

> **"Windows protegió tu PC"**: aparece porque el ejecutable no está firmado digitalmente.
> Toca *Más información* y luego *Ejecutar de todas formas*.

### O usarlo directo en el navegador

**[sonidin3000.pederseo.com](https://sonidin3000.pederseo.com/)**: la misma app, sin instalar nada. Funciona en Chrome, Edge y otros navegadores modernos, también en tablets.

Comparada con la de escritorio:

| | Escritorio | Web |
|---|---|---|
| Pads, pestañas, editor, fades, recorte | ✅ | ✅ |
| Control remoto por QR | ✅ | ❌ |
| Al reabrir, los audios se cargan solos | ✅ | ❌ el show vuelve, pero hay que abrir la carpeta otra vez (los pads se enlazan solos por nombre) |
| Sin internet | ✅ siempre | ✅ una vez que la página cargó |

### O correrlo desde el código

Necesitas [Git](https://git-scm.com/) y [Node.js](https://nodejs.org/) 20 o más nuevo.

```powershell
git clone https://github.com/pederseo-dev/sonidin-3000.git
cd sonidin-3000
npm install
npm start
```

`npm install` descarga Electron (~100 MB) la primera vez. Para generar tu propio instalador:

```powershell
npm run dist
```

Los .exe quedan en la carpeta `dist/`.

### Si el celular no se conecta

- La PC y el celular tienen que estar en **la misma red wifi**.
- En Windows, esa red tiene que estar marcada como **Privada**: *Configuración → Red e Internet → Wi-Fi → (tu red) → Tipo de perfil de red*. La regla del firewall que agrega el instalador no se aplica en redes públicas, a propósito.
- Si cambias de red, cierra y vuelve a abrir el QR y escanéalo otra vez, porque la IP de la PC cambia.

## Uso rápido

1. **Abrir carpeta** o arrastra audios a la ventana. Cada audio se convierte en un pad.
2. Toca un pad para que suene. Si es música o ambiente, tócalo de nuevo para detenerlo con fade.
3. **Modo edición** (lápiz): toca un pad para configurarlo, arrástralo para reordenarlo o suéltalo sobre una pestaña para moverlo ahí.
4. **Guardar show** genera un `show.json`. Si lo guardas junto a los audios, puedes copiar la carpeta a otra PC y abrirla allá.

## Desarrollo

Requisitos: **Node.js 20+** y Windows. Después de clonar el repo:

```powershell
npm install        # instala las dependencias (Electron baja ~100 MB)
npm start          # abre la app (F12 = herramientas de desarrollo)
npm run dist       # genera el instalador y el portable en dist/
npm run icon       # regenera el ícono a partir del logo (build/icon.png y build/icon.ico)
npm run web        # regenera index.html (la versión web) si cambiaste app/index.html
```

Para probar sin tocar tu show real, usa otra carpeta de datos:

```powershell
$env:SONIDIN_DATA = "$env:TEMP\sonidin-prueba"; npm start
```

### Cómo está armado

```
main.js          proceso principal: ventana, diálogos, detección de formatos, guardado del show
server.js        servidor de la red local: app, audios, página del control remoto, WebSocket y QR
preload.js       puente seguro entre la ventana y el proceso principal
index.html       versión web para GitHub Pages (generada desde app/index.html con npm run web)
app/             interfaz y motor de audio (Web Audio API), compartidos por escritorio y web
app/pitch.js     cambio de tono en vivo (AudioWorklet)
app/web.js       en el navegador reemplaza a Electron: selectores de archivo y guardado local
remote/          página que abre el celular (no reproduce nada, solo envía órdenes)
build/           ícono y script del instalador (regla de firewall)
scripts/         generador del ícono```

- La PC es la **única fuente de verdad**: reproduce el audio y guarda el estado.
- El celular recibe ese estado por **WebSocket** unas 10 veces por segundo y envía órdenes del tipo "tocar pad 7" o "cortar todo".
- **Seguridad**: la app de escritorio y los archivos de audio solo se sirven a la propia PC (`127.0.0.1`), y solo los audios que el usuario eligió. Desde la red solo se accede a la página del control remoto.
- El servidor usa el puerto **3000**. Si está ocupado, toma el siguiente libre.

## Limitaciones conocidas

- Solo Windows (Electron permitiría compilar para macOS y Linux, pero no está probado).
- El ejecutable no está firmado, por eso aparece el aviso de Windows.
- En el celular no se puede evitar que la pantalla se apague, porque el navegador solo lo permite en páginas https. Conviene subir el tiempo de apagado del teléfono durante el show.
- El control remoto todavía no permite editar pads.
- El cambio de tono agrega unos 70 ms de retardo al pad. Con más de 4 semitonos, una pista de click puede perder o duplicar algún golpe.

## Créditos

- **[pederseo-dev](https://github.com/pederseo-dev)**: idea, diseño de la experiencia y pruebas en shows reales.
- **[Claude](https://claude.com/claude-code)** (Anthropic), vía Claude Code: desarrollo de la versión de escritorio, el control remoto y el instalador.

## Licencia

[MIT](LICENSE) © 2026 pederseo-dev
