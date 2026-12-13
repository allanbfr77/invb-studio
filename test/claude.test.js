const test = require('node:test');
const assert = require('node:assert/strict');
const { suggestCuts, aiAvailable, MODEL } = require('../lib/claude');

const lines = [
  { start: 0, end: 4, text: 'Bom dia, igreja.' },
  { start: 60, end: 64, text: 'Porque Deus amou o mundo de tal maneira' },
  { start: 64, end: 69, text: 'que deu o seu Filho unigênito.' },
  { start: 3723, end: 3727, text: 'Amém.' },
];
// Cliente de mentira no lugar do SDK: guarda o pedido e devolve a resposta combinada.
const fake = (reply) => {
  const calls = [];
  return {
    calls,
    beta: {
      messages: {
        create: async (req) => {
          calls.push(req);
          if (reply instanceof Error) throw reply;
          return reply;
        },
      },
    },
  };
};
const answer = (cuts, extra = {}) => ({
  stop_reason: 'end_turn',
  content: [
    { type: 'thinking', thinking: '' },
    { type: 'text', text: JSON.stringify({ cuts }) },
  ],
  ...extra,
});

test('pede os cortes ao Claude com o modelo, a transcrição com tempos e saída estruturada', async () => {
  const c = fake(answer([{ start_seconds: 60, end_seconds: 120, title: 'O amor de Deus', reason: 'Trecho central.' }]));
  await suggestCuts({ client: c, name: 'Culto de domingo', lines, duration: 5400, count: 3 });
  const req = c.calls[0];
  assert.equal(req.model, MODEL);
  assert.equal(MODEL, 'claude-opus-5-5');
  assert.equal(req.fallbacks, 'default');
  assert.deepEqual(req.betas, ['server-side-fallback-2026-07-01']);
  assert.equal(req.output_config.format.type, 'json_schema');
  assert.equal(req.output_config.format.schema.additionalProperties, false);
  assert.ok(['low', 'medium', 'high'].includes(req.output_config.effort));
  const user = req.messages[0].content;
  assert.match(user, /Culto de domingo/);
  assert.match(user, /\[01:00\] Porque Deus amou o mundo de tal maneira/);
  assert.match(user, /\[1:02:03\] Amém\./);
  assert.match(user, /3 cortes/);
});

test('devolve os cortes com tempos em segundos, título e motivo', async () => {
  const c = fake(
    answer([{ start_seconds: 60, end_seconds: 120, title: 'O amor de Deus', reason: 'Trecho central.', score: 88 }]),
  );
  const r = await suggestCuts({ client: c, name: 'x', lines, duration: 5400 });
  assert.deepEqual(r, [{ start: 60, end: 120, title: 'O amor de Deus', reason: 'Trecho central.', score: 88 }]);
});

test('descarta sugestões impossíveis e ajusta o fim ao tamanho do vídeo', async () => {
  const c = fake(
    answer([
      { start_seconds: 100, end_seconds: 90, title: 'Invertido', reason: '' },
      { start_seconds: 10, end_seconds: 11, title: 'Curto', reason: '' },
      { start_seconds: 6000, end_seconds: 6060, title: 'Fora', reason: '' },
      { start_seconds: 5380, end_seconds: 5500, title: 'Final', reason: '' },
      { start_seconds: 60.4, end_seconds: 119.6, title: '', reason: '' },
    ]),
  );
  const r = await suggestCuts({ client: c, name: 'x', lines, duration: 5400 });
  assert.deepEqual(
    r.map((k) => [k.start, k.end, k.title]),
    [
      [5380, 5400, 'Final'],
      [60.4, 119.6, 'Corte 2'],
    ],
  );
});

test('recusa do modelo vira erro claro, sem tentar ler a resposta', async () => {
  const c = fake({ stop_reason: 'refusal', content: [], stop_details: { category: null } });
  await assert.rejects(
    () => suggestCuts({ client: c, name: 'x', lines, duration: 5400 }),
    (e) => /recusou/i.test(e.message) && e.status === 502,
  );
});

