// Velocidade por trecho: 1x, depois um trecho mais rápido, depois volta. O arquivo sai com a duração certa e com som.
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test, assert, HAS_FFMPEG, boot, tmp, seedTone, waitRender } = require('./helpers');

const info = (f) => {
  const t = String(spawnSync('ffmpeg', ['-hide_banner', '-i', f]).stderr);
  const m = /Duration: (\d+):(\d+):([\d.]+)/.exec(t);
  return { dur: m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 0, audio: /Audio:/.test(t) };
};

test('velocidade por trecho: 6 s com 2 s a 2x viram 5 s', { skip: !HAS_FFMPEG }, async (t) => {
  const d = tmp(t);
  const dir = seedTone(d, 'spspspspspsc');
  const s = await boot(t, d);
  const base = '/uploads/spspspspspsc/clips/m111111111111';
  await s.api(base + '/render', { json: { captions: false, speedRanges: [{ a: 2, b: 4, sp: 2 }] } });
  let st = await waitRender(s, 'spspspspspsc');
  assert.equal(st.status, 'done', st.error);
  let o = info(path.join(dir, 'clips', st.file));
  assert.ok(o.dur > 4.7 && o.dur < 5.3, `deu ${o.dur}`);
  assert.ok(o.audio);
  // sem engasgo na troca de velocidade: quadros num ritmo constante (nenhum intervalo maior que 1,5 quadro)
  const pts = String(
    spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'frame=pts_time', '-of', 'csv=p=0', path.join(dir, 'clips', st.file)]).stdout,
  )
    .split('\n')
    .filter(Boolean)
    .map(parseFloat)
    .filter((x) => !Number.isNaN(x));
  const gaps = pts.slice(1).map((x, i) => x - pts[i]);
  const step = (pts[pts.length - 1] - pts[0]) / (pts.length - 1);
  assert.ok(Math.max(...gaps) < step * 1.5, `maior intervalo ${Math.max(...gaps).toFixed(3)} s (quadro: ${step.toFixed(3)} s)`);
  // trecho sobreposto é ignorado; a velocidade do corte vale fora dos trechos (1,5x fora, 1x no trecho)
  await s.api(base + '/render', { json: { captions: false, speed: 1.5, speedRanges: [{ a: 0, b: 3, sp: 1 }, { a: 2, b: 5, sp: 2 }] } });
  st = await waitRender(s, 'spspspspspsc');
  assert.equal(st.status, 'done', st.error);
  o = info(path.join(dir, 'clips', st.file));
  assert.ok(o.dur > 4.7 && o.dur < 5.3, `3 s a 1x + 3 s a 1,5x = 5 s (deu ${o.dur})`);
});
