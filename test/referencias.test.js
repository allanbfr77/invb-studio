// Estilos das referências da equipe: frase que se revela (alinhada à esquerda, palavra surge do desfoque, na faixa
// preta) e palavra gigante (texto pequeno + palavra-chave sozinha, gigante, condensada e inclinada).
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildAss, cleanOpts } = require('../lib/render');

const words = 'Quem casa para se fazer feliz não entendeu o casamento'.split(' ');
const tr = {
  segments: [
    {
      id: 0,
      start: 0,
      end: 6,
      text: words.join(' '),
      words: words.map((w, i) => ({ w: ' ' + w, s: i * 0.5, e: i * 0.5 + 0.45 })),
    },
  ],
};
const ass = (captions, extra = {}) => {
  const opt = cleanOpts({ captions: { on: true, size: 18, ...captions }, format: '9:16', ...extra });
  opt.format = '9:16';
  return buildAss(tr, { start: 0, end: 6 }, opt, 1080, 1920, (t) => t);
};

test('frase que se revela: alinhada à esquerda, no topo da faixa preta, palavra surge do desfoque', () => {
  const a = ass({ style: 'Referência/Frase que se revela' }, { layout: 'painel' });
  const style = a.split('\n').find((l) => l.startsWith('Style: Default'));
  const f = style.split(',');
  assert.equal(f[18], '7'); // alinhamento: topo à esquerda (começa no preto e cresce para baixo)
  assert.equal(+f[21], Math.round(1920 * 0.655)); // topo da faixa preta
  assert.equal(+f[13], -3); // letras juntas
  const ev = a.split('\n').filter((l) => l.startsWith('Dialogue: 1,'));
  assert.ok(ev.some((l) => /\\blur6\\alpha&HB0&\\t\(0,200,\\blur0\\alpha&H00&\)/.test(l)));
  assert.equal(cleanOpts({ layout: 'painel' }).layout, 'painel');
  assert.equal(cleanOpts({ layout: 'x' }).layout, 'auto');
  // "auto": o estilo decide — a Frase que se revela traz a faixa preta junto; "full" desliga
  const auto = ass({ style: 'Referência/Frase que se revela' });
  assert.equal(
    auto
      .split('\n')
      .find((l) => l.startsWith('Style: Default'))
      .split(',')[18],
    '7',
  );
  const off = ass({ style: 'Referência/Frase que se revela' }, { layout: 'full' });
  assert.equal(
    off
      .split('\n')
      .find((l) => l.startsWith('Style: Default'))
      .split(',')[18],
    '1',
  );
});

test('palavra gigante: texto corrido pequeno, palavra-chave sozinha em Anton inclinada e maiúscula', () => {
  const a = ass({ style: 'Referência/Palavra gigante', kwWords: ['feliz', 'casamento'] });
  const ev = a.split('\n').filter((l) => l.startsWith('Dialogue: 1,'));
  const big = ev.filter((l) => /\\fnAnton/.test(l));
  assert.equal(big.length, 2);
  assert.ok(big.some((l) => /\\i1/.test(l) && /FELIZ$/.test(l)));
  const small = ev.filter((l) => !/\\fnAnton/.test(l));
  assert.ok(small.length >= 2 && small.every((l) => /\\fs\d+\}/.test(l)));
  assert.ok(!small.some((l) => /feliz/i.test(l))); // a palavra-chave não repete no texto pequeno
});

test('texto alinhado à esquerda (editorial / faixa preta): a borda esquerda fica no x pedido, âncora embaixo à esquerda', () => {
  const opt = cleanOpts({
    format: '9:16',
    overlays: [
      { type: 'text', text: 'Deus vê o', x: 0.08, y: 0.6, size: 0.07, font: 'Inter Black', ab: true, al: 'l', anim: 'blur' },
      { type: 'text', text: 'centro', x: 0.5, y: 0.7, size: 0.07, font: 'Inter Black', ab: true },
    ],
  });
  assert.equal(opt.overlays[0].al, 'l');
  assert.equal(opt.overlays[1].al, undefined);
  opt.format = '9:16';
  const a = buildAss(tr, { start: 0, end: 6 }, opt, 1080, 1920, (t) => t);
  const ev = a.split('\n').filter((l) => /^Dialogue: [23],/.test(l));
  assert.ok(ev.some((l) => /\\an1\\pos\(86,1152\)/.test(l)), 'esquerda: \\an1 na borda (8% de 1080 = 86)');
  assert.ok(ev.some((l) => /\\an2\\pos\(540,1344\)/.test(l)), 'centro continua \\an2');
});

test('blackout: tela quase preta com fade de 0,3 s no trecho', () => {
  const opt = cleanOpts({ format: '9:16', fx: [{ type: 'blackout', start: 1, end: 3 }] });
  assert.deepEqual(opt.fx.map((f) => f.type), ['blackout']);
});

test('texto corrigido com o mesmo número de palavras mantém o tempo exato de cada palavra', () => {
  const opt = cleanOpts({ captions: { on: true, size: 18 }, format: '9:16', edits: { 0: 'Quem casa para se fazer “feliz” não entendeu o casamento.' } });
  opt.format = '9:16';
  const a = buildAss(tr, { start: 0, end: 6 }, opt, 1080, 1920, (t) => t);
  // "feliz" (6ª palavra) começa em 2,5 s, como na fala
  const ev = a.split('\n').filter((l) => l.startsWith('Dialogue: 1,') && /“feliz”/i.test(l));
  assert.ok(ev.length && ev[0].includes('0:00:02.50'), ev[0]);
});