test('resposta cortada por limite de tamanho vira erro claro', async () => {
  const c = fake({ stop_reason: 'max_tokens', content: [{ type: 'text', text: '{"cuts":[' }] });
  await assert.rejects(
    () => suggestCuts({ client: c, name: 'x', lines, duration: 5400 }),
    (e) => /incompleta/i.test(e.message),
  );
});

test('transcrição vazia nem chama a API', async () => {
  const c = fake(answer([]));
  await assert.rejects(() => suggestCuts({ client: c, name: 'x', lines: [], duration: 10 }), /transcrição/i);
  assert.equal(c.calls.length, 0);
});

test('erros da API viram mensagens em português com o status certo', async () => {
  const Anthropic = require('@anthropic-ai/sdk');
  const mk = (Cls, status) =>
    new Cls(status, { type: 'error', error: { type: 'x', message: 'detalhe' } }, 'detalhe', new Headers());
  const cases = [
    [mk(Anthropic.AuthenticationError, 401), 401, /chave/i],
    [mk(Anthropic.RateLimitError, 429), 429, /limite/i],
    [mk(Anthropic.BadRequestError, 400), 502, /recusada|inválid/i],
  ];
  for (const [err, status, re] of cases) {
    await assert.rejects(
      () => suggestCuts({ client: fake(err), name: 'x', lines, duration: 5400 }),
      (e) => e.status === status && re.test(e.message),
      err.constructor.name,
    );
  }
});

test('aiAvailable: só com chave', () => {
  assert.equal(aiAvailable(''), false);
  assert.equal(aiAvailable(undefined), false);
  assert.equal(aiAvailable('sk-ant-teste'), true);
});

// --- título, descrição e hashtags de um corte ---
const { describeCut, INVITE } = require('../lib/claude');
const post = (o) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(o) }] });

test('describeCut envia o texto do corte e o nome da pregação, e pede saída estruturada', async () => {
  const c = fake(
    post({
      title: 'Deus não desiste de você',
      description: 'Uma palavra para quem está cansado.',
      hashtags: ['#fé', '#pregação'],
    }),
  );
  await describeCut({
    client: c,
    name: 'Na oficina do oleiro',
    text: 'O barro se quebrou na mão do oleiro, e ele fez de novo.',
    seconds: 45,
  });
  const req = c.calls[0];
  assert.equal(req.model, MODEL);
  assert.equal(req.fallbacks, 'default');
  assert.equal(req.output_config.format.type, 'json_schema');
  assert.deepEqual(req.output_config.format.schema.required, ['title', 'description', 'hashtags', 'youtube']);
  assert.deepEqual(req.output_config.format.schema.properties.youtube.required, ['title', 'description', 'tags', 'hashtags']);
  assert.match(req.messages[0].content, /Na oficina do oleiro/);
  assert.match(req.messages[0].content, /O barro se quebrou na mão do oleiro/);
  assert.match(req.messages[0].content, /45 segundos/);
});

test('describeCut devolve título, descrição e hashtags normalizadas', async () => {
  const c = fake(
    post({
      title: '  Deus não desiste de você  ',
      description: 'Uma palavra para quem está cansado.\n\nAssista até o fim.',
      hashtags: ['fé', '#Pregação', '# igreja nova vida', '#fé', '', '#a b!c'],
    }),
  );
  const r = await describeCut({ client: c, name: 'x', text: 'texto do corte', seconds: 30 });
  assert.deepEqual(r, {
    title: 'Deus não desiste de você',
    description: INVITE + '\n\nUma palavra para quem está cansado.\n\nAssista até o fim.',
    hashtags: ['#fé', '#pregação', '#igrejanovavida', '#abc'],
    youtube: { title: '', description: '', tags: [], hashtags: [] },
  });
});

