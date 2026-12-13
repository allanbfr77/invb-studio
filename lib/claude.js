// Recursos de IA com o Claude (SDK oficial da Anthropic). Só ficam ativos em quem tem ANTHROPIC_API_KEY
// na configuração pessoal; sem a chave, o app não mostra nada disso e nem carrega o SDK.
const { stamp } = require('./cutlist');

const MODEL = 'claude-opus-5-5';
let sdk; // carregado sob demanda: o app funciona sem o pacote instalado, só não oferece IA
const loadSdk = () => {
  if (sdk === undefined) {
    try {
      sdk = require('@anthropic-ai/sdk');
    } catch {
      sdk = null;
    }
  }
  return sdk;
};

/** A IA pode ser oferecida neste computador? Precisa da chave e do SDK instalado (npm install). */
const aiAvailable = (apiKey) => !!apiKey && !!loadSdk();

const fail = (status, message) => Object.assign(new Error(message), { status });

/**
 * Uma pergunta ao Claude com resposta em JSON no formato de `schema`. Devolve o objeto já lido.
 * `client` existe para os testes; no uso normal o cliente é criado com `apiKey`.
 */
async function ask({ apiKey, client, system, user, schema, feature, images, effort }) {
  const Anthropic = loadSdk();
  const c = client || (Anthropic ? new Anthropic({ apiKey }) : null);
  if (!c)
    throw fail(501, 'O SDK do Claude não está instalado neste computador. Rode "npm install" na pasta do projeto.');
  let res;
  try {
    res = await c.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      // Se o modelo recusar o pedido, a própria API tenta de novo em outro modelo.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      thinking: { type: 'adaptive' },
      output_config: { effort: effort || 'medium', format: { type: 'json_schema', schema } },
      system,
      // quadros do vídeo (direção de arte): as imagens vão antes do texto
      messages: [
        {
          role: 'user',
          content:
            images && images.length
              ? [
                  ...images.map((data) => ({
                    type: 'image',
                    source: { type: 'base64', media_type: 'image/jpeg', data },
                  })),
                  { type: 'text', text: user },
                ]
              : user,
        },
      ],
    });
  } catch (e) {
    if (Anthropic && e instanceof Anthropic.AuthenticationError)
      throw fail(401, 'A chave da API do Claude foi recusada. Confira ANTHROPIC_API_KEY na sua configuração pessoal.');
    if (Anthropic && e instanceof Anthropic.PermissionDeniedError)
      throw fail(403, 'A chave da API do Claude não tem permissão para este modelo.');
    if (Anthropic && e instanceof Anthropic.RateLimitError)
      throw fail(429, 'O limite de uso da API do Claude foi atingido. Espere um pouco e tente de novo.');
    if (Anthropic && e instanceof Anthropic.APIConnectionError) throw fail(502, 'Sem conexão com a API do Claude.');
    if (Anthropic && e instanceof Anthropic.APIError)
      throw fail(
        502,
        `A API do Claude devolveu um erro (${e.status || 'sem código'}): a requisição foi recusada ou é inválida. ${String(e.message || '').slice(0, 200)}`,
      );
    throw e;
  }
  // gasto desta chamada (aba Gastos)
  if (res.usage)
    await require('./usage').add({
      api: 'claude',
      model: res.model || MODEL,
      feature,
      inTok: res.usage.input_tokens,
      outTok: res.usage.output_tokens,
      cacheRead: res.usage.cache_read_input_tokens,
      cacheWrite: res.usage.cache_creation_input_tokens,
    });
  if (res.stop_reason === 'refusal') throw fail(502, 'O Claude recusou analisar este conteúdo.');
  if (res.stop_reason === 'max_tokens') throw fail(502, 'A resposta do Claude veio incompleta. Tente de novo.');
  const text = (res.content || [])
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('');
  try {
    return JSON.parse(text);
  } catch {
    throw fail(502, 'O Claude respondeu em um formato inesperado. Tente de novo.');
  }
}

/* ---------- Sugestão de cortes ---------- */
const CUTS_SCHEMA = {
  type: 'object',
  properties: {
    cuts: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          start_seconds: { type: 'number', description: 'Início do corte, em segundos desde o começo do vídeo.' },
          end_seconds: { type: 'number', description: 'Fim do corte, em segundos desde o começo do vídeo.' },
          title: { type: 'string', description: 'Título curto do corte, em português.' },
          reason: { type: 'string', description: 'Uma frase dizendo por que este trecho funciona sozinho.' },
          score: {
            type: 'integer',
            description:
              'Nota de 0 a 100 para a força do trecho como pregação: 90 ou mais só para os momentos mais marcantes.',
          },
        },
        required: ['start_seconds', 'end_seconds', 'title', 'reason', 'score'],
        additionalProperties: false,
      },
    },
  },
  required: ['cuts'],
  additionalProperties: false,
};

const CUTS_SYSTEM = [
  'Você ajuda a equipe de mídia de uma igreja a escolher trechos de uma pregação para publicar como vídeos curtos.',
  'O que se procura são os momentos fortes da pregação: o pregador ensinando, exortando ou refletindo sobre a Palavra de Deus, com convicção, de um jeito que toca quem ouve.',
  'Um bom corte funciona sozinho para quem não viu o resto: tem começo claro, uma ideia completa e um fim que fecha o pensamento.',
  'Prefira uma verdade bíblica explicada com clareza, uma reflexão que confronta ou consola, uma aplicação prática direta, ou uma ilustração completa que leva a uma lição.',
  'Nunca escolha momentos de oração: nem o pregador orando, nem convidando a igreja a orar, nem a oração de encerramento, que costuma ficar no final da pregação. Se um trecho bom termina em oração, encerre o corte antes de a oração começar.',
  'Também não escolha louvor ou música, a abertura, avisos e anúncios, ofertas, saudações, apresentações, leituras longas sem comentário, nem trechos que dependem do que veio antes.',
  'Dê a cada corte uma nota de 0 a 100 pela força como pregação: 90 ou mais só para os momentos realmente marcantes, 75 a 89 para trechos bons, abaixo de 75 para os aproveitáveis mas comuns. Seja exigente e use a escala inteira; não dê a mesma nota a todos.',
  'Se a pregação não tiver trechos fortes o bastante, devolva menos cortes do que o pedido em vez de completar com trechos fracos.',
  'Comece cada corte no início de uma frase e termine no fim de uma frase, usando os tempos da transcrição.',
  'Regras dos editores profissionais de cortes (docs/estudo):',
  '- UMA ideia por corte. Se o trecho tem dois pensamentos, são dois cortes.',
  '- Comece pela frase mais forte, sem preâmbulo ("então, igreja", "abram a Bíblia em…", saudação, contexto): os',
  '  primeiros 3 segundos decidem se a pessoa fica. A primeira frase lida sozinha não pode soar como meio de conversa.',
  '- Termine na recompensa (a conclusão, a aplicação, a frase que fecha), sem "amém, Deus abençoe" depois.',
  '- Duração: 30 a 60 segundos é o padrão; histórias e testemunhos podem ir até 90. Nunca mais que 90.',
  '- Teste dos 60 segundos: funciona sem contexto? tem um só ponto? um estranho compartilharia? funciona no mudo (pela',
  '  legenda)? Se algum for "não", procure outro ponto de entrada ou descarte.',
  '- Os que mais performam: frase de contraste ou virada, revelação bíblica explicada, história curta com começo-meio-fim,',
  '  definição citável, pergunta que nomeia um sentimento ("por que Deus parece longe quando mais preciso?"), confissão.',
  '- Fidelidade: o corte precisa representar o argumento do sermão. Nada de frase isolada que, fora do contexto, soe',
  '  herética, agressiva ou zombeteira ("corte gotcha"). Pergunte: o pregador aprovaria este corte?',
  'Os tempos da transcrição aparecem como [minutos:segundos] ou [horas:minutos:segundos]; responda sempre em segundos desde o início do vídeo.',
].join('\n');

/** Sugestões de cortes para uma pregação: [{ start, end, title, reason }], já conferidas contra a duração do vídeo. */
async function suggestCuts({ apiKey, client, ask: askWith, name, lines, duration, count = 4 }) {
  if (!lines || !lines.length) throw fail(409, 'Não há transcrição para analisar.');
  const n = Math.max(1, Math.min(8, Math.round(+count) || 4));
  const user = [
    `Pregação: "${name}"`,
    `Sugira até ${n} cortes, cada um com 30 a 60 segundos (histórias até 90). Liste do melhor para o mais fraco.`,
    '',
    'Transcrição com o tempo de cada trecho:',
    ...lines.map((l) => `[${stamp(l.start)}] ${l.text}`),
  ].join('\n');
  // `askWith` deixa outra IA responder a mesma pergunta (ver lib/ai.js); sem ele, quem responde é o Claude.
  const parsed = await (askWith
    ? askWith({ system: CUTS_SYSTEM, user, schema: CUTS_SCHEMA, feature: 'cortes' })
    : ask({ apiKey, client, system: CUTS_SYSTEM, user, schema: CUTS_SCHEMA, feature: 'cortes' }));

  const dur = +duration > 0 ? +duration : 0,
    out = [];
  for (const k of (parsed && parsed.cuts) || []) {
    const start = +k.start_seconds;
    let end = +k.end_seconds;
    if (!(start >= 0) || !(end > start) || (dur && start >= dur)) continue;
    if (dur && end > dur) end = dur;
    if (end - start < 3) continue;
    out.push({
      start: +start.toFixed(2),
      end: +end.toFixed(2),
      title: (String(k.title || '').trim() || `Corte ${out.length + 1}`).slice(0, 120),
      reason: String(k.reason || '')
        .trim()
        .slice(0, 300),
      score: Math.max(0, Math.min(100, Math.round(+k.score) || 0)),
    });
  }
  return out.sort((a, b) => b.score - a.score); // do mais forte para o mais fraco
}

/**
 * Converte as sugestões em cortes automáticos (os da aba "Automáticos"), no formato de clips.json.
 * A nota é a que a IA deu a cada trecho (0 a 100).
 */
