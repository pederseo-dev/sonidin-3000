// Genera index.html en la raíz del repo (versión web para GitHub Pages) a partir de app/index.html.
// Es la misma app: solo cambian las rutas para que carguen los archivos de app/.
// Uso: npm run web   (correrlo cada vez que cambie app/index.html)
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
let html = fs.readFileSync(path.join(root, 'app', 'index.html'), 'utf8');

const swaps = [
  ['href="style.css"', 'href="app/style.css"'],
  ['src="web.js"', 'src="app/web.js"'],
  ['src="app.js"', 'src="app/app.js"']
];
for (const [a, b] of swaps) {
  if (!html.includes(a)) throw new Error(`No encontré ${a} en app/index.html`);
  html = html.replace(a, b);
}
html = html.replace(/<html lang="es">\r?\n/,
  '<html lang="es">\n<!-- Generado por scripts/build-web.js a partir de app/index.html: no editar a mano (npm run web) -->\n');

fs.writeFileSync(path.join(root, 'index.html'), html);
fs.writeFileSync(path.join(root, '.nojekyll'), '');   // GitHub Pages: servir los archivos tal cual
console.log('index.html generado para la versión web');