test('describeCut devolve o texto próprio do YouTube: título de busca, descrição, tags sem # e 3 hashtags', async () => {
  const c = fake(
    post({
      title: 'Deus não desiste de você',
      description: 'Legenda do Instagram.',
      hashtags: ['#Fé'],
      youtube: {
        title: '  Ansiedade: o que Deus diz quando você está cansado  ',
        description: 'Pregação sobre ansiedade.\n\nInscreva-se no canal.',
        tags: ['#pregação sobre ansiedade', 'ansiedade', 'Ansiedade', 'palavra de deus para hoje', '', 'a,b'],
        hashtags: ['shorts', '#fe', '#ansiedade', '#extra'],
      },
    }),
  );
  const r = await describeCut({ client: c, name: 'x', text: 'texto', seconds: 30 });
  assert.deepEqual(r.youtube, {
    title: 'Ansiedade: o que Deus diz quando você está cansado',
    description: 'Pregação sobre ansiedade.\n\nInscreva-se no canal.',
    tags: ['pregação sobre ansiedade', 'ansiedade', 'palavra de deus para hoje', 'a b'],
    hashtags: ['#shorts', '#fe', '#ansiedade'],
  });
  assert.equal(r.description, INVITE + '\n\nLegenda do Instagram.');
});

test('describeCut: a legenda do Instagram sempre abre com o convite para o culto, com [dia] e [horário] para completar', async () => {
  const c = fake(
    post({
      title: 't',
      description: 'Esse vídeo falou com você? Te esperamos no culto de domingo, às 10h! 🙏\n\nDeus não te fez para a derrota. 🙌',
      hashtags: ['#Fé', '#Vitória'],
    }),
  );
  const r = await describeCut({ client: c, name: 'x', text: 'texto', seconds: 30 });
  assert.equal(INVITE, 'Esse vídeo falou com você? Te esperamos no culto de [dia], às [horário]! 🙏');
  assert.equal(r.description, INVITE + '\n\nDeus não te fez para a derrota. 🙌');
  assert.deepEqual(r.hashtags, ['#fé', '#vitória']);
});

test('youtubePost: as tags somam no máximo 500 caracteres (limite do YouTube)', () => {
  const { youtubePost } = require('../lib/claude');
  const r = youtubePost({ tags: Array.from({ length: 40 }, (_, i) => 'tag longa de pregação número ' + i) });
  assert.ok(r.tags.join(',').length <= 500);
  assert.ok(r.tags.length > 5);
});

test('describeCut limita a 5 hashtags (limite do Instagram), tira as genéricas e corta título longo', async () => {
  const c = fake(
    post({
      title: 'x'.repeat(300),
      description: 'd',
      hashtags: ['#reels', '#fyp', ...Array.from({ length: 30 }, (_, i) => '#tag' + i)],
    }),
  );
  const r = await describeCut({ client: c, name: 'x', text: 'texto', seconds: 30 });
  assert.equal(r.title.length, 120);
  assert.deepEqual(r.hashtags, ['#tag0', '#tag1', '#tag2', '#tag3', '#tag4']);
});

test('describeCut sem texto do corte nem chama a API', async () => {
  const c = fake(post({}));
  await assert.rejects(() => describeCut({ client: c, name: 'x', text: '   ', seconds: 30 }), /texto/i);
  assert.equal(c.calls.length, 0);
});

test('describeCut: recusa e erro da API viram mensagens claras', async () => {
  await assert.rejects(
    () => describeCut({ client: fake({ stop_reason: 'refusal', content: [] }), name: 'x', text: 't', seconds: 9 }),
    /recusou/i,
  );
  const Anthropic = require('@anthropic-ai/sdk');
  const err = new Anthropic.RateLimitError(
    429,
    { type: 'error', error: { type: 'x', message: 'm' } },
    'm',
    new Headers(),
  );
  await assert.rejects(
    () => describeCut({ client: fake(err), name: 'x', text: 't', seconds: 9 }),
    (e) => e.status === 429,
  );
});

// --- cortes automáticos pela IA, logo depois da transcrição ---
const { toAutoClips } = require('../lib/claude');

test('suggestCuts pede os cortes em ordem, do melhor para o mais fraco', async () => {
  const c = fake(answer([]));
  await suggestCuts({ client: c, name: 'x', lines, duration: 5400, count: 6 });
  assert.match(c.calls[0].messages[0].content, /6 cortes/);
  assert.match(c.calls[0].system + c.calls[0].messages[0].content, /do melhor para o/i);
});

