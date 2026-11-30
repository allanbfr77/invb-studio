// Voz separada ("Deixar só a voz" / remover a música de fundo): o modelo roda uma vez por trecho da pregação e o
// resultado fica guardado em clips/voz/. A prévia do editor toca essa voz (sem a música antiga, sem precisar exportar)
// e a exportação reaproveita o mesmo arquivo quando ele cobre o trecho do corte (sem rodar o modelo de novo).
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { U, tools } = require('./config');
const { run, log } = require('./store');

const KEEP = 6; // quantos trechos separados ficam guardados por pregação (cada minuto ≈ 10 MB)
const busy = new Map(); // trecho sendo separado agora → promessa (dois pedidos iguais esperam o mesmo)
const vdir = (id) => U(id, 'clips', 'voz');
const fname = (a, b) => `voz-${a.toFixed(2)}-${b.toFixed(2)}.wav`;

async function list(id) {
  let names = [];
  try {
    names = await fsp.readdir(vdir(id));
  } catch {
    return [];
  }
  return names
    .map((f) => {
      const m = /^voz-([\d.]+)-([\d.]+)\.wav$/.exec(f);
      return m ? { f, a: +m[1], b: +m[2] } : null;
    })
    .filter(Boolean);
}

/** Um arquivo já separado que cobre [a, b] (segundos da pregação), ou null. */
async function covering(id, a, b) {
  const x = (await list(id)).find((y) => y.a <= a + 0.01 && y.b >= b - 0.01);
  return x ? { file: path.join(vdir(id), x.f), name: x.f, a: x.a, b: x.b } : null;
}

/** Trecho sendo separado agora que cobre [a, b] (para a prévia mostrar "separando…"). */
const working = (id, a, b) =>
  [...busy.keys()].some((k) => {
    const m = new RegExp(`^${id}:([\\d.]+)-([\\d.]+)$`).exec(k);
    return m && +m[1] <= a + 0.01 && +m[2] >= b - 0.01;
  });

// guarda só os mais recentes
async function prune(id) {
  const l = await list(id);
  if (l.length <= KEEP) return;
  const withT = await Promise.all(
    l.map(async (x) => ({ ...x, t: (await fsp.stat(path.join(vdir(id), x.f)).catch(() => ({ mtimeMs: 0 }))).mtimeMs })),
  );
  withT.sort((p, q) => q.t - p.t);
  for (const x of withT.slice(KEEP)) await fsp.rm(path.join(vdir(id), x.f), { force: true });
}

/**
 * Separa a voz de [a, b] do arquivo da pregação (ou devolve o que já está guardado).
 * runner: quem roda os programas (a exportação passa o dela, para o "Cancelar" conseguir parar o modelo).
 */
async function separate(id, orig, a, b, runner = run) {
  const hit = await covering(id, a, b);
  if (hit) return hit;
  if (!tools.demucs)
    throw new Error(
      'A remoção de música não está instalada neste computador. Rode uma vez o arquivo install/instalar-voz-ia e abra o app de novo.',
    );
  const key = `${id}:${a.toFixed(2)}-${b.toFixed(2)}`;
  if (busy.has(key)) return busy.get(key);
  const job = (async () => {
    await fsp.mkdir(vdir(id), { recursive: true });
    const work = path.join(vdir(id), 'tmp-' + Math.random().toString(36).slice(2, 10));
    await fsp.mkdir(work, { recursive: true });
    try {
      const ex = await runner(
        tools.ffmpeg,
        ['-y', '-ss', a.toFixed(3), '-t', (b - a).toFixed(3), '-i', orig, '-vn', '-ac', '2', '-ar', '44100', 'src.wav'],
        { cwd: work },
      );
      if (ex.code !== 0) throw new Error('Não consegui ler o áudio do corte para separar a voz.');
      const sp = await runner(
        tools.demucs[0],
        [...tools.demucs.slice(1), '--two-stems=vocals', '-n', 'htdemucs', '-o', 'sep', 'src.wav'],
        { cwd: work },
      );
      const voc = path.join(work, 'sep', 'htdemucs', 'src', 'vocals.wav');
      if (sp.code !== 0 || !fs.existsSync(voc))
        throw new Error(
          'A separação da voz falhou. ' +
            (sp.err || '')
              .split(/[\r\n]+/)
              .filter(Boolean)
              .slice(-1)
              .join('')
              .slice(0, 200),
        );
      const out = path.join(vdir(id), fname(a, b));
      await fsp.rename(voc, out);
      log('voz separada', id, `${a.toFixed(1)}s a ${b.toFixed(1)}s`);
      await prune(id);
      return { file: out, name: fname(a, b), a, b };
    } finally {
      await fsp.rm(work, { recursive: true, force: true });
    }
  })().finally(() => busy.delete(key));
  busy.set(key, job);
  return job;
}

const okName = (n) => /^voz-[\d.]+-[\d.]+\.wav$/.test(n || '');

module.exports = { separate, covering, working, vdir, okName };
