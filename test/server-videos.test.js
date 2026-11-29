// Vídeos da equipe no corte: enviar, pôr por cima num momento (com o som dele) e no fim (encerramento, depois que o
// corte acaba). O arquivo exportado fica mais longo pelo tempo do encerramento.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test, assert, HAS_FFMPEG, boot, tmp, seedTone, waitRender } = require('./helpers');

const dur = (f) => {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-i', f]);
  const m = /Duration: (\d+):(\d+):([\d.]+)/.exec(String(r.stderr));
  return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 0;
};

test('vídeos da equipe: enviar, pôr por cima e no fim do corte', { skip: !HAS_FFMPEG }, async (t) => {
  const d = tmp(t);
  const dir = seedTone(d, 'vdvdvdvdvdvc');
  const s = await boot(t, d);
  // um vídeo de 3 s com som, em 16:9 (o corte sai em 9:16: por cima ele preenche, no fim ganha barras)
  const src = path.join(d, 'vinheta.mp4');
  spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=25:duration=3', '-f', 'lavfi', '-i', 'sine=frequency=660:duration=3', '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', src]);
  const up = await fetch(s.url + '/api/videos?name=Vinheta.mp4', {
    method: 'POST',
    headers: { 'x-invb': '1', 'content-type': 'video/mp4', cookie: s.cookie },
    body: fs.readFileSync(src),
  });
  assert.equal(up.status, 201);
  const v = await up.json();
  assert.equal(v.name, 'Vinheta');
  assert.ok(v.dur > 2.5 && v.dur < 3.5);
  assert.equal(v.hasAudio, true);
  assert.equal((await s.api('/videos')).body.length, 1);
  const bad = await fetch(s.url + '/api/videos?name=x', { method: 'POST', headers: { 'x-invb': '1', cookie: s.cookie }, body: 'não é vídeo' });
  assert.equal(bad.status, 415);

  const base = '/uploads/vdvdvdvdvdvc/clips/m111111111111';
  await s.api(base + '/render', {
    json: {
      captions: false,
      format: '9:16',
      inserts: [
        { vid: v.id, at: 1, from: 0, dur: 2, audio: true }, // por cima, de 1 s a 3 s, com o som dele
        { vid: v.id, end: true, from: 0.5, dur: 2 }, // encerramento: 2 s depois do fim
      ],
    },
  });
  const st = await waitRender(s, 'vdvdvdvdvdvc');
  assert.equal(st.status, 'done', st.error);
  const out = path.join(dir, 'clips', st.file);
  const total = dur(out);
  assert.ok(total > 7.6 && total < 8.6, `6 s do corte + 2 s do encerramento (deu ${total})`);
  // link do Drive: não é do Drive, ou é de pasta → explica (o download em si precisa da internet)
  assert.equal((await s.api('/videos/drive', { json: { url: 'https://vimeo.com/1' } })).status, 400);
  const pasta = await s.api('/videos/drive', { json: { url: 'https://drive.google.com/drive/folders/1AbCdEfGhIjKlMn' } });
  assert.equal(pasta.status, 400);
  assert.match(pasta.body.error, /pasta/);
  assert.equal((await s.api('/videos/' + v.id, { method: 'DELETE' })).status, 200);
  assert.equal((await s.api('/videos')).body.length, 0);
});