test('toAutoClips monta os cortes automáticos com nota decrescente, etiqueta IA e o motivo na descrição', () => {
  const r = toAutoClips([
    { start: 60, end: 120, title: 'Primeiro', reason: 'Ideia completa.', score: 92 },
    { start: 300, end: 350, title: 'Segundo', reason: '', score: 71 },
  ]);
  assert.deepEqual(
    r.map((k) => [k.id, k.title, k.start, k.end, k.score, k.type, k.manual]),
    [
      ['a0', 'Primeiro', 60, 120, 92, 'IA', false],
      ['a1', 'Segundo', 300, 350, 71, 'IA', false],
    ],
  );
  assert.equal(r[0].description, 'Ideia completa.');
  assert.equal(r[1].description, 'Sugerido pela IA.');
  assert.deepEqual(r[0].tags, ['IA']);
  assert.ok(r.every((k) => k.fav === false && k.hid === false && k.render === null && k.downloaded === false));
});

test('toAutoClips: a nota nunca fica abaixo de 60 nem lista vazia quebra', () => {
  assert.deepEqual(toAutoClips([]), []);
  // sem nota da IA (resposta antiga), a ordem vira a nota, sem cair abaixo de 60
  const many = toAutoClips(
    Array.from({ length: 12 }, (_, i) => ({ start: i * 100, end: i * 100 + 40, title: 't' + i, reason: '' })),
  );
  assert.equal(many[0].score, 95);
  assert.equal(Math.min(...many.map((k) => k.score)), 60);
  // com prefixo, os ids não colidem com os cortes automáticos que já existem
  const extra = toAutoClips([{ start: 1, end: 40, title: 't', reason: '', score: 80 }], 'i');
  assert.match(extra[0].id, /^i[0-9a-f]{12}$/);
});

// --- nota dada pela IA e o que ela deve evitar ---
test('a IA dá uma nota de 0 a 100 a cada corte e eles voltam do mais forte para o mais fraco', async () => {
  const c = fake(
    answer([
      { start_seconds: 100, end_seconds: 160, title: 'Médio', reason: '', score: 64 },
      { start_seconds: 300, end_seconds: 360, title: 'Forte', reason: '', score: 93.6 },
      { start_seconds: 500, end_seconds: 560, title: 'Fora da escala', reason: '', score: 250 },
      { start_seconds: 700, end_seconds: 760, title: 'Sem nota', reason: '' },
    ]),
  );
  const r = await suggestCuts({ client: c, name: 'x', lines, duration: 5400 });
  assert.deepEqual(
    r.map((k) => [k.title, k.score]),
    [
      ['Fora da escala', 100],
      ['Forte', 94],
      ['Médio', 64],
      ['Sem nota', 0],
    ],
  );
  assert.ok(c.calls[0].output_config.format.schema.properties.cuts.items.required.includes('score'));
});

test('as instruções pedem pregação forte sobre a Palavra e proíbem oração, louvor e avisos', async () => {
  const c = fake(answer([]));
  await suggestCuts({ client: c, name: 'x', lines, duration: 5400 });
  const s = c.calls[0].system;
  assert.match(s, /oração|orando/i);
  assert.match(s, /final da pregação/i);
  assert.match(s, /Palavra de Deus/);
  assert.match(s, /reflex/i);
  assert.match(s, /louvor|música/i);
  assert.match(s, /avisos|anúncios/i);
});

/* ---------- ajustes de um corte ---------- */
const { altTitles, shortenCut } = require('../lib/claude');

test('outros títulos: três no máximo, sem repetir o atual nem duplicar', async () => {
  const r = await altTitles({
    ask: async () => ({
      titles: [
        'O amor de Deus',
        '"Deus amou o mundo"',
        'deus amou o mundo',
        'Você já recebeu esse amor?',
        'Quarto título',
      ],
    }),
    name: 'x',
    text: 'Porque Deus amou o mundo',
    current: 'O amor de Deus',
  });
  assert.deepEqual(r, ['Deus amou o mundo', 'Você já recebeu esse amor?', 'Quarto título']);
});

