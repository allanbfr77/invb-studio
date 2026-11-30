// Prévia do editor (public/editor/videos.js e som.js): com a velocidade diferente de 1x, o vídeo inserido e a música
// não podem ser "puxados" (busca) a cada poucos segundos — era o engasgo de imagem e de som. E o encerramento toca um
// vídeo depois do outro e devolve a prévia. Roda os arquivos do navegador numa caixa (vm) com um vídeo de mentira.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// elemento de mídia de mentira: conta as buscas (currentTime atribuído) e anda sozinho em step()
class FakeMedia {
  constructor() {
    this._t = 0;
    this.seeks = 0;
    this.playbackRate = 1;
    this.paused = true;
    this.seeking = false;
    this.muted = false;
    this.src = '';
    this.duration = 1000;
    this.style = {};
    this.className = '';
    this.ls = {};
  }
  get currentTime() {
    return this._t;
  }
  set currentTime(x) {
    this.seeks++;
    this._t = x;
  }
  play() {
    this.paused = false;
    return Promise.resolve();
  }
  pause() {
    this.paused = true;
  }
  addEventListener(k, fn) {
    (this.ls[k] = this.ls[k] || []).push(fn);
  }
  removeEventListener(k, fn) {
    this.ls[k] = (this.ls[k] || []).filter((f) => f !== fn);
  }
  emit(k) {
    for (const f of [...(this.ls[k] || [])]) f({ type: k });
  }
  step(dt) {
    if (!this.paused) this._t += dt * this.playbackRate;
  }
}

function box() {
  const made = [];
  const sandbox = {
    window: {
      ClipEditorParts: {
        base: { $: () => null, $$: () => [], clamp: (x, a, b) => Math.min(b, Math.max(a, x)), rid: () => 'r' + Math.random() },
      },
    },
    document: {
      createElement: () => {
        const m = new FakeMedia();
        made.push(m);
        return m;
      },
    },
    Audio: function () {
      const m = new FakeMedia();
      made.push(m);
      return m;
    },
    console,
  };
  vm.createContext(sandbox);
  for (const f of ['videos.js', 'som.js'])
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'editor', f), 'utf8'), sandbox);
  return { P: sandbox.window.ClipEditorParts, made };
}

function shared(st, v) {
  return {
    st,
    v,
    stage: { insertBefore() {}, querySelector: () => null },
    esc: (s) => s,
    api: () => Promise.resolve([]),
    toast() {},
    commit() {},
    D: () => st.end - st.start,
    relT: () => Math.max(0, v.currentTime - st.start),
    tm: (x) => String(x),
    upload: { id: 'u' },
    clip: { id: 'c' },
    // a mesma conta do editor (velocidade do corte, sem trechos removidos neste teste)
    outAt: (t) => t / (st.speed || 1),
  };
}

test('vídeo inserido toca na velocidade da prévia: a 1,5x não é puxado a cada poucos segundos', () => {
  const { P, made } = box();
  const st = { start: 30, end: 75, speed: 1.5, inserts: [{ id: 'i1', vid: 'v1', at: 2, from: 0, dur: 10, audio: true }], sfx: [], music: null };
  const v = new FakeMedia();
  v._t = 31.5;
  v.playbackRate = 1.5;
  v.paused = false;
  const sh = shared(st, v);
  P.videos(sh);
  const layer = made[0];
  for (let i = 0; i < 60 * 6; i++) {
    v.step(1 / 60);
    layer.step(1 / 60);
    sh.applyFx();
  }
  assert.equal(layer.playbackRate, 1.5, 'a camada acompanha a velocidade do vídeo principal');
  assert.ok(layer.seeks <= 1, `no máximo a busca de entrada (houve ${layer.seeks})`);
  assert.equal(v.muted, true, 'com o som do vídeo, a voz do pregador fica muda enquanto ele aparece');
});

test('música da prévia anda no tempo de saída: a 1,05x não é puxada', () => {
  const { P, made } = box();
  const st = { start: 30, end: 75, speed: 1.05, inserts: [], sfx: [], music: { mediaId: 'm1', vol: 0.3, duck: false, from: 0 } };
  const v = new FakeMedia();
  v._t = 30;
  v.playbackRate = 1.05;
  v.paused = false;
  const sh = shared(st, v);
  P.som(sh);
  const music = made.find((m) => m.loop === true) || made[0];
  for (let i = 0; i < 60 * 30; i++) {
    v.step(1 / 60);
    music.step(1 / 60);
    sh.applyFx();
  }
  assert.equal(music.seeks, 0, `a música não pode ser puxada (houve ${music.seeks})`);
  assert.equal(music.playbackRate, 1);
});