function toAutoClips(cuts, idPrefix) {
  const rid = () => require('crypto').randomBytes(6).toString('hex');
  return (cuts || []).map((k, i) => ({
    // 'a0', 'a1'... para os cortes criados junto com a transcrição; com prefixo, ids únicos para sugestões pedidas depois
    id: idPrefix ? idPrefix + rid() : 'a' + i,
    title: k.title,
    description: k.reason || 'Sugerido pela IA.',
    tags: ['IA'],
    score: k.score > 0 ? k.score : Math.max(60, 95 - i * 5),
    type: 'IA',
    start: k.start,
    end: k.end,
    emotion: null,
    fav: false,
    hid: false,
    manual: false,
    downloaded: false,
    render: null,
  }));
}

/* ---------- Título, descrição e hashtags de um corte ---------- */
const POST_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'Título do vídeo, até 70 caracteres, sem aspas e sem hashtags.' },
    description: {
      type: 'string',
      description:
        'Legenda do post (Instagram), sem hashtags e SEM o convite para o culto (o app põe o convite sozinho), em 3 blocos curtos separados por uma linha em branco: a pergunta ou verdade central com 1 emoji; o que Deus quer / a mensagem do pregador com 🙌 (com a referência do versículo entre parênteses se ele foi citado); "Compartilhe com alguém que precisa..." com 🤍.',
    },
    hashtags: {
      type: 'array',
      items: { type: 'string' },
      description:
        'Exatamente 5 hashtags em português, em minúsculas e com acentos (ex.: #palavradedeus, #fé, #vitória), cada uma com #, sem espaços: 2 das mais buscadas do conteúdo cristão no Brasil que combinem com o trecho, e 3 do tema específico do trecho.',
    },
    youtube: {
      type: 'object',
      description: 'Texto próprio do YouTube Shorts, diferente do Instagram: o YouTube é uma busca, então tudo gira em torno das palavras que as pessoas digitam.',
      properties: {
        title: {
          type: 'string',
          description:
            'Título do Short, até 70 caracteres: começa com a palavra-chave que as pessoas buscam (ex.: "Ansiedade: ...", "Como perdoar ..."), desperta curiosidade, sem hashtags, sem emojis, sem caixa alta.',
        },
        description: {
          type: 'string',
          description:
            'Descrição do YouTube, sem hashtags: 1ª frase com a palavra-chave e o resumo do que o pregador ensina (é o que aparece na busca); depois 1 ou 2 frases curtas sobre a mensagem; por fim um convite para se inscrever no canal e assistir a pregação completa.',
        },
        tags: {
          type: 'array',
          items: { type: 'string' },
          description:
            'De 10 a 15 tags do campo de tags do YouTube, sem #, em minúsculas e com acentos: as buscas exatas que alguém faria para achar este vídeo (o tema, variações dele, "pregação sobre ...", "mensagem de fé", "palavra de deus para hoje", o versículo se ele foi citado).',
        },
        hashtags: {
          type: 'array',
          items: { type: 'string' },
          description: 'Exatamente 3 hashtags para o fim da descrição: #shorts e mais 2 do tema, sem acentos e em minúsculas.',
        },
      },
      required: ['title', 'description', 'tags', 'hashtags'],
      additionalProperties: false,
    },
  },
  required: ['title', 'description', 'hashtags', 'youtube'],
  additionalProperties: false,
};

const POST_SYSTEM = [
  'Você escreve o texto de publicação de vídeos curtos de pregações de uma igreja, para Instagram, YouTube Shorts e TikTok.',
  'Escreva em português do Brasil, fiel ao que foi dito no trecho. Não invente versículos, números nem promessas que o pregador não fez.',
  'O título chama a atenção sem sensacionalismo e sem caixa alta, e traz a palavra-chave do tema (ansiedade, perdão,',
  'casamento...): é ela que alimenta a busca das plataformas. Não use emojis no título.',
  'Legenda: tom devocional, simples e caloroso, frases curtas e claras, português correto (sem gíria, sem "tá"/"pra").',
  'Fala com quem assiste ("você", "nossa vida"). É o modelo que a equipe aprovou.',
  'NÃO escreva o convite para o culto: o app coloca sozinho, no começo, a linha "Esse vídeo falou com você? Te esperamos',
  'no culto de [dia], às [horário]! 🙏", e a equipe completa o dia e o horário.',
  'A legenda que você escreve tem 3 blocos, separados por uma linha em branco:',
  '1) A pergunta ou a verdade central do trecho, em 1 ou 2 frases, com 1 emoji no fim (ex.: 🤔);',
  '2) A mensagem do pregador: o que Deus quer de nós e como viver isso, em 1 ou 2 frases, com 🙌. Se o pregador citou um',
  '   versículo, ponha a referência entre parênteses, ex.: (Romanos 12:1). Nunca invente referência;',
  '3) A chamada: "Compartilhe com alguém que precisa..." (o motivo ligado ao tema), com 🤍 no fim.',
  'Exemplos aprovados pela equipe (o conteúdo de cada corte vem do trecho dele, nunca copie estes):',
  '"De que adianta cantar bonito no templo, ofertar e jejuar, se em casa, no trabalho e no coração a vida não reflete Deus? 🤔',
  '',
  'Deus não quer rituais como moeda de troca. Ele quer a nossa vida inteira como sacrifício vivo, santo e agradável a Ele. (Romanos 12:1) 🙌',
  '',
  'Compartilhe com alguém que precisa ouvir isso hoje. 🤍"',
  '"Todos nós passamos por lutas, mas Deus não te fez para uma vida de derrota. 🙌 Quando aprendemos a servir ao Pai,',
  'ouvir a Sua voz e ter intimidade com Ele, todo mal se torna apenas uma fase.',
  '',
  'Compartilhe com alguém que precisa lembrar que nasceu para vencer. 🤍"',
  'Hashtags: exatamente 5 (o limite do Instagram), em minúsculas e com acentos, ex.: #palavradedeus #fé #vitória',
  '#intimidadecomdeus #vozdedeus. 2 das mais buscadas e consolidadas do conteúdo cristão no Brasil (ex.: #palavradedeus,',
  '#fé, #jesus, #deus, #adoração, #oração, #evangelho) e 3 do assunto do trecho. Escreva cada palavra certinho. Nada fora do',
  'tema, nada de #reels, #explore, #fyp ou #viral (não aumentam o alcance e tiram o foco).',
  '',
  'YouTube Shorts: escreva um texto separado (campo youtube), pensado para a busca. No YouTube as pessoas encontram',
  'vídeos pelo que digitam ("pregação sobre ansiedade", "como vencer o medo", "palavra de deus para hoje"), então o',
  'título, a 1ª frase da descrição e as tags usam essas palavras de forma natural, sem repetir à força. O título do',
  'YouTube pode ser diferente do título do corte. As tags são buscas reais e específicas do tema do trecho; nada de',
  'tags soltas sem relação, nada de nome de outros pregadores ou igrejas. As hashtags do YouTube vão sem acento.',
].join('\n');

/** Texto de publicação de um corte: { title, description, hashtags }. */
async function describeCut({ apiKey, client, ask: askWith, name, text, seconds }) {
  const body = String(text || '').trim();
  if (!body) throw fail(409, 'Este corte não tem texto na transcrição para a IA usar.');
  const user = [
    `Pregação: "${name}"`,
    `Duração do corte: ${Math.round(+seconds || 0)} segundos.`,
    '',
    'Transcrição do trecho:',
    body,
  ].join('\n');
  const p =
    (await (askWith
      ? askWith({ system: POST_SYSTEM, user, schema: POST_SCHEMA, feature: 'texto' })
      : ask({ apiKey, client, system: POST_SYSTEM, user, schema: POST_SCHEMA, feature: 'texto' }))) || {};
  const seen = new Set(),
    hashtags = [];
  for (const h of Array.isArray(p.hashtags) ? p.hashtags : []) {
    const word = String(h || '').replace(/[^\p{L}\p{N}_]/gu, ''), // confira a grafia antes de publicar
      key = word.toLowerCase();
    // genéricas não ajudam (nem #reels/#explore, diz a Meta); o Instagram aceita no máximo 5
    if (!word || seen.has(key) || /^(reels?|explore|explorar|fyp|foryou|parati|viral|trending)$/.test(key)) continue;
    seen.add(key);
    hashtags.push('#' + word.toLowerCase());
    if (hashtags.length === 5) break; // o Instagram aceita no máximo 5
  }
  return {
    title: String(p.title || '')
      .trim()
      .slice(0, 120),
    description: withInvite(p.description),
    hashtags,
    youtube: youtubePost(p.youtube),
  };
}

/** Convite que abre toda legenda do Instagram; a equipe troca [dia] e [horário] pelo culto certo. */
const INVITE = 'Esse vídeo falou com você? Te esperamos no culto de [dia], às [horário]! 🙏';
function withInvite(desc) {
  // se a IA escreveu um convite mesmo assim, ele sai: fica só o do app, sempre igual
  const body = String(desc || '')
    .trim()
    .replace(/^esse vídeo falou com você\?[^\n]*\n*/i, '')
    .trim();
  return (body ? INVITE + '\n\n' + body : INVITE).slice(0, 2000);
}