test('outros títulos: sem texto no trecho, nem chama a IA', async () => {
  let called = false;
  await assert.rejects(
    () =>
      altTitles({
        ask: async () => {
          called = true;
          return {};
        },
        name: 'x',
        text: '  ',
        current: 'a',
      }),
    (e) => e.status === 409,
  );
  assert.equal(called, false);
});

test('mais curto: o novo trecho fica dentro do corte e manda só as linhas dele', async () => {
  let sent = '';
  const r = await shortenCut({
    ask: async ({ user }) => {
      sent = user;
      return { start_seconds: 50, end_seconds: 90, reason: 'Fica a ideia central.' };
    },
    name: 'x',
    lines,
    start: 60,
    end: 120,
  });
  assert.deepEqual(r, { start: 60, end: 90, reason: 'Fica a ideia central.' }); // o início pedido (50) é puxado para dentro do corte
  assert.match(sent, /\[01:00\] Porque Deus amou/);
  assert.doesNotMatch(sent, /Bom dia, igreja|Amém/);
});

test('mais curto: resposta que não encurta de verdade vira erro e o corte fica como estava', async () => {
  await assert.rejects(
    () =>
      shortenCut({
        ask: async () => ({ start_seconds: 60, end_seconds: 119, reason: '' }),
        name: 'x',
        lines,
        start: 60,
        end: 120,
      }),
    (e) => e.status === 502 && /mais curta/.test(e.message),
  );
  await assert.rejects(
    () =>
      shortenCut({ ask: async () => ({}), name: 'x', lines: [{ start: 60, end: 64, text: 'a' }], start: 60, end: 70 }),
    (e) => e.status === 409,
  );
});

test('direção de arte: sem gancho no topo nem zoom automático, efeitos sóbrios e poucos, segunda cor opcional', async () => {
  const { designEdit } = require('../lib/claude');
  const words = [];
  const times = [];
  for (let i = 0; i < 40; i++) {
    words.push(i % 8 === 7 ? 'fim.' : 'palavra');
    times.push([i * 0.5, i * 0.5 + 0.4]);
  }
  const r = await designEdit({
    ask: async () => ({
      scene: 'x',
      subject_side: 'center',
      concept: 'cinema',
      caption: {
        style: 'Palavra por palavra/Dourado',
        accent: '#ffd23f',
        accent2: '#f2ebdd',
        position: 'bottom',
        size: 16,
        keywords: [],
      },
      impact: {},
      phrases: [],
      fx: [
        { type: 'glitch', from: 1, to: 2 },
        { type: 'push', from: 20, to: 25 },
        { type: 'bw', from: 34, to: 35 },
        { type: 'dim', from: 36, to: 37 },
      ],
      hook: { text: 'Deus não terminou com você.', accent: 'terminou', show: 'always' },
      look: 'cinema',
      note: '',
    }),
    name: 'teste',
    words,
    times,
    format: '9:16',
  });
  assert.deepEqual(
    r.fx.map((f) => f.type),
    ['push'],
  ); // só movimento de câmera: glitch, bw e dim (mudam a luz/cor) não são mais da IA
  assert.equal(r.hook, undefined); // a equipe não quer título fixo no topo
  assert.equal(r.punch, undefined); // nem os mini zooms automáticos
  assert.equal(r.caption.kc, '#ffd23f');
  assert.equal(r.caption.kc2, ''); // uma cor só nas palavras-chave (a segunda cor não alterna mais)
  assert.equal(r.caption.font, 'Poppins ExtraBold'); // fonte padrão da equipe
  assert.equal(r.caption.kf, 'Playfair Display Black');
  assert.equal(r.caption.size, 16); // 16 é o mínimo (legenda pequena some no celular)
});