test('encerramento: toca os vídeos do fim em sequência, ajustados ao quadro, e devolve a prévia', () => {
  const { P, made } = box();
  const ends = [
    { id: 'e1', vid: 'a', end: true, at: 0, from: 0, dur: 3, audio: true },
    { id: 'e2', vid: 'b', end: true, at: 0, from: 1, dur: 2, audio: false },
  ];
  const st = { start: 30, end: 75, speed: 1.05, inserts: ends, sfx: [], music: null };
  const v = new FakeMedia();
  v._t = 74.96;
  const sh = shared(st, v);
  P.videos(sh);
  const layer = made[0];
  let done = 0;
  sh.playEnd(ends, () => done++);
  assert.equal(layer.style.objectFit, 'contain', 'com barras pretas, como a exportação');
  assert.equal(layer.playbackRate, 1, 'o encerramento sai em 1x');
  assert.ok(layer.src.endsWith('/api/videos/a/file'));
  v.emit('pause'); // a pausa do fim do corte não para o encerramento
  assert.equal(layer.paused, false);
  layer._t = 2.96;
  layer.emit('timeupdate');
  assert.ok(layer.src.endsWith('/api/videos/b/file'), 'passa para o segundo');
  assert.equal(layer.currentTime, 1, 'a partir de');
  layer.emit('ended'); // o arquivo acabou antes: encerra também
  assert.equal(done, 1);
  assert.equal(layer.style.display, 'none');
  assert.equal(layer.style.objectFit, '', 'volta ao "cover" dos vídeos por cima');
  // tocar no meio do encerramento interrompe sem empilhar ouvintes
  sh.playEnd([ends[0]], () => done++);
  v.emit('play');
  assert.equal(done, 2);
  assert.equal((v.ls.play || []).filter((f) => f.name === 'cut').length, 0);
});

test('Safari recusa tocar com som o vídeo inserido: toca sem som, a fala volta e não há busca a cada quadro', async () => {
  const { P, made } = box();
  const st = { start: 30, end: 75, speed: 1.05, inserts: [{ id: 'i1', vid: 'v1', at: 2, from: 0, dur: 10, audio: true }], sfx: [], music: null };
  const v = new FakeMedia();
  v._t = 32;
  v.playbackRate = 1.05;
  v.paused = false;
  const sh = shared(st, v);
  P.videos(sh);
  const layer = made[0];
  let rejected = 0;
  layer.play = function () {
    if (!this.muted) {
      rejected++;
      return Promise.reject(Object.assign(new Error('no'), { name: 'NotAllowedError' }));
    }
    this.paused = false;
    return Promise.resolve();
  };
  for (let i = 0; i < 60 * 4; i++) {
    v.step(1 / 60);
    layer.step(1 / 60);
    sh.applyFx();
    await new Promise((r) => setImmediate(r)); // deixa a recusa do play() chegar
  }
  assert.equal(rejected, 1, 'tenta com som uma vez só');
  assert.equal(layer.muted, true, 'a camada passa a tocar sem som');
  assert.equal(layer.paused, false, 'e toca');
  assert.equal(v.muted, false, 'a voz do corte não fica muda');
  assert.ok(layer.seeks <= 2, `sem buscas repetidas (houve ${layer.seeks})`);
});

test('vídeo inserido mais longo que o arquivo (corte antigo): fica no último quadro, sem voltar ao começo', () => {
  const { P, made } = box();
  const st = { start: 30, end: 75, speed: 1, inserts: [{ id: 'i1', vid: 'v1', at: 2, from: 0, dur: 30, audio: false }], sfx: [], music: null };
  const v = new FakeMedia();
  v._t = 40;
  v.paused = false;
  const sh = shared(st, v);
  P.videos(sh);
  const layer = made[0];
  layer.duration = 12;
  for (let i = 0; i < 60 * 8; i++) {
    v.step(1 / 60);
    layer.step(1 / 60);
    if (layer._t >= layer.duration) {
      layer._t = layer.duration;
      layer.paused = true; // acabou
    }
    sh.applyFx();
  }
  assert.ok(layer.seeks <= 1, `sem buscas depois do fim (houve ${layer.seeks})`);
  assert.equal(layer.paused, true);
});