/** Texto do YouTube já limpo: título até 100, tags sem # e somando até 500 caracteres (o limite do YouTube), 3 hashtags. */
function youtubePost(y) {
  y = y && typeof y === 'object' ? y : {};
  const seen = new Set(),
    tags = [];
  let total = 0;
  for (const raw of Array.isArray(y.tags) ? y.tags : String(y.tags || '').split(',')) {
    const tag = String(raw || '')
      .replace(/^#+/, '')
      .replace(/[<>,]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 100);
    const key = tag.toLowerCase();
    if (!tag || seen.has(key) || total + tag.length + (tags.length ? 1 : 0) > 500) continue;
    seen.add(key);
    tags.push(tag);
    total += tag.length + (tags.length > 1 ? 1 : 0);
  }
  const hs = new Set(),
    hashtags = [];
  for (const h of Array.isArray(y.hashtags) ? y.hashtags : String(y.hashtags || '').split(/\s+/)) {
    const word = String(h || '').replace(/[^\p{L}\p{N}_]/gu, ''),
      key = word.toLowerCase();
    if (!word || hs.has(key)) continue;
    hs.add(key);
    hashtags.push('#' + word);
    if (hashtags.length === 3) break; // o YouTube mostra só as 3 primeiras acima do título
  }
  return {
    title: String(y.title || '')
      .trim()
      .slice(0, 100),
    description: String(y.description || '')
      .trim()
      .slice(0, 4500),
    tags,
    hashtags,
  };
}

/* ---------- Ajustes de um corte já escolhido ---------- */
const TITLES_SCHEMA = {
  type: 'object',
  properties: {
    titles: {
      type: 'array',
      items: { type: 'string' },
      description:
        'Três títulos diferentes entre si, cada um com até 70 caracteres, sem aspas, sem hashtags e sem emojis.',
    },
  },
  required: ['titles'],
  additionalProperties: false,
};
const TITLES_SYSTEM = [
  'Você escreve títulos para vídeos curtos de pregações de uma igreja.',
  'Escreva em português do Brasil, fiel ao que foi dito no trecho, sem sensacionalismo, sem caixa alta e sem inventar nada que o pregador não disse.',
  'Devolva três títulos com abordagens diferentes: um que afirma a ideia central, um em forma de pergunta ou convite, e um que usa a frase mais marcante do trecho.',
].join('\n');

/** Três outros títulos para um corte, diferentes do atual. */
async function altTitles({ apiKey, client, ask: askWith, name, text, current }) {
  const body = String(text || '').trim();
  if (!body) throw fail(409, 'Este corte não tem texto na transcrição para a IA usar.');
  const user = [
    `Pregação: "${name}"`,
    `Título atual (não repita): "${String(current || '').slice(0, 120)}"`,
    '',
    'Transcrição do trecho:',
    body,
  ].join('\n');
  const p =
    (await (askWith
      ? askWith({ system: TITLES_SYSTEM, user, schema: TITLES_SCHEMA, feature: 'titulos' })
      : ask({ apiKey, client, system: TITLES_SYSTEM, user, schema: TITLES_SCHEMA, feature: 'titulos' }))) || {};
  const cur = String(current || '')
      .trim()
      .toLowerCase(),
    seen = new Set(),
    out = [];
  for (const t of Array.isArray(p.titles) ? p.titles : []) {
    const s = String(t || '')
        .trim()
        .replace(/^["“”']+|["“”']+$/g, '')
        .slice(0, 120),
      k = s.toLowerCase();
    if (!s || k === cur || seen.has(k)) continue;
    seen.add(k);
    out.push(s);
    if (out.length === 3) break;
  }
  if (!out.length) throw fail(502, 'A IA não devolveu títulos novos. Tente de novo.');
  return out;
}

const SHORT_SCHEMA = {
  type: 'object',
  properties: {
    start_seconds: { type: 'number', description: 'Novo início, em segundos desde o começo do vídeo.' },
    end_seconds: { type: 'number', description: 'Novo fim, em segundos desde o começo do vídeo.' },
    reason: { type: 'string', description: 'Uma frase dizendo o que ficou e por que continua funcionando sozinho.' },
  },
  required: ['start_seconds', 'end_seconds', 'reason'],
  additionalProperties: false,
};
const SHORT_SYSTEM = [
  'Você ajuda a equipe de mídia de uma igreja a encurtar um corte de pregação.',
  'Dentro do trecho dado, escolha a parte contínua mais forte, que funcione sozinha: começo claro, ideia completa e fim que fecha o pensamento.',
  'O novo corte precisa ficar inteiro dentro do trecho original, começar no início de uma frase e terminar no fim de uma frase, usando os tempos da transcrição.',
  'Não escolha momentos de oração. Não remova partes do meio: só aproxime o começo, o fim ou os dois.',
  'Os tempos aparecem como [minutos:segundos] ou [horas:minutos:segundos]; responda em segundos desde o início do vídeo.',
].join('\n');

/** Versão mais curta de um corte: { start, end, reason }, sempre dentro do corte original. */
async function shortenCut({ apiKey, client, ask: askWith, name, lines, start, end }) {
  const inside = (lines || []).filter((l) => l.end > start && l.start < end);
  if (!inside.length) throw fail(409, 'Este corte não tem texto na transcrição para a IA usar.');
  const d = end - start,
    target = Math.max(15, Math.round(d * 0.6));
  if (d < 20) throw fail(409, 'Este corte já é curto demais para encurtar.');
  const user = [
    `Pregação: "${name}"`,
    `O corte atual vai de ${stamp(start)} a ${stamp(end)} (${Math.round(d)} segundos). Encurte para cerca de ${target} segundos.`,
    '',
    'Transcrição do trecho, com o tempo de cada linha:',
    ...inside.map((l) => `[${stamp(l.start)}] ${l.text}`),
  ].join('\n');
  const p =
    (await (askWith
      ? askWith({ system: SHORT_SYSTEM, user, schema: SHORT_SCHEMA, feature: 'encurtar' })
      : ask({ apiKey, client, system: SHORT_SYSTEM, user, schema: SHORT_SCHEMA, feature: 'encurtar' }))) || {};
  const s = Math.max(start, +p.start_seconds),
    e = Math.min(end, +p.end_seconds);
  if (!(e - s >= 8) || !(d - (e - s) >= 3))
    throw fail(502, 'A IA não encontrou uma versão mais curta que funcione sozinha. O corte ficou como estava.');
  return {
    start: +s.toFixed(2),
    end: +e.toFixed(2),
    reason: String(p.reason || '')
      .trim()
      .slice(0, 300),
  };
}

/* ----- Edição de impacto: o Claude escolhe frases de impacto, cartelas, efeitos e a cor, lendo a fala do corte ----- */
const IMPACT_STYLES = [
  'vermelho',
  'classico',
  'amarelo',
  'bebas',
  'tarja',
  'revista',
  'cinema',
  'manuscrito',
  'pincel',
  'moderno',
  'caderno',
];
const IMPACT_SCHEMA = {
  type: 'object',
  properties: {
    phrases: {
      type: 'array',
      description: 'Frases de impacto, em ordem, sem sobrepor. Cada uma de 2 a 7 palavras seguidas.',
      items: {
        type: 'object',
        properties: {
          from: { type: 'integer', description: 'Número da primeira palavra da frase.' },
          to: { type: 'integer', description: 'Número da última palavra da frase (inclusive).' },
          style: { type: 'string', enum: IMPACT_STYLES },
          side: { type: 'string', enum: ['esq', 'centro', 'dir'] },
          anim: { type: 'string', enum: ['pop', 'blur', 'zoom', 'slide', 'fade'] },
          card: { type: 'boolean', description: 'true = a frase aparece numa cartela, tela cheia sem o pregador.' },
          cardColor: { type: 'string', enum: ['#000000', '#ffffff', '#c0262d', '#f0b93a'] },
        },
        required: ['from', 'to', 'style', 'side', 'anim', 'card', 'cardColor'],
        additionalProperties: false,
      },
    },
    fx: {
      type: 'array',
      description: 'Efeitos num trecho, marcados pelas palavras onde acontecem.',
      items: {
        type: 'object',
        properties: {
          type: {
            type: 'string',
            enum: [
              'bw',
              'zoom',
              'push',
              'pull',
              'pulse',
              'shake',
              'handheld',
              'flash',
              'blur',
              'glitch',
              'dim',
              'echo',
              'redpop',
              'glow',
              'warm',
              'reveal',
              'oldfilm',
              'vhs',
            ],
          },
          from: { type: 'integer' },
          to: { type: 'integer' },
        },
        required: ['type', 'from', 'to'],
        additionalProperties: false,
      },
    },
    look: {
      type: 'string',
      enum: ['none', 'quente', 'filme', 'frio', 'drama', 'vivo', 'cinema', 'dourado', 'noite', 'suave', 'retro'],
    },
    note: { type: 'string', description: 'Uma ou duas frases para a equipe: a ideia da edição.' },
  },
  required: ['phrases', 'fx', 'look', 'note'],
  additionalProperties: false,
};
const IMPACT_SYSTEM = [
  'Você edita cortes curtos de pregação (Reels, Shorts) para a equipe de mídia de uma igreja, no estilo "impacto":',
  'as palavras mais fortes entram grandes na tela, uma por vez, no tempo da fala, com cartelas e efeitos nos picos.',
  'Recebe a fala do corte com cada palavra numerada e o tempo dela em segundos. Responda pelos números das palavras.',
  'Regras:',
  '- Frases de impacto: escolha as frases curtas mais marcantes (2 a 7 palavras seguidas), as que resumem a mensagem.',
  '  Mais ou menos uma a cada 5 a 8 segundos, sem sobrepor e sem cobrir o corte inteiro. Não pegue meia ideia.',
  '- O primeiro impacto deve vir nos 2 primeiros segundos, como gancho.',
  '- Cartela (card=true) esconde o pregador: no máximo 1 ou 2 no corte, só nos momentos mais fortes e curtos.',
  '- Efeitos: "bw" (preto e branco) num pico emocional; "zoom" (aproxima de uma vez) numa ênfase; "push" (zoom lento)',
  '  numa frase que vai crescendo; "shake" (tremida) só num grito ou batida; "flash" numa virada; "blur" (desfoque) ao',
  '  falar de confusão ou de algo que some; "glitch" ao falar de erro, engano, mentira; "dim" (escurecer) ao falar de',
  '  trevas, pecado, peso; "echo" (rastro) ao falar de passado, memória, repetição; "pull" (zoom para fora) ao abrir',
  '  uma ideia ou terminar; "pulse" numa sequência de frases fortes, como batidas; "handheld" (câmera na mão) num',
  '  trecho íntimo; "redpop" (só o vermelho colorido) ao falar de sangue, cruz, sacrifício; "glow" (brilho) ao falar de',
  '  luz, glória, céu; "warm" (luz quente) em esperança, amor, graça; "reveal" (surge do preto) para abrir o corte;',
  '  "oldfilm" (filme antigo) ao contar uma história bíblica ou do passado; "vhs" ao lembrar a infância, os anos 90.',
  '  Não use mosaico/pixelado: no rosto do pregador parece defeito do vídeo.',
  '  Use pouco (de 3 a 6 no corte), sem dois efeitos no mesmo trecho: o efeito que aparece toda hora perde a força.',
  '- Formato vertical (9:16): textos ao centro ou levemente de lado. Horizontal (16:9): textos de um lado (esquerda ou',
  '  direita), deixando o pregador livre. Quadrado: centro.',
  '- Varie estilo, lado e entrada para não ficar repetitivo, mas mantenha uma linha visual coerente.',
  '- Look: a cor do vídeo inteiro. "cinema" (azul nas sombras, laranja na pele) ou "quente" combinam com a maioria;',
  '  "dourado" em esperança e louvor; "noite" em confronto e arrependimento; "suave" em consolo; "filme"/"retro" em',
  '  histórias; "drama" (P&B) só se o corte todo for intenso.',
  '- Estilos das frases (pense como designer: um estilo principal no corte inteiro, no máximo dois): "vermelho"',
  '  (impacto, confronto), "classico"/"revista" (serifa elegante: versículos, reverência), "cinema" (títulos fortes),',
  '  "manuscrito" (palavra em caligrafia com destaque: graça, amor), "pincel" (energia, juventude), "moderno" (jovens,',
  '  direto), "caderno" (escrita à mão: pessoal, testemunho), "amarelo"/"bebas"/"tarja" (chamadas rápidas).',
  '- Não destaque momentos de oração de forma chamativa. Respeite o sentido do que foi dito: nada fora de contexto.',
  '- A nota é para a equipe, em português, curta.',
].join('\n');

async function impactEdit({ apiKey, client, ask: askWith, name, words, times, format }) {
  const n = words.length;
  if (n < 4) throw fail(409, 'Este corte não tem fala suficiente para a IA sugerir.');
  const user = [
    `Pregação: "${name}"`,
    `Formato do vídeo: ${format === '9:16' ? 'vertical 9:16 (Reels/Shorts)' : format || 'original'}. Duração: ${Math.round(times[n - 1][1])} s.`,
    '',
    'Palavras (número | segundos | palavra):',
    ...words.map((w, i) => `${i} | ${times[i][0].toFixed(1)} | ${w}`),
  ].join('\n');
  const p =
    (await (askWith
      ? askWith({ system: IMPACT_SYSTEM, user, schema: IMPACT_SCHEMA, feature: 'design' })
      : ask({ apiKey, client, system: IMPACT_SYSTEM, user, schema: IMPACT_SCHEMA, feature: 'design' }))) || {};
  const ok = (x) => Number.isInteger(x) && x >= 0 && x < n;
  // confere o que veio: dentro da fala, em ordem, sem sobrepor, frases de até 9 palavras, no máximo 2 cartelas
  let last = -1,
    cards = 0;
  const phrases = (Array.isArray(p.phrases) ? p.phrases : [])
    .filter((x) => x && ok(x.from) && ok(x.to) && x.to >= x.from)
    .sort((a, b) => a.from - b.from)
    .filter((x) => {
      if (x.from <= last || x.to - x.from > 8) return false;
      x.card = false; // sem cartela de cor sólida (pedido da equipe)
      last = x.to;
      return true;
    })
    .slice(0, 14);
  const fx = (Array.isArray(p.fx) ? p.fx : [])
    .filter(
      (x) =>
        x &&
        [
          'bw',
          'zoom',
          'push',
          'pull',
          'pulse',
          'shake',
          'handheld',
          'flash',
          'blur',
          'glitch',
          'dim',
          'echo',
          'redpop',
          'glow',
          'warm',
          'reveal',
          'oldfilm',
          'vhs',
        ].includes(x.type) &&
        ok(x.from),
    )
    .map((x) => ({ type: x.type, from: x.from, to: ok(x.to) && x.to >= x.from ? Math.min(x.to, x.from + 12) : x.from }))
    .slice(0, 12);
  return {
    phrases,
    fx,
    look: ['none', 'quente', 'filme', 'frio', 'drama', 'vivo', 'cinema', 'dourado', 'noite', 'suave', 'retro'].includes(
      p.look,
    )
      ? p.look
      : 'none',
    note: String(p.note || '')
      .trim()
      .slice(0, 400),
  };
}

/* ----- Imagens de apoio: o Claude escolhe os momentos e o que buscar no Pexels ----- */
const BROLL_SCHEMA = {
  type: 'object',
  properties: {
    moments: {
      type: 'array',
      description: 'Momentos que ganham uma imagem de apoio, em ordem, sem sobrepor.',
      items: {
        type: 'object',
        properties: {
          from: { type: 'integer', description: 'Número da primeira palavra do momento.' },
          to: { type: 'integer', description: 'Número da última palavra do momento (inclusive).' },
          query: {
            type: 'string',
            description: 'O que buscar no Pexels, em inglês, 1 a 4 palavras concretas e visuais.',
          },
          label: { type: 'string', description: 'O mesmo em português, curto, para a equipe.' },
          kind: { type: 'string', enum: ['photo', 'video'] },
          mode: { type: 'string', enum: ['full', 'card'], description: 'full = tela cheia; card = cartão no meio.' },
        },
        required: ['from', 'to', 'query', 'label', 'kind', 'mode'],
        additionalProperties: false,
      },
    },
    note: { type: 'string', description: 'Uma frase para a equipe sobre a escolha.' },
  },
  required: ['moments', 'note'],
  additionalProperties: false,
};
const BROLL_SYSTEM = [
  'Você edita cortes curtos de pregação para a equipe de mídia de uma igreja e escolhe imagens de apoio (B-roll):',
  'fotos ou vídeos curtos de banco de imagens que ilustram a frase dita, cortando por 1 a 3 segundos para a imagem.',
  'Recebe a fala com cada palavra numerada e o tempo dela. Responda pelos números das palavras.',
  'Regras:',
  '- De 1 a 3 momentos no corte, nas frases com imagem concreta ou metáfora forte (armadilha, queda, mãos, luz, deserto, tempestade).',
  '  Não ilustre todas as frases: o pregador precisa aparecer a maior parte do tempo.',
  '- Cada momento cobre a frase que a imagem ilustra, de 1,5 a 3 segundos, começando na palavra concreta (a imagem',
  '  aparece quando a palavra é dita, não antes). Nada nos 3 primeiros segundos (o rosto do pregador abre o corte) nem',
  '  nos 2 últimos (o corte fecha nele). No máximo 3 imagens num corte de até 60 s, espaçadas.',
  '- A equipe prefere TELA CHEIA: use "full" em quase tudo (cenas, paisagens, objetos de perto). "card" (cartão de',
  '  cantos arredondados sobre o vídeo desfocado) só se a imagem for pequena ou de baixa qualidade para tela cheia.',
  '- A busca é em inglês, o OBJETO ou a CENA exata da frase + um estilo de foto profissional ("cracked clay pot',
  '  close up", "broken porcelain dark background", "hands reaching light cinematic"). Uma imagem que um diretor de',
  '  arte escolheria, não clip-art. Depois você mesmo vai ver as opções e pode recusar todas.',
  '- A busca precisa ser visual e concreta ("hands reaching", "man falling dark", "storm clouds"),',
  '  nada abstrato ("salvation", "grace"). Prefira "video" quando a cena pede movimento.',
  '- Nada de imagens de Jesus, de rostos de pessoas reconhecíveis, de violência explícita ou de outras religiões.',
  '- A imagem tem que ilustrar exatamente a ideia da frase (vaso quebrado → vaso de barro rachado), não algo vago',
  '  ou só parecido (prédios para "aparência" não casam). Na dúvida, não ponha imagem: menos é mais.',
  '- Todas as imagens do corte com a mesma estética (mesma luz, mesmo tipo de foto), como uma série.',
].join('\n');

async function brollPlan({ apiKey, client, ask: askWith, name, words, times, format, concept, look, avoid }) {
  const n = words.length;
  if (n < 4) throw fail(409, 'Este corte não tem fala suficiente para a IA sugerir.');
  const user = [
    `Pregação: "${name}"`,
    `Formato: ${format === '9:16' ? 'vertical 9:16' : format || 'original'}.`,
    concept
      ? `Conceito visual do corte (definido pela direção de arte): "${concept}"${look && look !== 'none' ? `, cor do vídeo "${look}"` : ''}. Escolha imagens com a mesma estética, luz e paleta: elas precisam casar com o resto do corte, não destoar.`
      : '',
    avoid && avoid.length
      ? `Não ponha imagem nestes trechos (já têm frase de impacto ou cartela), em segundos: ${avoid.map(([a, b]) => `${a.toFixed(1)}–${b.toFixed(1)}`).join(', ')}.`
      : '',
    '',
    'Palavras (número | segundos | palavra):',
    ...words.map((w, i) => `${i} | ${times[i][0].toFixed(1)} | ${w}`),
  ].join('\n');
  const p =
    (await (askWith
      ? askWith({ system: BROLL_SYSTEM, user, schema: BROLL_SCHEMA, feature: 'apoio' })
      : ask({ apiKey, client, system: BROLL_SYSTEM, user, schema: BROLL_SCHEMA, feature: 'apoio' }))) || {};
  const ok = (x) => Number.isInteger(x) && x >= 0 && x < n;
  let last = -1;
  const moments = (Array.isArray(p.moments) ? p.moments : [])
    .filter((x) => x && ok(x.from) && ok(x.to) && x.to >= x.from && String(x.query || '').trim())
    .sort((a, b) => a.from - b.from)
    .filter((x) => {
      if (x.from <= last) return false;
      last = x.to;
      return true;
    })
    .slice(0, 6)
    .map((x) => ({
      from: x.from,
      to: Math.min(x.to, x.from + 14),
      query: String(x.query).trim().slice(0, 60),
      label: String(x.label || x.query)
        .trim()
        .slice(0, 60),
      kind: x.kind === 'video' ? 'video' : 'photo',
      mode: x.mode === 'card' ? 'card' : 'full',
    }));
  // nada de imagem em cima de frase de impacto ou cartela (os trechos vêm da direção de arte)
  const clash = (m) => (avoid || []).some(([a, b]) => times[m.from][0] < b && times[m.to][1] > a);
  // nada nos 2 primeiros nem nos 2 últimos segundos (o rosto do pregador abre e fecha o corte); no máximo 3
  const endT = times[n - 1][1];
  return {
    moments: moments
      .map((m) => {
        // cada imagem dura de 1 a ~3 s (o estudo: inserções curtas; mais que isso tira o pregador da tela)
        let to = m.to;
        while (to > m.from && times[to][1] - times[m.from][0] > 3.2) to--;
        return { ...m, to };
      })
      .filter((m) => !clash(m) && times[m.from][0] >= 3 && times[m.to][1] <= endT - 1.5)
      .slice(0, 3),
    note: String(p.note || '')
      .trim()
      .slice(0, 300),
  };
}

/* ----- Imagens de apoio, conferência: o Claude VÊ as miniaturas e escolhe a que ilustra a frase (ou nenhuma) ----- */
const PICK_SCHEMA = {
  type: 'object',
  properties: {
    picks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          moment: { type: 'integer' },
          choice: { type: 'integer', description: 'Número da opção que ilustra a frase, ou -1 se nenhuma serve.' },
        },
        required: ['moment', 'choice'],
        additionalProperties: false,
      },
    },
  },
  required: ['picks'],
  additionalProperties: false,
};
const PICK_SYSTEM = [
  'Você confere as imagens de apoio de um corte de pregação. Para cada momento há a frase dita e algumas opções de',
  'imagem de banco (as imagens vêm acima, na ordem da lista). Escolha a opção que ilustra EXATAMENTE a ideia da frase,',
  'com aparência profissional e que combine com um vídeo de igreja. Responda -1 quando nenhuma serve: imagem sem',
  "relação, genérica, cafona, com texto ou marca d'água, com rosto em destaque, de outra religião, ou que contradiga",
  'a frase. É melhor nenhuma imagem do que uma imagem errada.',
].join('\n');
/** moments: [{ phrase, label, n }] (n = quantas opções), images: as miniaturas em ordem. Devolve [índice ou -1]. */
async function brollPick({ apiKey, client, ask: askWith, moments, images }) {
  let k = 0;
  const user = [
    'Imagens acima, em ordem:',
    ...moments.map((m, i) => {
      const a = k + 1;
      k += m.n;
      return `Momento ${i} — frase: "${m.phrase}" (busca: ${m.label}) → imagens ${a} a ${k} = opções 0 a ${m.n - 1}`;
    }),
  ].join('\n');
  const q = { system: PICK_SYSTEM, user, schema: PICK_SCHEMA, feature: 'apoio', images };
  const p = (await (askWith ? askWith(q) : ask({ apiKey, client, ...q }))) || {};
  const out = moments.map(() => -1);
  for (const x of Array.isArray(p.picks) ? p.picks : [])
    if (x && Number.isInteger(x.moment) && moments[x.moment] && Number.isInteger(x.choice))
      out[x.moment] = x.choice >= 0 && x.choice < moments[x.moment].n ? x.choice : -1;
  return out;
}