test('direção de arte com liberdade total: legenda desenhada do zero, com segunda fonte e cores livres', async () => {
  const { designEdit } = require('../lib/claude');
  const words = 'Deus prefere um vaso quebrado e sincero'.split(' ');
  let schema = null;
  const r = await designEdit({
    ask: async (q) => {
      schema = q.schema;
      return {
        scene: 'x',
        subject_side: 'center',
        concept: 'editorial',
        caption: {
          font: 'Big Shoulders Black',
          keyword_font: 'Fraunces Black',
          keyword_italic: true,
          mode: 'words1',
          words: 1,
          upper: true,
          color: '#ffffff',
          accent: '#E8C07D',
          outline: '#000000',
          outline_width: 4,
          shadow: 3,
          box_color: '',
          box_opacity: 0.8,
          animation: 'bounce',
          position: 'bottom',
          size: 20,
          keywords: ['vaso', 'quebrado'],
        },
        impact: { accent_color: '#E8C07D' },
        phrases: [],
        fx: [],
        hook: { text: '', accent: '', show: 'start' },
        look: 'none',
        note: '',
      };
    },
    name: 't',
    words,
    times: words.map((_, i) => [i * 0.5, i * 0.5 + 0.4]),
    format: '9:16',
    free: true,
  });
  assert.ok(schema.properties.caption.properties.keyword_font, 'pede a segunda fonte');
  assert.equal(r.caption.free, true);
  assert.equal(r.caption.font, 'Big Shoulders Black');
  assert.equal(r.caption.kf, 'Fraunces Black');
  assert.equal(r.caption.kc, '#e8c07d'); // cor livre
  assert.equal(r.impact.accent, '#e8c07d');
});

test('direção de arte: disposição de cada frase (empilhado é o padrão) e no máximo 1 blackout, curto e fora do começo', async () => {
  const { designEdit } = require('../lib/claude');
  const words = [];
  const times = [];
  for (let i = 0; i < 80; i++) {
    words.push('palavra');
    times.push([i * 0.5, i * 0.5 + 0.4]);
  }
  let schema = null;
  const ph = (from, to, stack) => ({ from, to, big: [to], card: false, card_color: 'preto', stack });
  const r = await designEdit({
    ask: async (q) => {
      schema = q.schema;
      return {
        scene: 'x',
        subject_side: 'center',
        concept: 'cinema',
        caption: { style: 'Palavra por palavra/Dourado', accent: '#ffd23f', accent2: '', position: 'bottom', size: 18, keywords: [] },
        impact: {},
        phrases: [
          ph(0, 3, 'blackout'), // nos 3 primeiros segundos: vira editorial
          ph(14, 16, 'blackout'), // o primeiro blackout válido
          ph(26, 29, 'bloco'),
          ph(40, 45, 'bloco'), // 6 palavras: bloco só até 4 → editorial
          ph(56, 58, 'blackout'), // segundo blackout: vira editorial
          ph(70, 74, 'faixa'),
        ],
        fx: [],
        look: 'cinematico',
        note: '',
      };
    },
    name: 't',
    words,
    times,
    format: '9:16',
  });
  assert.deepEqual(schema.properties.phrases.items.properties.stack.enum, ['empilhado', 'bloco', 'blackout']);
  assert.deepEqual(
    r.phrases.map((p) => p.stack),
    ['empilhado', 'blackout', 'bloco', 'empilhado', 'empilhado'],
  ); // a 6ª frase passa do limite de 5 frases
});

test('direção de arte: versículo na legenda — só maiúscula, pontuação e aspas (a mesma palavra, mantém o tempo)', async () => {
  const { designEdit } = require('../lib/claude');
  const words = 'como diz mateus capítulo 2 verso 3 eis que vieram magos do oriente'.split(' ');
  const r = await designEdit({
    ask: async () => ({
      scene: 'x',
      subject_side: 'center',
      concept: 'x',
      caption: { style: 'Palavra por palavra/Dourado', accent: '#ffd23f', accent2: '', position: 'bottom', size: 18, keywords: [] },
      impact: {},
      phrases: [],
      fx: [],
      look: 'cinematico',
      note: '',
      text_fixes: [
        { i: 2, t: 'Mateus' },
        { i: 4, t: '2,' },
        { i: 7, t: '“Eis' },
        { i: 12, t: 'oriente.”' },
        { i: 9, t: 'chegaram' }, // outra palavra: recusada
        { i: 10, t: 'magos do' }, // juntar palavras: recusada
        { i: 99, t: 'x' },
      ],
    }),
    name: 't',
    words,
    times: words.map((_, i) => [i * 0.5, i * 0.5 + 0.4]),
    format: '9:16',
  });
  assert.deepEqual(r.textFixes, [
    { i: 2, t: 'Mateus' },
    { i: 4, t: '2,' },
    { i: 7, t: '“Eis' },
    { i: 12, t: 'oriente.”' },
  ]);
  assert.equal(r.layout, 'full'); // tela cheia por padrão
});

