// Efeitos de câmera (aproximar, afastar, zoom, pulso) exportam até o fim do trecho. No fim do "afastar", a conta
// 1,15−0,15 dava 0,9999… e a imagem ficava 2 px menor que o quadro: o recorte falhava e a exportação parava.
const { test, assert, HAS_FFMPEG, boot, tmp, seedTone, waitRender } = require('./helpers');

test('efeitos de câmera exportam sem quebrar no último quadro', { skip: !HAS_FFMPEG }, async (t) => {
  const d = tmp(t);
  seedTone(d, 'zzzzzzzzzzzc');
  const s = await boot(t, d);
  const base = '/uploads/zzzzzzzzzzzc/clips/m111111111111';
  for (const type of ['pull', 'push', 'zoom', 'pulse']) {
    const r = await s.api(base + '/render', {
      json: { captions: false, format: '9:16', fx: [{ type, start: 1, end: 5.5 }] },
    });
    assert.equal(r.status, 202, type);
    const st = await waitRender(s, 'zzzzzzzzzzzc');
    assert.equal(st.status, 'done', `${type}: ${st.error || ''}`);
  }
});