/* ----- Música de fundo: o Claude escolhe o clima e o que buscar no Freesound ----- */
const MUSIC_SCHEMA = {
  type: 'object',
  properties: {
    query: {
      type: 'string',
      description: 'Busca no Freesound, em inglês, 2 a 4 palavras (ex.: "soft piano ambient").',
    },
    label: { type: 'string', description: 'O clima em português, curto (ex.: "Piano suave").' },
    why: { type: 'string', description: 'Uma frase dizendo por que combina com a fala.' },
  },
  required: ['query', 'label', 'why'],
  additionalProperties: false,
};
const MUSIC_SYSTEM = [
  'Você escolhe a música de fundo de um corte curto de pregação (Reels/Shorts) para a equipe de mídia de uma igreja.',
  'Leia a fala e diga o clima da música, sem letra e sem batida forte, que fica baixinho por baixo da voz:',
  'piano suave, pad ambiente, cordas emocionantes, cinematográfico épico, esperançoso... Nada de música secular conhecida.',
  'A busca vai para o Freesound, em inglês, com 2 a 4 palavras.',
].join('\n');
async function musicMood({ apiKey, client, ask: askWith, name, text }) {
  if (!String(text || '').trim()) throw fail(409, 'Este corte não tem fala para a IA ler.');
  const user = `Pregação: "${name}"\n\nFala do corte:\n${String(text).slice(0, 6000)}`;
  const p =
    (await (askWith
      ? askWith({ system: MUSIC_SYSTEM, user, schema: MUSIC_SCHEMA, feature: 'musica' })
      : ask({ apiKey, client, system: MUSIC_SYSTEM, user, schema: MUSIC_SCHEMA, feature: 'musica' }))) || {};
  const query = String(p.query || '')
    .trim()
    .slice(0, 60);
  if (!query) throw fail(502, 'A IA não sugeriu uma música.');
  return {
    query,
    label: String(p.label || query)
      .trim()
      .slice(0, 40),
    why: String(p.why || '')
      .trim()
      .slice(0, 200),
  };
}

