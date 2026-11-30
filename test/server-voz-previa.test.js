// Prévia sem a música de fundo: o editor pede a voz separada do trecho do corte, espera ficar pronta e toca o arquivo.
// A exportação com "Deixar só a voz" reaproveita o mesmo arquivo (o modelo não roda de novo).
const fs = require('node:fs');
const path = require('node:path');
const { test, assert, HAS_FFMPEG, boot, tmp, seedTone, waitRender, fakeDemucs } = require('./helpers');

test('voz separada para a prévia: pede, espera, toca e a exportação reaproveita', { skip: !HAS_FFMPEG }, async (t) => {
  const d = tmp(t);
  const dir = seedTone(d, 'vzvzvzvzvzvz');
  // demucs falso que conta quantas vezes rodou
  const real = fakeDemucs(d);
  const count = path.join(d, 'demucs-vezes.txt');
  const wrap = path.join(d, 'demucs-contador.sh');
  fs.writeFileSync(wrap, `#!/bin/bash\nfor a in "$@"; do [ "$a" = "--help" ] && exec "${real}" "$@"; done\necho x >> "${count}"\nexec "${real}" "$@"\n`, { mode: 0o755 });
  const s = await boot(t, d, { env: { DEMUCS_PYTHON: wrap } });
  const base = '/uploads/vzvzvzvzvzvz/clips/m111111111111';
  let r = await s.api(base + '/voice', { json: { start: 0, end: 6 } });
  assert.ok(r.status === 202 || r.status === 200, `status ${r.status}`);
  for (let i = 0; i < 60 && r.status !== 200; i++) {
    await new Promise((ok) => setTimeout(ok, 250));
    r = await s.api(base + '/voice', { json: { start: 0, end: 6 } });
  }
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.status, 'done');
  assert.equal(r.body.a, 0);
  const f = await fetch(s.url + r.body.url, { headers: { cookie: s.cookie, range: 'bytes=0-99' } });
  assert.equal(f.status, 206);
  assert.match(f.headers.get('content-type') || '', /audio\/wav/);
  // nome fora do padrão: 404
  assert.equal((await s.api(base + '/voice/..%2Fclips.json')).status, 404);
  // a exportação com a voz separada usa o arquivo guardado
  await s.api(base + '/render', { json: { captions: false, voice: 'ia' } });
  const st = await waitRender(s, 'vzvzvzvzvzvz');
  assert.equal(st.status, 'done', st.error);
  assert.ok(fs.existsSync(path.join(dir, 'clips', st.file)));
  assert.equal(fs.readFileSync(count, 'utf8').trim().split('\n').length, 1, 'o modelo rodou uma vez só');
});
