// Salvar no editor cria uma nova versão do corte: o original fica exatamente como estava.
const { test, assert, HAS_FFMPEG, boot, tmp, seedTone } = require('./helpers');

test('nova versão: cópia do corte com a edição nova, logo depois do original, que não muda', { skip: !HAS_FFMPEG }, async (t) => {
  const d = tmp(t);
  seedTone(d, 'vvvvvvvvvvvc');
  const s = await boot(t, d);
  const base = '/uploads/vvvvvvvvvvvc/clips';
  const before = (await s.api(base)).body;
  const orig = before.find((x) => x.id === 'm111111111111');
  const ed = { format: '9:16', cap: { on: true, style: 'Palavra por palavra/Dourado' } };
  const r = await s.api(base + '/m111111111111/version', { json: { editor: ed } });
  assert.equal(r.status, 201);
  assert.match(r.body.title, / · versão 2$/);
  assert.equal(r.body.versionOf, 'm111111111111');
  assert.equal(r.body.manual, !!orig.manual); // na mesma aba do original
  assert.equal(r.body.editor.cap.style, 'Palavra por palavra/Dourado');
  const after = (await s.api(base)).body;
  const i = after.findIndex((x) => x.id === 'm111111111111');
  assert.equal(after[i + 1].id, r.body.id); // logo depois do original
  assert.deepEqual(after[i].editor, orig.editor); // o original não mudou
  assert.equal(after[i].title, orig.title);
  // versão da versão: continua a contagem a partir do título original
  const r2 = await s.api(`${base}/${r.body.id}/version`, { json: { editor: ed } });
  assert.match(r2.body.title, / · versão 3$/);
  assert.equal(r2.body.versionOf, 'm111111111111');
  assert.equal((await s.api(base + '/m111111111111/version', { json: { editor: [] } })).status, 400);
});