/* ----- Direção de arte: o Claude vê quadros do corte e desenha a identidade inteira dele ----- */
const CSL = require('../public/caption-styles.js');
// Só os efeitos que os cortes de pregação de alto nível usam (sóbrios, com motivo). Glitch, VHS, mosaico, tremida,
// flash, rastro e filme antigo ficam para a mão da equipe: na IA, deixavam o corte com cara de amador.
// só movimento de câmera: nada que escureça ou mude a luz/cor no meio do corte (pedido da equipe)
const DESIGN_FX = ['push', 'pull'];
const DESIGN_LOOKS = [
  'none',
  'quente',
  'filme',
  'frio',
  'drama',
  'vivo',
  'cinema',
  'dourado',
  'noite',
  'suave',
  'retro',
  'cinematico',
  'vinho',
];
const hexS = { type: 'string', description: 'Cor em hexadecimal, #rrggbb.' };
// Paletas curadas (como nos cortes profissionais): a IA escolhe entre cores que já funcionam juntas sobre vídeo,
// em vez de inventar um hex qualquer (saía laranja-tijolo apagado sobre fundo claro).
const ACCENTS = {
  '#ffd23f': 'amarelo ouro (o mais usado em cortes)',
  '#f5c542': 'dourado',
  '#ff4d4d': 'vermelho vivo',
  '#ffffff': 'branco',
  '#f2ebdd': 'creme (elegante)',
  '#7cc4ff': 'azul céu',
  '#7cf29c': 'verde vivo',
  '#ff8a1f': 'laranja vivo',
};
const TEXT_COLORS = ['#ffffff', '#f2ebdd', '#ffd23f', '#111111'];
// cartelas: tons escuros profundos (e um creme claro), com vinheta e grão na exportação
const CARD_COLORS = {
  '#141416': 'preto',
  '#3a2616': 'café (quente)',
  '#5a1420': 'vinho',
  '#14284a': 'azul noite',
  '#173a28': 'verde escuro',
  '#f2ebdd': 'creme claro (texto escuro)',
};
const accS = { type: 'string', enum: Object.keys(ACCENTS) };
const txtS = { type: 'string', enum: TEXT_COLORS };
// disposições da frase de impacto (os exemplos aprovados pela equipe; ver public/editor/impacto.js)
const STACKS = ['empilhado', 'editorial', 'bloco', 'faixa', 'blackout'];
// fontes padrão da equipe na legenda (a direção de arte usa sempre estas, fora da liberdade total)
const TEAM_FONT = 'Poppins ExtraBold',
  TEAM_KEY_FONT = 'Playfair Display Black';
