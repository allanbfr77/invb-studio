// Artes fixas: a logo da igreja vem com o app e entra em todo corte exportado; a equipe importa outras artes e
// liga/desliga cada uma; um corte pode sair sem elas (fixArts: false).
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test, assert, HAS_FFMPEG, boot, tmp, seedTone, waitRender } = require('./helpers');

// brilho médio do topo do quadro onde fica a logo (no vídeo de teste, um fundo colorido)
const topLuma = (file, dir) => {
  const png = path.join(dir, 'f.png');
  spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', '1', '-i', file, '-frames:v', '1', '-vf', 'crop=iw*0.33:ih*0.05:iw*0.335:ih*0.065,scale=1:1,format=gray', png]);
  const r = spawnSync('ffmpeg', ['-loglevel', 'error', '-i', png, '-f', 'rawvideo', '-pix_fmt', 'gray', '-']);
  return r.stdout[0];
};

test('artes fixas: logo da igreja em todo corte, importar, desligar e corte sem elas', { skip: !HAS_FFMPEG }, async (t) => {
  const d = tmp(t);
  const dir = seedTone(d, 'fffffffffffc');
  const s = await boot(t, d);
  let list = (await s.api('/fixed-arts')).body;
  assert.equal(list.length, 1);
  assert.equal(list[0].id, 'logo-igreja');
  assert.equal(list[0].on, true);
  assert.equal(list[0].url, '/img/arte-logo-igreja.png');
  assert.equal(list[0].file, undefined); // o caminho no disco não sai para o navegador
  assert.notEqual((await s.api('/fixed-arts/logo-igreja', { method: 'DELETE' })).status, 200); // a logo não se exclui

  const base = '/uploads/fffffffffffc/clips/m111111111111';
  const clipsDir = path.join(dir, 'clips');
  const render = async (json) => {
    await s.api(base + '/render', { json: { captions: false, format: '9:16', ...json } });
    const st = await waitRender(s, 'fffffffffffc');
    assert.equal(st.status, 'done', st.error);
    return path.join(clipsDir, st.file);
  };
  const withLogo = topLuma(await render({}), d);
  const noLogo = topLuma(await render({ fixArts: false }), d);
  assert.ok(withLogo > noLogo + 20, `a logo clareia o topo (com ${withLogo}, sem ${noLogo})`);

  // importar uma arte (PNG) e desligar a logo
  const png = fs.readFileSync(path.join(__dirname, '..', 'public', 'img', 'arte-logo-igreja.png'));
  const up = await fetch(s.url + '/api/fixed-arts?name=Moldura.png', {
    method: 'POST',
    headers: { 'x-invb': '1', 'content-type': 'image/png', cookie: s.cookie },
    body: png,
  });
  assert.equal(up.status, 201);
  const art = await up.json();
  assert.equal(art.name, 'Moldura');
  assert.equal(art.on, true);
  await s.api('/fixed-arts/logo-igreja', { method: 'PATCH', json: { on: false } });
  list = (await s.api('/fixed-arts')).body;
  assert.deepEqual(
    list.map((x) => [x.id === 'logo-igreja' ? 'logo' : x.name, x.on]),
    [
      ['logo', false],
      ['Moldura', true],
    ],
  );
  // a arte importada não aparece na Mídia
  const lib = (await s.api('/library')).body;
  assert.ok(lib.every((x) => x.kind === 'fixed' || x.id !== art.imgId));
  assert.equal((await s.api('/fixed-arts/' + art.id, { method: 'DELETE' })).status, 200);
  assert.equal((await s.api('/fixed-arts')).body.length, 1);
});
