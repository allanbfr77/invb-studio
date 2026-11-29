// Música de fundo por link do YouTube: o Studio baixa só o áudio (yt-dlp) e guarda na biblioteca de músicas;
// a exportação aceita essa música e o trecho escolhido (começar em).
const path = require('node:path');
const { test, assert, HAS_FFMPEG, boot, tmp, seedTone, waitRender } = require('./helpers');

test('música do YouTube: baixa o áudio, guarda, recusa link inválido e vídeo longo, e entra na exportação', { skip: !HAS_FFMPEG || process.platform === 'win32' }, async (t) => {
  const d = tmp(t);
  seedTone(d, 'yyyyyyyyyyyc');
  const s = await boot(t, d, { env: { YTDLP_PATH: path.join(__dirname, 'fixtures', 'fake-ytdlp.js') } });
  assert.equal((await s.api('/music/youtube', { json: { url: 'https://vimeo.com/123' } })).status, 400);
  const longo = await s.api('/music/youtube', { json: { url: 'https://youtu.be/LONGOLONGO1' } });
  assert.equal(longo.status, 400);
  assert.match(longo.body.error, /15 minutos/);
  const r = await s.api('/music/youtube', { json: { url: 'https://www.youtube.com/watch?v=abcdefghijk&t=30' } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.id, 'ytabcdefghijk');
  assert.equal(r.body.name, 'Louvor de fundo (instrumental)');
  assert.equal(r.body.dur, 95);
  const list = (await s.api('/music')).body;
  assert.ok(list.some((x) => x.id === 'ytabcdefghijk'));
  const f = await fetch(s.url + '/api/music/ytabcdefghijk/file', { headers: { 'x-invb': '1', cookie: s.cookie } });
  assert.equal(f.status, 200);
  // de novo: não baixa outra vez
  assert.equal((await s.api('/music/youtube', { json: { url: 'https://youtu.be/abcdefghijk' } })).body.at, r.body.at);
  // exportação com a música do YouTube, começando no segundo 1
  await s.api('/uploads/yyyyyyyyyyyc/clips/m111111111111/render', {
    json: { captions: false, music: { mediaId: 'ytabcdefghijk', vol: 0.3, duck: false, from: 1 } },
  });
  const st = await waitRender(s, 'yyyyyyyyyyyc');
  assert.equal(st.status, 'done', st.error);
});