const DESIGN_SCHEMA = {
  type: 'object',
  properties: {
    scene: {
      type: 'string',
      description: 'O que você vê nos quadros: luz, cores dominantes, onde está o pregador, fundo.',
    },
    subject_side: {
      type: 'string',
      enum: ['left', 'center', 'right'],
      description: 'De que lado do quadro (como sai no formato) o pregador fica.',
    },
    concept: {
      type: 'string',
      description: 'O conceito visual do corte em uma frase (ex.: "editorial quente, serifa e dourado").',
    },
    caption: {
      type: 'object',
      description:
        'A legenda do corte inteiro (todas as falas que não são frases de impacto): sempre palavra por palavra, num dos estilos prontos.',
      properties: {
        style: {
          type: 'string',
          enum: [...CSL.WORD_STYLES, ...CSL.CINE_STYLES, ...CSL.REF_STYLES],
          description: 'Estilo pronto: palavra por palavra, ou Cinema (cinematográfico, 3 palavras em fade).',
        },
        accent: { ...accS, description: 'Cor das palavras-chave (e da palavra falada, nos estilos acumulando).' },
        accent2: {
          type: 'string',
          enum: ['', ...Object.keys(ACCENTS)],
          description: 'Segunda cor das palavras-chave (alternam com a primeira), que combine com ela; "" = só uma.',
        },
        position: { type: 'string', enum: ['bottom', 'middle'] },
        size: { type: 'integer', description: '16 a 22 (18 é o normal; legenda grande lê melhor no celular).' },
        keywords: {
          type: 'array',
          items: { type: 'string' },
          description: 'Palavras da fala que ganham a cor de destaque e ficam maiores (6 a 15, as de mais peso).',
        },
      },
      required: ['style', 'accent', 'accent2', 'position', 'size', 'keywords'],
      additionalProperties: false,
    },
    impact: {
      type: 'object',
      description: 'A tipografia das frases de impacto: um par de fontes que contrasta, com cores do conceito.',
      properties: {
        big_font: { type: 'string', enum: CSL.FONTS },
        big_color: txtS,
        big_upper: { type: 'boolean' },
        small_font: { type: 'string', enum: CSL.FONTS },
        small_color: txtS,
        small_italic: { type: 'boolean' },
        small_upper: { type: 'boolean' },
        accent_color: accS,
        animation: { type: 'string', enum: ['pop', 'blur', 'zoom', 'slide', 'fade'] },
        side: { type: 'string', enum: ['esq', 'centro', 'dir'] },
      },
      required: [
        'big_font',
        'big_color',
        'big_upper',
        'small_font',
        'small_color',
        'small_italic',
        'small_upper',
        'accent_color',
        'animation',
        'side',
      ],
      additionalProperties: false,
    },
    phrases: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          from: { type: 'integer' },
          to: { type: 'integer' },
          big: {
            type: 'array',
            items: { type: 'integer' },
            description: 'Número (da fala) de 1 ou 2 palavras da frase que entram grandes.',
          },
          card: { type: 'boolean' },
          card_color: { type: 'string', enum: Object.keys(CARD_COLORS) },
          stack: {
            type: 'string',
            enum: ['empilhado', 'bloco', 'blackout'],
            description:
              'Como a frase fica na tela: empilhado (o padrão: a frase em linhas inteiras, a palavra forte grande), bloco (as linhas todas na mesma largura, forte; no máximo 1 no corte) ou blackout (tela preta, só a frase; no máximo 1 no corte).',
          },
        },
        required: ['from', 'to', 'big', 'card', 'card_color', 'stack'],
        additionalProperties: false,
      },
    },
    fx: {
      type: 'array',
      items: {
        type: 'object',
        properties: { type: { type: 'string', enum: DESIGN_FX }, from: { type: 'integer' }, to: { type: 'integer' } },
        required: ['type', 'from', 'to'],
        additionalProperties: false,
      },
    },
    framing: {
      type: 'object',
      description:
        'Onde está o rosto do pregador nos quadros (como estão, já no formato final), em frações de 0 a 1 do quadro.',
      properties: {
        face_x: { type: 'number', description: 'Centro do rosto na horizontal (0 = esquerda, 1 = direita).' },
        face_y: { type: 'number', description: 'Centro do rosto na vertical (0 = topo, 1 = base).' },
        face_h: {
          type: 'number',
          description: 'Altura do rosto (do queixo ao topo da cabeça) em fração da altura do quadro.',
        },
      },
      required: ['face_x', 'face_y', 'face_h'],
      additionalProperties: false,
    },
    layout: {
      type: 'string',
      enum: ['full'],
      description: 'Sempre full (tela cheia): a equipe não quer a faixa preta no corte inteiro.',
    },
    look: { type: 'string', enum: DESIGN_LOOKS },
    note: { type: 'string', description: 'Duas ou três frases para a equipe: o conceito e as escolhas principais.' },
    text_fixes: {
      type: 'array',
      description:
        'Versículos na legenda: a palavra (pelo número) e como ela fica. Só maiúscula, pontuação e aspas; a mesma palavra.',
      items: {
        type: 'object',
        properties: { i: { type: 'integer' }, t: { type: 'string' } },
        required: ['i', 't'],
        additionalProperties: false,
      },
    },
  },
  required: ['scene', 'subject_side', 'concept', 'framing', 'caption', 'impact', 'phrases', 'fx', 'look', 'note', 'text_fixes'],
  additionalProperties: false,
};
// Liberdade total: a mesma estrutura, mas a legenda é desenhada do zero (qualquer fonte, segunda fonte nas
// palavras-chave, modo, cores livres) e as cores de impacto e cartela também são livres.
const FREE_CAPTION = {
  type: 'object',
  description: 'A legenda do corte inteiro, desenhada do zero para este vídeo.',
  properties: {
    font: { type: 'string', enum: CSL.FONTS },
    keyword_font: {
      type: 'string',
      enum: ['', ...CSL.FONTS],
      description: 'Segunda fonte só nas palavras-chave (mistura de fontes), ou "" para a mesma.',
    },
    keyword_italic: { type: 'boolean' },
    mode: {
      type: 'string',
      enum: ['words1', 'reveal', 'highlight', 'boxhl', 'karaoke'],
      description: 'words1 = uma palavra por vez; reveal = acumulando; highlight = grupo com a falada colorida.',
    },
    words: { type: 'integer', description: 'Palavras na tela de cada vez (1 a 4; words1 = 1).' },
    upper: { type: 'boolean' },
    color: hexS,
    accent: { ...hexS, description: 'Cor das palavras-chave e da palavra falada.' },
    accent2: { type: 'string', description: 'Segunda cor das palavras-chave (#rrggbb) ou "".' },
    outline: hexS,
    outline_width: { type: 'integer', description: '0 a 8' },
    shadow: { type: 'integer', description: '0 a 6' },
    box_color: { type: 'string', description: 'Tarja atrás do texto (#rrggbb) ou "" sem tarja.' },
    box_opacity: { type: 'number', description: '0,1 a 1' },
    animation: { type: 'string', enum: ['bounce', 'pop', 'zoom', 'fade', 'slide', 'none'] },
    position: { type: 'string', enum: ['bottom', 'middle'] },
    size: { type: 'integer', description: '14 a 24 (18 é o normal).' },
    keywords: { type: 'array', items: { type: 'string' }, description: '6 a 15 palavras de mais peso da fala.' },
  },
  required: [
    'font',
    'keyword_font',
    'keyword_italic',
    'mode',
    'words',
    'upper',
    'color',
    'accent',
    'accent2',
    'outline',
    'outline_width',
    'shadow',
    'box_color',
    'box_opacity',
    'animation',
    'position',
    'size',
    'keywords',
  ],
  additionalProperties: false,
};
const freeSchema = () => {
  const s = JSON.parse(JSON.stringify(DESIGN_SCHEMA));
  s.properties.caption = FREE_CAPTION;
  const imp = s.properties.impact.properties;
  for (const k of ['big_color', 'small_color', 'accent_color']) imp[k] = hexS;
  s.properties.phrases.items.properties.card_color = hexS;
  return s;
};
const FREE_NOTE = [
  '',
  'LIBERDADE TOTAL (pedido da equipe neste corte): ignore os estilos prontos, as paletas e as preferências da equipe.',
  'Crie do zero o design mais bonito e profissional que você conseguir para ESTE vídeo: escolha qualquer fonte da',
  'lista, misture duas fontes quando valorizar (ex.: bloco pesado + serifa itálica nas palavras-chave, caligrafia +',
  'maiúsculas romanas), escolha o modo da legenda e cores livres (hex). Continua valendo: legível sobre a cena,',
  'coerente com o conceito, nada fora de contexto. Ouse, com gosto.',
].join('\n');
const DESIGN_SYSTEM = [
  'Você é o editor-chefe e diretor de arte de um canal de cortes de pregação com milhões de visualizações (Reels,',
  'Shorts, TikTok). Você desenha UM corte com o acabamento dos melhores canais de pregação: limpo, cinematográfico,',
  'emocionante, onde a MENSAGEM é a estrela. Menos é mais: cada elemento tem motivo; nada de enfeite.',
  'Você recebe quadros do corte (já no formato final) e a fala com cada palavra numerada e o tempo em segundos.',
  '',
  'O padrão dos cortes virais de pregação (siga):',
  '- SEM título fixo no topo e SEM zoom automático de câmera: a equipe não quer (o texto fica limpo).',
  '- LEGENDA palavra por palavra, sempre (estilos prontos abaixo). Palavras-chave = as que carregam o sentido.',
  '- FRASES DE IMPACTO: só nas 2 a 4 frases mais fortes do corte (a frase que a pessoa vai repetir, a virada, o',
  '  versículo, a conclusão). Curtas (2 a 6 palavras), sem deixar de fora a palavra que dá sentido. Nunca em frase',
  '  comum. A primeira pode ser o gancho falado,',
  '  nos primeiros 3 s. Espaçadas (pelo menos 6 s entre uma e outra). NUNCA cartela (tela de cor sólida): card = false.',
  '- O QUE O ESTUDO DOS EDITORES PROFISSIONAIS ENSINA (docs/estudo): contenção é o que parece premium; cada elemento',
  '  ligado ao sentido da fala; o rosto do pregador fica limpo no clímax e no apelo; nada nos 3 primeiros segundos além',
  '  do rosto e da legenda; a palavra de impacto 2 a 3 vezes maior que a legenda; serifa e itálico como acento de 1 ou 2',
  '  palavras, sans pesada como base; no máximo 2 famílias de fonte por corte; uma cor de destaque principal.',
  '- EFEITOS: só movimento de câmera, de 0 a 2 no corte: push (aproxima devagar) numa frase que cresce até o clímax;',
  '  pull para fechar a ideia no fim. NADA que escureça, clareie ou mude a cor no meio do corte (a equipe não quer a',
  '  luz mudando). Se não houver motivo claro, não ponha.',
  '- COR (look): sutil e cinematográfica, sem estragar a pele. "cinematico" é o padrão (curva em S suave, brancos que',
  '  não estouram, sombras frias e altas quentes, grão de filme quase invisível); quente, filme, drama quando o conceito pedir.',
  '- CINEMATOGRÁFICO: contenção, respiro, o rosto do pregador segurando a emoção; push (aproximação lenta e suave, 8%)',
  '  só na frase que cresce até o clímax; nada de efeito "de template".',
  '- Respeite o sentido: nada fora de contexto, nada que zombe ou banalize, oração e momentos íntimos sem enfeite.',
  '',
  'Como trabalhar:',
  '1. Olhe os quadros: luz, cores, onde o pregador está, o fundo. Cores que contrastem com a cena e conversem entre si.',
  '2. Leia a fala inteira e ache o ARCO: o problema, a virada e a conclusão. As frases de impacto e os efeitos seguem',
  '   esse arco (o pico emocional recebe o elemento mais forte; o resto é limpo).',
  '3. Defina UM conceito (editorial, cinema, documental, jovem, clássico...) e siga-o em tudo.',
  '4. Legenda: SEMPRE palavra por palavra, num dos estilos prontos, que já vêm acabados. Escolha pelo conceito e cena:',
  '   REFERÊNCIAS DA EQUIPE (os modelos que a equipe escolheu — os favoritos):',
  '   "Frase que se revela": a frase de 3 a 6 palavras numa sans pesada de letras juntas, minúscula, alinhada à',
  '   esquerda; cada palavra surge do desfoque quando é dita. Em tela cheia, sobre o vídeo.',
  '   "Palavra gigante": o texto corrido pequeno e discreto, e a palavra-chave sozinha, gigante, condensada e inclinada,',
  '   em maiúsculas. Combina com o look "vinho" (palco vermelho escuro) em cortes de energia e confronto. Neste estilo',
  '   as palavras-chave aparecem mais (1 a cada 5 ou 6 palavras), escolhidas pelo peso.',
  '   DINÂMICOS (Dinâmico ouro, Dinâmico cartaz, Dinâmico vermelho) são os que mais prendem: palavras comuns limpas e a',
  '   palavra-chave "explode" (maior, outra fonte, duas cores, entra com impacto). Prefira-os quando o corte tem energia.',
  '   Branco forte = enérgico, jovem, universal; Amarelo viral = alta energia, chamada; Etiqueta = moderno, cena clara;',
  '   Dourado = solene, glória, identidade da igreja; Revista = editorial, reflexivo, elegante; Neon = noite, jovens;',
  '   Escrita à mão = íntimo, testemunho; Condensada = cinema, peso; Editorial = moderno com palavra-chave em serifa',
  '   itálica; Clássico = bíblico, solene, palavra-chave em caligrafia; Cartaz = forte, condensada com serifa itálica.',
  '   CINEMA (Cinematográfico, Cinema clássico, Cinema editorial): legenda de filme, serifa elegante, 3 palavras em fade,',
  '   sem quique — para cortes emocionais, contemplativos, de consolo, que pedem a cara de cinema; com look "cinematico".',
  '   NÃO repita o estilo dos outros cortes desta pregação (a lista vem no pedido), a não ser que nenhum outro sirva.',
  '   A cor de destaque (accent) marca as palavras-chave e precisa conversar com o conceito e contrastar com a cena.',
  '   Palavras-chave: as de mais peso da fala, no máximo 1 a cada 10 palavras (não artigos nem conectivos): ganham cor',
  '   e ficam maiores. Destaque demais e nada se destaca.',
  '   Posição: embaixo (acima da área que o Instagram cobre) ou no meio; nunca em cima do rosto.',
  '4c. VERSÍCULOS na legenda (text_fixes): quando o pregador cita uma passagem ("mateus capítulo 2, verso 3") e lê o',
  '   texto bíblico, corrija a escrita na legenda: o nome do livro com maiúscula ("Mateus", "1 Coríntios"), vírgula',
  '   entre capítulo e verso ("Mateus capítulo 2, verso 3"), e o texto lido do versículo entre aspas (“ na primeira',
  '   palavra lida, ” na última). Cada correção é UMA palavra (pelo número) com a MESMA palavra, só mudando',
  '   maiúscula, pontuação e aspas — nunca troque, junte ou separe palavras (a legenda perde o tempo da fala).',
  '   Só a leitura do texto bíblico vai entre aspas, não o comentário do pregador. Sem versículo, lista vazia.',
  '4b. DISPOSIÇÃO de cada frase de impacto (stack), o que a equipe escolheu:',
  '   - empilhado (O PADRÃO, na maioria das frases): a frase em linhas inteiras e centralizadas — o que vem antes da',
  '     palavra forte numa linha, a palavra forte GRANDE na fonte grande e na cor de destaque, o resto numa linha.',
  '   - bloco (NO MÁXIMO 1 no corte, na frase mais forte e de confronto): as linhas todas na mesma largura, em',
  '     maiúsculas, a linha da palavra forte na cor de destaque. Forte e chamativo — por isso só uma vez.',
  '   - blackout (no máximo 1): a tela fica preta, só a frase-chave fica (a voz continua). A equipe GOSTA dele: use na',
  '     frase que a pessoa vai repetir/compartilhar (a frase-tese, a virada ou o fechamento) — quase todo corte de',
  '     pregação tem essa frase. Curta (até 7 palavras), depois dos 3 primeiros segundos. Só deixe sem se o corte for',
  '     oração, apelo íntimo ou não tiver nenhuma frase forte e curta.',
  '   O bloco e o blackout vão em frases DIFERENTES. Na dúvida, empilhado.',
  '   FONTES: no máximo 2 famílias no corte inteiro — as frases de impacto usam as fontes da legenda.',
  '5. Frases de impacto: um par de fontes que CONTRASTA. Pares que funcionam: Fraunces Black (itálico) + Big',
  '   Shoulders Black; Pinyon Script + Cinzel ExtraBold; Instrument Serif (itálico) + Montserrat Black; Bodoni Moda',
  '   Black + Teko SemiBold; Playfair Display Black + Inter Black; Allura + Bebas Neue; Alfa Slab One + Prata.',
  '   Explore a lista inteira de fontes; não fique sempre nas mesmas. (Ex.: serifa grossa + sem serifa fina, caligrafia + bloco',
  '   pesado, condensada alta + serifa itálica). Nunca duas fontes parecidas. A palavra grande é a de maior peso no',
  '   sentido (não a mais longa). 1 palavra grande por frase, no máximo 2. Sempre do mesmo lado e com a mesma',
  '   animação. O lado é o oposto ao do pregador (ou centro, acima do rosto, se ele estiver no meio do vertical).',
  '6. Cores: UMA cor de destaque nas palavras-chave, a mesma no corte inteiro (a equipe não quer a cor trocando; a',
  '   segunda cor, accent2, é ignorada). Fonte da legenda: Poppins ExtraBold, palavras-chave em Playfair Display Black',
  '   itálica (já decidido). Você decide a cor de destaque, pelo conceito e pela cena (accent2 sempre "").',
  '   Escolha entre as da lista (já combinam sobre vídeo). A cor de destaque principal vai na palavra grande, nas',
  '   palavras-chave. Texto principal branco ou creme. Cartela: tom escuro profundo (o Studio põe vinheta',
  '   e grão), com a palavra grande na cor de destaque; creme só com texto escuro.',
  '7. Rosto (framing): diga onde está o rosto nos quadros. O Studio aproxima a câmera e põe os textos fora do rosto.',
  'Responda pelos números das palavras. A nota é para a equipe, em português: o conceito, o arco e as escolhas.',
].join('\n');

