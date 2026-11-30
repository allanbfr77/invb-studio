// Música de fundo: sai também no MP3 ("só o áudio"), toca por cima do encerramento quando vai "até o fim de tudo" e
// respeita "entra aos / sai aos" (tempo do corte, com a velocidade aplicada).
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test, assert, HAS_FFMPEG, boot, tmp, seedTone, waitRender, fakeDemucs } = require('./helpers');

const vol = (f, a, b) => {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-ss', String(a), '-t', String(b - a), '-i', f, '-af', 'volumedetect', '-f', 'null', '-']);
  const m = /mean_volume: (-?[\d.]+)/.exec(String(r.stderr));
  return m ? +m[1] : -999;
};

test('música no MP3, por cima do encerramento e com entra/sai aos', { skip: !HAS_FFMPEG }, async (t) => {
  const d = tmp(t);
  const dir = seedTone(d, 'mtmtmtmtmtmt');
  const s = await boot(t, d, { env: { DEMUCS_PYTHON: fakeDemucs(d) } }); // voz separada = silêncio: o que soar é a música
  const mf = path.join(d, 'm.mp3'),
    vf = path.join(d, 'e.mp4');
  spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=f=700:d=30', mf]);
  spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=25:duration=3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', vf]);
  const mu = await (await fetch(s.url + '/api/music?name=M', { method: 'POST', headers: { cookie: s.cookie, 'x-invb': '1' }, body: fs.readFileSync(mf) })).json();
  const vd = await (
    await fetch(s.url + '/api/videos?name=E.mp4', { method: 'POST', headers: { cookie: s.cookie, 'x-invb': '1', 'content-type': 'video/mp4' }, body: fs.readFileSync(vf) })
  ).json();
  const base = { captions: false, audio: true, voice: 'ia', speed: 1.15, inserts: [{ vid: vd.id, end: true, from: 0, dur: 3, audio: false }] };
  // até o fim de tudo: corte 6 s a 1,15x (5,2 s) + 3 s de encerramento, com música também no encerramento
  await s.api('/uploads/mtmtmtmtmtmt/clips/m111111111111/render', { json: { ...base, music: { mediaId: mu.id, vol: 0.6, duck: false } } });
  let st = await waitRender(s, 'mtmtmtmtmtmt');
  assert.equal(st.status, 'done', st.error);
  let f = path.join(dir, 'clips', st.file);
  assert.match(st.file, /\.mp3$/);
  assert.ok(Math.abs(st.seconds - 8.2) < 0.3, `duração ${st.seconds}`);
  assert.ok(vol(f, 1, 4) > -45, 'música no corte');
  assert.ok(vol(f, 5.6, 7.2) > -45, 'música por cima do encerramento');
  // entra aos 2 s e sai aos 4 s do corte (1,74 s a 3,48 s no arquivo)
  await s.api('/uploads/mtmtmtmtmtmt/clips/m111111111111/render', { json: { ...base, music: { mediaId: mu.id, vol: 0.6, duck: false, at: 2, until: 4 } } });
  st = await waitRender(s, 'mtmtmtmtmtmt');
  assert.equal(st.status, 'done', st.error);
  f = path.join(dir, 'clips', st.file);
  assert.ok(vol(f, 0, 1.5) < -80, 'antes de entrar, sem música');
  assert.ok(vol(f, 2, 3.2) > -45, 'música entre 2 s e 4 s');
  assert.ok(vol(f, 4, 7) < -80, 'depois de sair, sem música');
});