test('direção de arte: linhas por padrão, no máximo 1 bloco e as frases de impacto nas fontes da legenda', async () => {
  const { designEdit } = require('../lib/claude');
  const CSL = require('../public/caption-styles.js');
  const words = [];
  const times = [];
  for (let i = 0; i < 60; i++) {
    words.push('palavra');
    times.push([i * 0.5, i * 0.5 + 0.4]);
  }
  const ph = (from, to, stack) => ({ from, to, big: [to], card: false, card_color: 'preto', stack });
  const r = await designEdit({
    ask: async () => ({
      scene: 'x',
      subject_side: 'center',
      concept: 'x',
      caption: { style: 'Palavra por palavra/Editorial', accent: '#ffd23f', accent2: '', position: 'bottom', size: 18, keywords: [] },
      impact: { big_font: 'Bodoni Moda Black', small_font: 'Cinzel ExtraBold', accent_color: '#ffd23f' },
      phrases: [ph(10, 12, 'editorial'), ph(24, 26, 'bloco'), ph(40, 42, 'faixa')],
      fx: [],
      look: 'cinematico',
      note: '',
      text_fixes: [],
    }),
    name: 't',
    words,
    times,
    format: '9:16',
  });
  assert.deepEqual(
    r.phrases.map((p) => p.stack),
    ['empilhado', 'bloco', 'empilhado'], // editorial e faixa são só para a equipe; no máximo 1 bloco
  );
  const cs = CSL.resolve(r.caption); // a legenda com as fontes padrão da equipe
  assert.equal(cs.font, 'Poppins ExtraBold');
  assert.equal(r.impact.small.font, 'Poppins ExtraBold');
  assert.equal(r.impact.big.font, 'Playfair Display Black');
  const fams = new Set([cs.font, cs.kf, r.impact.big.font, r.impact.small.font].filter(Boolean));
  assert.ok(fams.size <= 2, [...fams].join(', '));
});

test('direção de arte: "manter a legenda atual" — ao refazer, o estilo e as cores da legenda aprovada ficam', async () => {
  const { designEdit } = require('../lib/claude');
  const words = 'Deus prefere um vaso quebrado e sincero a uma porcelana inteira'.split(' ');
  let sys = '';
  const r = await designEdit({
    ask: async (q) => {
      sys = JSON.stringify(q.system);
      return {
        scene: 'x',
        subject_side: 'center',
        concept: 'x',
        caption: { style: 'Palavra por palavra/Neon', accent: '#ffd23f', accent2: '', position: 'bottom', size: 20, keywords: [] },
        impact: {},
        phrases: [],
        fx: [],
        look: 'cinematico',
        note: '',
        text_fixes: [],
      };
    },
    name: 't',
    words,
    times: words.map((_, i) => [i * 0.5, i * 0.5 + 0.4]),
    format: '9:16',
    keep: { style: 'Palavra por palavra/Dourado', kc: '#E8C07D', kc2: '', pos: 'middle', size: 17 },
  });
  assert.equal(r.caption.style, 'Palavra por palavra/Dourado');
  assert.equal(r.caption.kc, '#e8c07d');
  assert.equal(r.caption.pos, 'middle');
  assert.equal(r.caption.size, 17);
  assert.match(sys, /LEGENDA JÁ APROVADA/);
});