const hexOk = (c, d) => (/^#[0-9a-f]{6}$/i.test(String(c || '')) ? String(c).toLowerCase() : d);
const pick = (v, list, d) => (list.includes(v) ? v : d);
const clampN = (v, a, b, d) => (Number.isFinite(+v) ? Math.min(b, Math.max(a, Math.round(+v))) : d);

async function designEdit({ apiKey, client, ask: askWith, name, words, times, format, images, light, recent, free, keep }) {
  // "manter a legenda atual": ao refazer, a legenda (estilo, cores, posição, tamanho) que a equipe já aprovou fica
  const keepOk = !free && keep && typeof keep.style === 'string' && keep.style.length < 80 && !!CSL.resolve({ style: keep.style });
  const n = words.length;
  if (n < 4) throw fail(409, 'Este corte não tem fala suficiente para a IA desenhar.');
  const vertical = format === '9:16' || format === '4:5';
  const user = [
    `Pregação: "${name}"`,
    `Formato final: ${format === '9:16' ? 'vertical 9:16 (Reels/Shorts)' : format === '4:5' ? 'vertical 4:5' : format === '1:1' ? 'quadrado' : 'horizontal'}. Duração: ${Math.round(times[n - 1][1])} s.`,
    images && images.length
      ? `Os ${images.length} quadros acima são do corte, em ordem, já no formato final.`
      : 'Sem quadros do vídeo.',
    'Fontes disponíveis: ' + CSL.FONT_LIST.map((f) => `${f.name} (${f.note})`).join('; ') + '.',
    'Cores de destaque: ' +
      Object.entries(ACCENTS)
        .map(([k, v]) => `${k} ${v}`)
        .join('; ') +
      '.',
    'Cores de cartela: ' +
      Object.entries(CARD_COLORS)
        .map(([k, v]) => `${k} ${v}`)
        .join('; ') +
      '.',
    recent && recent.length
      ? `Estilos de legenda já usados nos outros cortes desta pregação (varie): ${recent.join(', ')}.`
      : 'Ainda não há outros cortes editados desta pregação.',
    '',
    'Palavras (número | segundos | palavra):',
    ...words.map((w, i) => `${i} | ${times[i][0].toFixed(1)} | ${w}`),
  ].join('\n');
  const q = {
    system:
      DESIGN_SYSTEM +
      (free
        ? FREE_NOTE
        : keepOk
          ? `\n\nLEGENDA JÁ APROVADA (neste corte): a equipe gostou da legenda que está no corte (estilo "${keep.style}") e ela fica — o que você escolher de legenda é ignorado. Refaça só as frases de impacto, o blackout, os efeitos e o resto, combinando com essa legenda.`
          : ''),
    user,
    schema: free ? freeSchema() : DESIGN_SCHEMA,
    feature: 'design',
    images,
    effort: 'high',
  };
  const p = (await (askWith ? askWith(q) : ask({ apiKey, client, ...q }))) || {};
  const ok = (x) => Number.isInteger(x) && x >= 0 && x < n;
  const cap = p.caption || {},
    imp = p.impact || {};
  const subject = pick(p.subject_side, ['left', 'center', 'right'], 'center');
  // o texto de impacto nunca vai para o lado do pregador
  let side = pick(imp.side, ['esq', 'centro', 'dir'], 'centro');
  if (subject === 'left' && side === 'esq') side = 'dir';
  if (subject === 'right' && side === 'dir') side = 'esq';
  if (subject === 'center' && side !== 'centro' && vertical) side = 'centro';
  const bigF = pick(imp.big_font, CSL.FONTS, 'Montserrat Black'),
    smallF0 = pick(imp.small_font, CSL.FONTS, 'Playfair Display Black');
  const smallF =
    smallF0 === bigF ? (bigF === 'Playfair Display Black' ? 'Montserrat Black' : 'Playfair Display Black') : smallF0;
  // frases: dentro da fala, em ordem, sem sobrepor, com respiro de 2,5 s entre uma e outra, até 2 cartelas
  let lastEnd = -10,
    lastTo = -1,
    blackouts = 0,
    accentUsed = false;
  const phrases = (Array.isArray(p.phrases) ? p.phrases : [])
    .filter((x) => x && ok(x.from) && ok(x.to) && x.to >= x.from && x.to - x.from <= 7)
    .sort((a, b) => a.from - b.from)
    .filter((x) => {
      if (x.from <= lastTo || times[x.from][0] - lastEnd < 4.5) return false;
      x.card = false; // a equipe não quer cartela de cor sólida (a tela parada numa cor quebrava o corte)
      lastTo = x.to;
      lastEnd = times[x.to][1];
      return true;
    })
    .slice(0, 5)
    .map((x) => ({
      from: x.from,
      to: x.to,
      big: (Array.isArray(x.big) ? x.big : [])
        .filter((i) => Number.isInteger(i) && i >= x.from && i <= x.to)
        .slice(0, 2),
      card: !!x.card,
      cardColor: CARD_COLORS[x.card_color] || (free && hexOk(x.card_color, null)) ? x.card_color : '#141416',
      stack: STACKS.includes(x.stack) ? x.stack : 'empilhado',
    }))
    .map((x) => {
      // blackout: no máximo 1 no corte, até 7 palavras e fora dos 3 primeiros segundos
      if (x.stack === 'blackout') {
        if (blackouts || x.to - x.from > 6 || times[x.from][0] < 3) x.stack = 'empilhado';
        else blackouts++;
      }
      // bloco: até 4 palavras (uma por linha)
      // editorial e faixa ficam só para a equipe usar à mão; a IA usa linhas (padrão), bloco e blackout
      if (x.stack === 'editorial' || x.stack === 'faixa') x.stack = 'empilhado';
      // no máximo UM bloco no corte (a frase mais forte)
      if (x.stack === 'bloco') {
        if (accentUsed) x.stack = 'empilhado';
        else accentUsed = true;
      }
      return x;
    });
  // efeitos: sem sobrepor, com respiro, até 6
  let fxEnd = -10;
  const fx = (Array.isArray(p.fx) ? p.fx : [])
    .filter((x) => x && DESIGN_FX.includes(x.type) && ok(x.from))
    .map((x) => ({ type: x.type, from: x.from, to: ok(x.to) && x.to >= x.from ? Math.min(x.to, x.from + 12) : x.from }))
    .sort((a, b) => a.from - b.from)
    .filter((x) => {
      if (times[x.from][0] < fxEnd + 3) return false;
      fxEnd = times[x.to][1];
      return true;
    })
    .slice(0, 3);
  const kw = (Array.isArray(cap.keywords) ? cap.keywords : [])
    .map((w) =>
      String(w)
        .toLowerCase()
        .replace(/[^\p{L}]/gu, ''),
    )
    .filter((w) => w.length >= 3)
    // destaque em no máximo ~1 a cada 10 palavras (mais que isso vira ruído e nada se destaca)
    .slice(0, Math.max(3, Math.min(15, Math.round(n / 10))));
  let caption;
  if (free) {
    // liberdade total: a legenda inteira desenhada pela IA (parte da "Clássica" e muda tudo por cima)
    const mode = pick(cap.mode, ['words1', 'reveal', 'highlight', 'boxhl', 'karaoke'], 'words1');
    const boxF = hexOk(cap.box_color, null);
    caption = {
      free: true,
      style: 'Essenciais/Clássica',
      font: pick(cap.font, CSL.FONTS, 'Montserrat Black'),
      kf: CSL.FONTS.includes(cap.keyword_font) ? cap.keyword_font : '',
      ki: !!cap.keyword_italic,
      mode,
      words: mode === 'words1' ? 1 : clampN(cap.words, 2, 4, 3),
      upper: !!cap.upper,
      color: hexOk(cap.color, '#ffffff'),
      hi: hexOk(cap.accent, '#ffd23f'),
      kc: hexOk(cap.accent, '#ffd23f'),
      kc2: '', // uma cor só nas palavras-chave, a mesma no vídeo inteiro
      outline: hexOk(cap.outline, '#000000'),
      ow: clampN(cap.outline_width, 0, 8, 4),
      shadow: clampN(cap.shadow, 0, 6, 3),
      box: boxF
        ? { color: boxF, alpha: Math.round((1 - Math.min(1, Math.max(0.1, +cap.box_opacity || 0.8))) * 100) / 100 }
        : false,
      anim: pick(cap.animation, ['bounce', 'pop', 'zoom', 'fade', 'slide', 'none'], 'bounce'),
      grow: mode === 'reveal',
      emph: true,
      kw: true,
      pos: pick(cap.position, ['bottom', 'middle'], 'bottom'),
      size: clampN(cap.size, 14, 24, 18),
      kwWords: kw,
    };
  } else {
    // o estilo pronto escolhido, com a cor de destaque do conceito (a forma vem acabada; a IA não monta fonte por fonte)
    let styleId = keepOk
      ? keep.style
      : [...CSL.WORD_STYLES, ...CSL.CINE_STYLES, ...CSL.REF_STYLES].includes(cap.style)
        ? cap.style
        : null;
    if (!styleId) styleId = CSL.WORD_STYLES.find((x) => !(recent || []).includes(x)) || CSL.WORD_STYLES[0];
    const base = CSL.resolve({ style: styleId, safe: false });
    const hexK = (x) => typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x);
    const accent = keepOk && hexK(keep.kc) ? keep.kc.toLowerCase() : ACCENTS[cap.accent] ? cap.accent : base.kc;
    caption = {
      style: styleId,
      color: base.color,
      outline: base.outline,
      ow: base.ow,
      shadow: base.shadow,
      box: base.box || false,
      kc: accent,
      // uma cor só nas palavras-chave, a mesma no vídeo inteiro (a equipe não quer a cor trocando)
      kc2: '',
      // fonte padrão da equipe: Poppins ExtraBold; palavras-chave em Playfair Display Black itálica (a dupla clássica:
      // a serifa elegante contrasta com a letra reta e pesada e continua legível no celular)
      font: TEAM_FONT,
      kf: TEAM_KEY_FONT,
      ki: true,
      hi: base.mode === 'reveal' ? accent : base.hi,
      pos: keepOk && ['bottom', 'middle'].includes(keep.pos) ? keep.pos : pick(cap.position, ['bottom', 'middle'], 'bottom'),
      size: keepOk ? clampN(keep.size, 16, 22, 18) : clampN(cap.size, 16, 22, 18),
      kwWords: kw,
    };
  }
  // "Palavra gigante": as palavras-chave aparecem mais (1 a cada ~5), e a legenda usa todas que a IA escolheu
  if (caption.style === 'Referência/Palavra gigante')
    caption.kwWords = (Array.isArray(cap.keywords) ? cap.keywords : [])
      .map((w) =>
        String(w)
          .toLowerCase()
          .replace(/[^\p{L}]/gu, ''),
      )
      .filter((w) => w.length >= 3)
      .slice(0, Math.max(4, Math.min(30, Math.round(n / 5))));
  // Leitura: mede o fundo onde a legenda fica (nos quadros do corte) e corrige se a letra não contrastar com ele.
  // Fundo muito claro com letra clara (ou o contrário): contorno da cor oposta e, se o fundo varia ou é muito
  // claro, uma tarja suave atrás. É a regra que um designer seguiria, garantida aqui mesmo que a IA erre.
  const fixes = [];
  const bandOf = (pos) => (light ? light[pos === 'top' ? 'top' : pos === 'middle' ? 'middle' : 'bottom'] : null);
  const bgC = (v) => {
    const h = Math.round(v * 255)
      .toString(16)
      .padStart(2, '0');
    return '#' + h + h + h;
  };
  const band = bandOf(caption.pos);
  if (band && !caption.box) {
    const worst = Math.min(CSL.contrast(caption.color, bgC(band.mean)), CSL.contrast(caption.color, bgC(band.max)));
    if (worst < 4.5) {
      const textLight = CSL.lum(caption.color) > 0.4;
      // contorno da cor oposta, mais grosso, e sombra (tarja atrás de cada palavra ficava com cara de etiqueta preta)
      caption.outline = textLight ? '#000000' : '#ffffff';
      caption.ow = Math.max(caption.ow || 0, worst < 2 ? 6 : 5);
      caption.shadow = Math.max(caption.shadow || 0, 4);
      fixes.push('contorno e sombra mais fortes na legenda (fundo claro onde ela fica)');
    }
  }
  const impBand = bandOf('middle');
  const impact = {
    big: {
      font: bigF,
      color: TEXT_COLORS.includes(imp.big_color) || free ? hexOk(imp.big_color, '#ffffff') : '#ffffff',
      upper: !!imp.big_upper,
    },
    small: {
      font: smallF,
      color: TEXT_COLORS.includes(imp.small_color) || free ? hexOk(imp.small_color, '#ffffff') : '#ffffff',
      italic: !!imp.small_italic,
      upper: !!imp.small_upper,
    },
    accent: ACCENTS[imp.accent_color] || free ? hexOk(imp.accent_color, '#ffd23f') : '#ffd23f',
    anim: pick(imp.animation, ['pop', 'blur', 'zoom', 'slide', 'fade'], 'pop'),
    side,
    outline: null,
  };
  // no máximo 2 famílias de fonte no corte (pedido da equipe: sem parecer que usou todo recurso): as frases de impacto
  // usam as fontes da legenda — a pequena na fonte da legenda, a grande na segunda fonte dela (ou na grande escolhida)
  {
    const cs = CSL.resolve(caption);
    if (cs && cs.font) {
      impact.small.font = cs.font;
      const alt = [cs.kf, bigF, smallF, 'Playfair Display Black', 'Montserrat Black'].find((f) => f && f !== cs.font);
      impact.big.font = alt; // nunca a mesma da pequena
    }
  }
  if (impBand) {
    const cols = [impact.big.color, impact.small.color, impact.accent];
    const worst = Math.min(
      ...cols.map((c) => Math.min(CSL.contrast(c, bgC(impBand.mean)), CSL.contrast(c, bgC(impBand.max)))),
    );
    if (worst < 3) {
      const light2 = cols.filter((c) => CSL.lum(c) > 0.4).length >= 2;
      impact.outline = { color: light2 ? '#000000' : '#ffffff', w: worst < 1.8 ? 5 : 3.5 };
      fixes.push('contorno nas frases de impacto (fundo claro no meio do quadro)');
    }
  }
  return {
    legibility: { light, fixes },
    layout: 'full', // a equipe prefere tela cheia: a faixa preta só nas frases "na faixa preta"
    framing:
      p.framing && [p.framing.face_x, p.framing.face_y, p.framing.face_h].every((v) => Number.isFinite(+v))
        ? {
            x: Math.min(1, Math.max(0, +p.framing.face_x)),
            y: Math.min(1, Math.max(0, +p.framing.face_y)),
            h: Math.min(0.9, Math.max(0.03, +p.framing.face_h)),
          }
        : null,
    scene: String(p.scene || '').slice(0, 300),
    subject,
    concept: String(p.concept || '').slice(0, 160),
    caption,
    impact,
    phrases,
    fx,
    look: pick(p.look, DESIGN_LOOKS, 'none'),
    note: String(p.note || '')
      .trim()
      .slice(0, 500),
    textFixes: textFixes(p.text_fixes, words),
  };
}
// Correções de escrita dos versículos: só valem se a palavra continua a mesma (só maiúscula, pontuação e aspas
// mudam), para a legenda não perder o tempo de cada palavra.
const bare = (x) =>
  String(x || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}]/gu, '')
    .toLowerCase();
function textFixes(list, words) {
  const seen = new Set();
  return (Array.isArray(list) ? list : [])
    .filter((f) => f && Number.isInteger(f.i) && f.i >= 0 && f.i < words.length && typeof f.t === 'string')
    .map((f) => ({ i: f.i, t: f.t.trim().replace(/\s+/g, '') }))
    .filter((f) => {
      if (!f.t || f.t.length > 40 || seen.has(f.i) || f.t === words[f.i]) return false;
      if (bare(f.t) !== bare(words[f.i]) || !bare(f.t)) return false;
      seen.add(f.i);
      return true;
    })
    .slice(0, 80);
}

module.exports = {
  designEdit,
  musicMood,
  brollPlan,
  brollPick,
  impactEdit,
  altTitles,
  shortenCut,
  suggestCuts,
  toAutoClips,
  describeCut,
  youtubePost,
  INVITE,
  aiAvailable,
  claudeAvailable: aiAvailable,
  askClaude: ask,
  MODEL,
};
