// Salvar grava no próprio corte (a equipe quer assim: editou, ficou) — não cria mais "Título · versão N".
const { test, assert, HAS_FFMPEG, boot, tmp, seedTone } = require('./helpers');

test('salvar a edição grava no próprio corte, sem criar cópia', { skip: !HAS_FFMPEG }, async (t) => {
  const d = tmp(t);
  seedTone(d, 'vvvvvvvvvvvc');
  const s = await boot(t, d);
  const base = '/uploads/vvvvvvvvvvvc/clips';
  const id = (await s.api(base)).body[0].id;
  const r = await s.api(`${base}/${id}`, { method: 'PATCH', json: { editor: { format: '9:16' } } });
  assert.equal(r.status, 200);
  const list = (await s.api(base)).body;
  assert.equal(list.length, 1); // nenhuma cópia
  assert.equal(list[0].editor.format, '9:16');
  assert.notEqual((await s.api(`${base}/${id}/version`, { json: { editor: {} } })).status, 201); // a rota saiu
});
