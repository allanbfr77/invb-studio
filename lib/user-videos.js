// Vídeos da equipe (gaveta Vídeos do editor): vinhetas, encerramentos, testemunhos, trechos de louvor. Ficam salvos em
// data/videos/ e entram no corte em qualquer momento (por cima do vídeo, com ou sem o som deles) ou depois que o
// corte acaba (encerramento). A exportação usa (lib/render.js).
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { cfg, tools } = require('./config');
const { readJson, writeJson, withLock, run } = require('./store');

const fail = (status, message) => Object.assign(new Error(message), { status });
const DIR = (...p) => path.join(cfg.dataDir, 'videos', ...p);
const okId = (id) => /^uv[a-z0-9]{8,16}$/.test(String(id || ''));
const index = () => readJson(DIR('index.json'), []);
const find = async (id) => (okId(id) ? (await index()).find((x) => x.id === id) || null : null);
const fileOf = (it) => DIR(it.id + it.ext);
const TYPES = { '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm' };

// formato pelo começo do arquivo: MP4/MOV (caixa "ftyp") ou WebM/MKV (EBML)
function sniff(b) {
  if (b.length < 12) return null;
  if (b.slice(4, 8).toString() === 'ftyp') return /qt {2}/.test(b.slice(8, 12).toString()) ? '.mov' : '.mp4';
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return '.webm';
  return null;
}
/** Duração, tamanho e se tem som (pelo ffmpeg). */
async function probe(file) {
  const r = await run(tools.ffmpeg || 'ffmpeg', ['-hide_banner', '-i', file]);
  const t = r.err || '';
  const d = /Duration: (\d+):(\d+):([\d.]+)/.exec(t);
  const v = /Video:[^\n]*?(\d{2,5})x(\d{2,5})/.exec(t);
  return {
    dur: d ? +(+d[1] * 3600 + +d[2] * 60 + +d[3]).toFixed(2) : 0,
    w: v ? +v[1] : 0,
    h: v ? +v[2] : 0,
    hasAudio: /Stream #[^\n]*Audio:/.test(t),
  };
}
async function add(buf, name) {
  const ext = sniff(buf);
  if (!ext) throw fail(415, 'Use um vídeo MP4, MOV ou WebM.');
  const id = 'uv' + Math.random().toString(36).slice(2, 12).padEnd(10, '0');
  await fsp.mkdir(DIR(), { recursive: true });
  await fsp.writeFile(DIR(id + ext), buf);
  const p = await probe(DIR(id + ext));
  if (!p.dur || !p.w) {
    await fsp.rm(DIR(id + ext), { force: true });
    throw fail(415, 'Não consegui ler esse vídeo. Tente exportar de novo em MP4.');
  }
  const it = {
    id,
    ext,
    name: String(name || 'Vídeo')
      .replace(/\.[a-z0-9]+$/i, '')
      .slice(0, 80),
    size: buf.length,
    ...p,
    at: Date.now(),
  };
  await withLock('videos', async () => {
    const all = await index();
    all.push(it);
    await writeJson(DIR('index.json'), all);
  });
  return it;
}
async function drop(id) {
  const it = await find(id);
  if (!it) throw fail(404, 'Vídeo não encontrado.');
  await fsp.rm(fileOf(it), { force: true });
  await withLock('videos', async () =>
    writeJson(
      DIR('index.json'),
      (await index()).filter((x) => x.id !== id),
    ),
  );
}

module.exports = { index, find, fileOf, add, drop, probe, TYPES, okId };
