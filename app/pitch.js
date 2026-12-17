// Cambio de tono en vivo sin cambiar la velocidad (AudioWorklet, corre en el hilo de audio).
// 1) estira el sonido r veces uniendo trozos donde mejor calza la onda (WSOLA)
// 2) lo lee r veces más rápido: la duración vuelve a ser la original y el tono queda r veces más alto
// Los dos canales se cortan siempre en el mismo lugar, así la imagen estéreo (o pista/click) no se desfasa.
const SIZE = 1 << 15, MASK = SIZE - 1;       // buffers circulares (~0,7 s)
const TAPS = 32, PHASES = 256;               // filtro del remuestreo

class PitchShifter extends AudioWorkletProcessor {
  static get parameterDescriptors(){ return [{name:'ratio', defaultValue:1, minValue:0.5, maxValue:2, automationRate:'k-rate'}]; }
  constructor(){
    super();
    const ms = x => Math.round(sampleRate * x / 1000);
    this.seq = ms(45); this.ov = ms(10); this.seek = ms(11);
    this.delay = this.seq + this.ov + this.seek + TAPS * 2;   // retardo fijo (~70 ms)
    this.in = [new Float32Array(SIZE), new Float32Array(SIZE)];
    this.st = [new Float32Array(SIZE), new Float32Array(SIZE)];   // audio estirado
    this.mono = new Float32Array(SIZE);
    this.w = 0;                // muestras de entrada recibidas
    this.sw = TAPS;            // muestras estiradas escritas
    this.rp = TAPS / 2;        // lectura (con decimales) del audio estirado
    this.next = null;          // dónde seguiría el trozo anterior
    this.table = new Float32Array(TAPS * (PHASES + 1)); this.tableR = 0;
    this.alive = true;
    this.port.onmessage = () => { this.alive = false; };
  }
  // filtro pasabajos (sinc con ventana): evita el aliasing al subir el tono
  buildTable(r){
    if (this.tableR === r) return;
    this.tableR = r;
    const fc = Math.min(1, 1 / r) * 0.95;
    for (let p = 0; p <= PHASES; p++) {
      let sum = 0; const o = p * TAPS;
      for (let k = 0; k < TAPS; k++) {
        const x = k - TAPS / 2 + 1 - p / PHASES, a = Math.PI * x * fc;
        const v = (Math.abs(a) < 1e-9 ? 1 : Math.sin(a) / a) * (0.5 + 0.5 * Math.cos(2 * Math.PI * x / (TAPS + 2)));
        this.table[o + k] = v; sum += v;
      }
      for (let k = 0; k < TAPS; k++) this.table[o + k] /= sum;
    }
  }
  // parecido entre la continuación natural (a) y un candidato (b)
  match(a, b, step){
    const m = this.mono; let xy = 0, yy = 1e-9;
    for (let i = 0; i < this.ov; i += step) { const y = m[(b + i) & MASK]; xy += m[(a + i) & MASK] * y; yy += y * y; }
    return xy / Math.sqrt(yy);
  }
  grow(r){
    const ahead = (this.sw - this.rp - TAPS / 2) / r;
    const nominal = Math.round(this.w - 128 + ahead) - this.delay;
    let pos = nominal;
    if (this.next !== null) {
      let best = this.match(this.next, nominal, 4) * 1.0001;
      for (let d = -this.seek; d <= this.seek; d += 4) { const v = this.match(this.next, nominal + d, 4); if (v > best) { best = v; pos = nominal + d; } }
      const c = pos; best = this.match(this.next, c, 1);
      for (let d = -3; d <= 3; d++) { const v = this.match(this.next, c + d, 1); if (v > best) { best = v; pos = c + d; } }
    }
    for (let ch = 0; ch < 2; ch++) {
      const x = this.in[ch], y = this.st[ch];
      for (let i = 0; i < this.seq; i++) {
        let v = x[(pos + i) & MASK];
        if (this.next !== null && i < this.ov) { const g = 0.5 - 0.5 * Math.cos(Math.PI * (i + 0.5) / this.ov); v = v * g + x[(this.next + i) & MASK] * (1 - g); }
        y[(this.sw + i) & MASK] = v;
      }
    }
    this.sw += this.seq; this.next = pos + this.seq;
  }
  process(inputs, outputs, params){
    const i0 = inputs[0], out = outputs[0], n = out[0].length, r = params.ratio[0];
    const L = i0[0], R = i0[1] || L;
    for (let i = 0; i < n; i++) {
      const k = (this.w + i) & MASK, l = L ? L[i] : 0, q = R ? R[i] : 0;
      this.in[0][k] = l; this.in[1][k] = q; this.mono[k] = l + q;
    }
    this.w += n;
    this.buildTable(r);
    while (this.sw - this.rp < n * r + TAPS) this.grow(r);
    for (let i = 0; i < n; i++) {
      const b = Math.floor(this.rp), t = Math.round((this.rp - b) * PHASES) * TAPS, s = b - TAPS / 2 + 1;
      let l = 0, q = 0;
      for (let k = 0; k < TAPS; k++) { const h = this.table[t + k], j = (s + k) & MASK; l += this.st[0][j] * h; q += this.st[1][j] * h; }
      out[0][i] = l; if (out[1]) out[1][i] = q;
      this.rp += r;
    }
    return this.alive;
  }
}
registerProcessor('pitch-shifter', PitchShifter);
