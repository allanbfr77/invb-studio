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
  assert.ok(ev.some((l) => /\\blur14\\alpha&H90&\\t\(0,220,\\blur0\\alpha&H00&\)/.test(l)));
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
